using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Reads the passages an answer cites, to show them under it.</summary>
public class CitedSourceReader(AppDbContext db, LibraryAccess access)
{
    /// <summary>Most passages listed under one answer.</summary>
    public const int MaxCitedPassages = 12;

    /// <summary>
    /// The passages an answer cites, read again from the readable documents so the interface can show them, and a
    /// passage outside the user's reach or the chat's folder is left out. Each citation's title is resolved through the
    /// documents the agent's tools returned; a title they did not return (a wiki page's lead, a passage cited in an
    /// earlier answer) names the one readable document with that title or path. Null when the answer cites nothing that
    /// can be shown.
    /// </summary>
    public async Task<CitedSources?> ReadAsync(string userId, string answer, SourceLedger ledger, CancellationToken ct = default,
        int? folderId = null, int max = MaxCitedPassages)
    {
        var parsed = Citations.Parse(answer);
        if (parsed.Count == 0) return null;
        var readable = await access.ReadableDocumentsAsync(userId, folderId, null, ct);
        var unknown = parsed.SelectMany(c => c.References).Select(r => r.Title.Trim().ToLowerInvariant())
            .Where(title => ledger.Resolve(title) is null).Distinct().ToList();
        var named = await readable
            .Where(d => unknown.Contains(d.Title.ToLower()) || (d.SourcePath != null && unknown.Contains(d.SourcePath.ToLower())))
            .Select(d => new { d.Id, d.Title, d.SourcePath }).Take(200).ToListAsync(ct);
        int? Resolve(string title)
        {
            if (ledger.Resolve(title) is { } id) return id;
            var matches = named.Where(d => string.Equals(d.Title, title.Trim(), StringComparison.OrdinalIgnoreCase)
                || string.Equals(d.SourcePath, title.Trim(), StringComparison.OrdinalIgnoreCase)).Select(d => d.Id).Distinct().ToList();
            return matches.Count == 1 ? matches[0] : null;
        }

        var citations = parsed
            .Select(c => (c.Text, References: c.References
                .Select(r => Resolve(r.Title) is { } id ? new PassageReference(id, r.Passage) : (PassageReference?)null)
                .OfType<PassageReference>().Distinct().ToList()))
            .Where(c => c.References.Count > 0).ToList();
        var wanted = citations.SelectMany(c => c.References).Distinct().Take(max).ToList();
        if (wanted.Count == 0) return null;

        var ids = wanted.Select(r => r.DocumentId).Distinct().ToList();
        var documents = await readable.Where(d => ids.Contains(d.Id))
            .Select(d => new { d.Id, d.Title, d.SourcePath, Repository = d.Repository != null ? d.Repository.RepositoryName : null })
            .ToDictionaryAsync(d => d.Id, ct);
        var readableIds = documents.Keys.ToList();
        var indexes = wanted.Select(r => r.Passage - 1).Distinct().ToList();
        var chunks = (await db.Chunks.AsNoTracking().Where(c => readableIds.Contains(c.DocumentId) && indexes.Contains(c.Index))
            .Select(c => new { c.DocumentId, c.Index, c.Content, c.StartLine, c.Page, c.Doubtful }).ToListAsync(ct))
            .ToDictionary(c => new PassageReference(c.DocumentId, c.Index + 1));

        var numbers = new Dictionary<PassageReference, int>();
        var passages = new List<CitedPassage>();
        foreach (var reference in wanted)
        {
            if (!chunks.TryGetValue(reference, out var chunk)) continue;
            var document = documents[reference.DocumentId];
            numbers[reference] = passages.Count + 1;
            passages.Add(new(passages.Count + 1, reference.DocumentId, document.Title, reference.Passage, chunk.Content,
                chunk.StartLine, chunk.StartLine is { } first ? first + chunk.Content.AsSpan().TrimEnd('\n').Count('\n') : null,
                document.Repository, document.SourcePath, chunk.Page, chunk.Doubtful));
        }
        if (passages.Count == 0) return null;
        var marks = citations
            .Select(c => new CitationMark(c.Text, [.. c.References.Where(numbers.ContainsKey).Select(r => numbers[r]).Distinct()]))
            .Where(m => m.Sources.Count > 0).DistinctBy(m => m.Text).ToList();
        return new(passages, marks);
    }
}
