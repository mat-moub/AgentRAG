using System.Text;
using AgentRag.Api.Data;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>A file with pages that only OCR can read.</summary>
/// <param name="Pages">Text of each page in order; null for a page to read.</param>
public sealed record ScannedFile(byte[] Content, string MediaType, IReadOnlyList<string?> Pages)
{
    public const string Pdf = "application/pdf";
}

/// <summary>Wakes the OCR worker, and lets a deletion stop the reading of a document.</summary>
public sealed class DocumentOcrQueue : BackgroundWorkQueue;

/// <summary>Adds documents whose text is still to be read; <see cref="DocumentOcrWorker"/> does the reading.</summary>
public sealed class ScannedDocuments(AppDbContext db, DocumentOcrQueue queue, IOptions<OcrOptions> options)
{
    public bool Available => options.Value.Available;

    public async Task<KnowledgeDocument> AddAsync(string userId, string title, ScannedFile file, int? folderId, bool index, CancellationToken ct)
    {
        var document = new KnowledgeDocument
        {
            OwnerId = userId, AddedById = userId, Title = title, FolderId = folderId, Indexed = index,
            IndexingStatus = DocumentIndexing.Reading,
            OcrPages = file.Pages.Count(p => p is null),
            Scan = new DocumentScan
            {
                Content = file.Content, MediaType = file.MediaType,
                Pages = [.. file.Pages.Select((text, i) => new DocumentScanPage { Number = i + 1, Text = text })],
            },
        };
        await using var transaction = folderId is not null ? await LibraryAccess.BeginMutationAsync(db, ct) : null;
        if (folderId is { } folder) document.OwnerId = (await new LibraryAccess(db).LoadAsync(userId, ct)).Require(folder, write: true).OwnerId;
        db.Documents.Add(document);
        await db.SaveChangesAsync(ct);
        if (transaction is not null) await transaction.CommitAsync(ct);
        queue.Signal();
        return document;
    }

    /// <summary>Joins the pages and splits them into passages that know the page they start on and whether they hold text of a doubtful page.</summary>
    internal static (string Text, List<DocumentChunk> Passages) Assemble(IEnumerable<(int Number, string Text, bool Doubtful)> pages)
    {
        var text = new StringBuilder();
        var starts = new List<(int Offset, int End, int Number, bool Doubtful)>();
        foreach (var (number, content, doubtful) in pages)
        {
            var trimmed = content.Trim();
            if (trimmed.Length == 0) continue;
            if (text.Length > 0) text.Append("\n\n");
            starts.Add((text.Length, text.Length + trimmed.Length, number, doubtful));
            text.Append(trimmed);
        }
        var whole = text.ToString();
        var passages = RagService.Chunk(whole).Select((content, i) =>
        {
            var from = i * (RagService.ChunkSize - RagService.ChunkOverlap);
            return new DocumentChunk
            {
                Index = i, Content = content,
                Page = starts.FindLast(s => s.Offset <= from).Number,
                Doubtful = starts.Exists(s => s.Doubtful && s.Offset < from + RagService.ChunkSize && s.End > from),
            };
        }).ToList();
        return (whole, passages);
    }
}
