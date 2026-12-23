using System.Data;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="HasText">False for documents stored before their full text was kept.</param>
/// <param name="Lines">True for repository files, whose passages are cited by line.</param>
public sealed record DocumentHeader(int Id, string Title, bool Indexed, int Chunks, bool HasText, bool Lines);

/// <summary>Reads the text of a document in segments, so a large one is never held in memory.</summary>
public sealed class DocumentContent(AppDbContext db, LibraryAccess access)
{
    /// <summary>Characters sent per text event when streaming stored document text.</summary>
    internal const int ContentSegmentCharacters = 32 * 1024;
    /// <summary>Chunks merged per text event for documents stored before full text was kept.</summary>
    internal const int LegacyChunkPageSize = 64;

    /// <summary>What is known of a document before its text is read; null when the user cannot read it.</summary>
    public async Task<DocumentHeader?> FindAsync(string userId, int id, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        return await snapshot.Documents(db).Where(d => d.Id == id)
            .Select(d => new DocumentHeader(d.Id, d.Title, d.Indexed, d.Chunks.Count, d.Text != null, d.RepositoryId != null)).SingleOrDefaultAsync(ct);
    }

    /// <summary>
    /// Writes the text with a single query: the stored full text, or the passages of older documents. Access is checked
    /// by <see cref="FindAsync"/>.
    /// </summary>
    public Task WriteAsync(DocumentHeader document, Func<string, ValueTask> write, CancellationToken ct) => document.HasText
        ? StreamStoredTextAsync(document.Id, write, ct)
        : StreamLegacyChunksAsync(document.Id, write, ct);

    private async Task StreamStoredTextAsync(int id, Func<string, ValueTask> write, CancellationToken ct)
    {
        if (!db.Database.IsRelational())
        {
            var content = await db.DocumentTexts.AsNoTracking().Where(t => t.DocumentId == id).Select(t => t.Content).SingleAsync(ct);
            await WriteSegmentsAsync(new StringReader(content), write, ct);
            return;
        }
        // Sequential access lets Npgsql stream the column instead of buffering the whole text in memory.
        await db.Database.OpenConnectionAsync(ct);
        try
        {
            await using var command = db.Database.GetDbConnection().CreateCommand();
            command.CommandText = """SELECT "Content" FROM "DocumentTexts" WHERE "DocumentId" = @id""";
            var parameter = command.CreateParameter();
            parameter.ParameterName = "id";
            parameter.Value = id;
            command.Parameters.Add(parameter);
            await using var reader = await command.ExecuteReaderAsync(CommandBehavior.SequentialAccess, ct);
            if (await reader.ReadAsync(ct))
            {
                using var text = reader.GetTextReader(0);
                await WriteSegmentsAsync(text, write, ct);
            }
        }
        finally { await db.Database.CloseConnectionAsync(); }
    }

    private async Task StreamLegacyChunksAsync(int id, Func<string, ValueTask> write, CancellationToken ct)
    {
        var page = new List<string>(LegacyChunkPageSize);
        var continuation = false;
        await foreach (var chunk in db.Chunks.AsNoTracking().Where(c => c.DocumentId == id).OrderBy(c => c.Index)
            .Select(c => c.Content).AsAsyncEnumerable().WithCancellation(ct))
        {
            page.Add(chunk);
            if (page.Count < LegacyChunkPageSize) continue;
            await write(PassageText.ReconstructText(page, continuation));
            continuation = true;
            page.Clear();
        }
        if (page.Count > 0) await write(PassageText.ReconstructText(page, continuation));
    }

    /// <summary>Writes text in fixed-size segments without ever splitting a UTF-16 surrogate pair across events.</summary>
    internal static async Task WriteSegmentsAsync(TextReader reader, Func<string, ValueTask> write, CancellationToken ct,
        int segmentCharacters = ContentSegmentCharacters)
    {
        var buffer = new char[segmentCharacters + 1];
        var carried = 0;
        while (true)
        {
            var read = await reader.ReadBlockAsync(buffer.AsMemory(carried, segmentCharacters), ct);
            var length = carried + read;
            if (length == 0) return;
            var end = read > 0 && char.IsHighSurrogate(buffer[length - 1]) ? length - 1 : length;
            if (end > 0) await write(new string(buffer, 0, end));
            carried = length - end;
            if (carried > 0) buffer[0] = buffer[length - 1];
            if (read == 0) return;
        }
    }
}
