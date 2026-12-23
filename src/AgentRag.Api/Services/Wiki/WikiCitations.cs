using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public record WikiSourceDto(int? DocumentId, string Title, int? RepositoryId, string? Path);
/// <summary>A citation of a page or link note, resolved to the document that holds it today.</summary>
/// <param name="Passage">One-based passage to open with read_passages: the cited one, or the one holding the cited line.</param>
/// <param name="Path">Repository file path for code citations.</param>
public record WikiCitationDto(int DocumentId, string Title, int? Passage, string? Path, int? Line);

/// <summary>Finds the documents behind wiki text: the sources of its pages and the passages it cites.</summary>
public sealed class WikiCitations(AppDbContext db)
{
    public const int MaxCitations = 50;

    /// <summary>
    /// Resolves the doc: and repo: citations of wiki text to the readable document that holds them today and to the
    /// passage to open, so a reader goes straight to read_passages. Code is cited by path and line because document ids
    /// can change; the passage is the one whose first line is the closest before the cited line.
    /// </summary>
    public async Task<IReadOnlyList<WikiCitationDto>> ResolveAsync(LibrarySnapshot snapshot, IEnumerable<string?> texts, CancellationToken ct)
    {
        var citations = texts.Where(t => !string.IsNullOrEmpty(t)).SelectMany(t => WikiText.Citations(t!)).Distinct().Take(MaxCitations * 2).ToList();
        if (citations.Count == 0) return [];
        var readable = snapshot.Documents(db);
        var documentIds = citations.Where(c => c.DocumentId is not null).Select(c => c.DocumentId!.Value).Distinct().ToArray();
        var repositoryIds = citations.Where(c => c.RepositoryId is not null).Select(c => c.RepositoryId!.Value).Distinct().ToArray();
        var paths = citations.Where(c => c.Path is not null).Select(c => c.Path!).Distinct().ToArray();
        var documents = await readable.Where(d => documentIds.Contains(d.Id) ||
                (d.RepositoryId != null && repositoryIds.Contains(d.RepositoryId.Value) && d.SourcePath != null && paths.Contains(d.SourcePath)))
            .Select(d => new { d.Id, d.Title, d.RepositoryId, d.SourcePath }).ToListAsync(ct);
        var byId = documents.ToDictionary(d => d.Id);
        var byFile = documents.Where(d => d.RepositoryId is not null && d.SourcePath is not null)
            .GroupBy(d => (d.RepositoryId!.Value, d.SourcePath!)).ToDictionary(g => g.Key, g => g.MaxBy(d => d.Id)!);
        var files = byFile.Values.Select(d => d.Id).ToArray();
        var starts = (await db.Chunks.AsNoTracking().Where(c => files.Contains(c.DocumentId) && c.StartLine != null)
                .Select(c => new { c.DocumentId, c.Index, StartLine = c.StartLine!.Value }).ToListAsync(ct))
            .ToLookup(c => c.DocumentId);

        var resolved = new List<WikiCitationDto>();
        foreach (var citation in citations)
        {
            if (citation.DocumentId is { } id && byId.TryGetValue(id, out var document))
            {
                resolved.Add(new(id, document.Title, citation.Passage, document.SourcePath, null));
            }
            else if (citation is { RepositoryId: { } repository, Path: { } path } && byFile.TryGetValue((repository, path), out var file))
            {
                int? passage = citation.Line is { } line
                    ? starts[file.Id].Where(s => s.StartLine <= line).Select(s => (int?)s.Index + 1).Max() ?? 1
                    : null;
                resolved.Add(new(file.Id, file.Title, passage, path, citation.Line));
            }
        }
        return resolved.Distinct().Take(MaxCitations).ToList();
    }

    /// <summary>Documents the pages were written from. The caller has checked that these pages are visible.</summary>
    public async Task<IReadOnlyList<WikiSourceDto>> SourcesAsync(int[] pageIds, CancellationToken ct) =>
        (await db.WikiPageSources.AsNoTracking().Where(s => pageIds.Contains(s.PageId) && s.DocumentId != null)
            .Select(s => new WikiSourceDto(s.DocumentId, s.Document!.Title, s.Document.RepositoryId, s.Document.SourcePath)).ToListAsync(ct))
        .Distinct().OrderBy(s => s.Title, StringComparer.OrdinalIgnoreCase).Take(200).ToList();
}
