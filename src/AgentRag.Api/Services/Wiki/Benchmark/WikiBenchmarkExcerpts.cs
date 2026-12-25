using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>
/// Draws the texts benchmark questions are written from: half are passages of documents drawn at random, half are files
/// that a line of code connects, so that the questions do not all favour one side of the benchmark.
/// </summary>
public sealed class WikiBenchmarkExcerpts(AppDbContext db)
{
    private const int MaxCharacters = 4_000;
    private const int MaxLinkedCharacters = 2_500;
    /// <summary>Links read before drawing among them: a large project has thousands.</summary>
    private const int MaxLinks = 2_000;

    public async Task<IReadOnlyList<BenchmarkExcerpt>> DrawAsync(LibrarySnapshot snapshot, Wiki wiki, int count, CancellationToken ct)
    {
        var documents = await WikiAccess.ScopeDocuments(db, snapshot, wiki.FolderId).Where(d => d.Chunks.Any())
            .Select(d => new Candidate(d.Id, d.Title, d.FolderId, d.RepositoryId, d.SourcePath)).ToListAsync(ct);
        // Proposing again should bring other subjects.
        var used = await db.WikiBenchmarkQuestions.Where(q => q.WikiId == wiki.Id && q.SourceDocumentId != null)
            .Select(q => q.SourceDocumentId!.Value).Distinct().ToListAsync(ct);
        var excerpts = await LinkedAsync(wiki.Id, documents, [.. used], count / 2, ct);
        var taken = used.Concat(excerpts.Select(e => e.DocumentId)).ToHashSet();
        foreach (var document in Draw(documents, taken, count - excerpts.Count))
        {
            var passages = await db.Chunks.CountAsync(c => c.DocumentId == document.Id, ct);
            excerpts.Add(new(document.Id, [(document.Title, await TextAsync(document.Id, Random.Shared.Next(passages), MaxCharacters, ct))]));
        }
        return excerpts;
    }

    /// <summary>Documents not asked about yet come first, and prose fills up to half of the draw: code outnumbers it in a repository.</summary>
    private static IEnumerable<Candidate> Draw(List<Candidate> documents, HashSet<int> taken, int count)
    {
        var shuffled = documents.OrderBy(_ => Random.Shared.Next()).OrderBy(d => taken.Contains(d.Id)).ToList();
        var prose = shuffled.Where(d => d.IsProse && !taken.Contains(d.Id)).Take((count + 1) / 2).ToList();
        return prose.Concat(shuffled.Except(prose)).Take(count);
    }

    /// <summary>Two files per link: the one whose line shows it, and one its target was described from.</summary>
    private async Task<List<BenchmarkExcerpt>> LinkedAsync(int wikiId, List<Candidate> documents, HashSet<int> used, int count, CancellationToken ct)
    {
        var links = await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == wikiId && l.Origin == WikiLinkOrigins.Code && l.Evidence != null)
            .OrderBy(l => l.Id).Select(l => new { l.ToPageId, l.Evidence }).Take(MaxLinks).ToListAsync(ct);
        var files = documents.Where(d => d.RepositoryId is not null && d.Path is not null)
            .GroupBy(d => (d.RepositoryId!.Value, d.Path!)).ToDictionary(g => g.Key, g => g.MaxBy(d => d.Id)!);
        var byId = documents.ToDictionary(d => d.Id);
        var excerpts = new List<BenchmarkExcerpt>();
        foreach (var link in links.OrderBy(_ => Random.Shared.Next()))
        {
            if (excerpts.Count == count) break;
            if (WikiText.Citations(link.Evidence!) is not [{ RepositoryId: { } repository, Path: { } path } citation, ..]
                || !files.TryGetValue((repository, path), out var from) || used.Contains(from.Id)) continue;
            var sources = await db.WikiPageSources.Where(s => s.PageId == link.ToPageId && s.DocumentId != null && s.DocumentId != from.Id)
                .OrderBy(s => s.Id).Select(s => s.DocumentId!.Value).ToListAsync(ct);
            // The question is shown to the readers of its source: the other file must always have the same readers.
            if (sources.Select(id => byId.GetValueOrDefault(id)).FirstOrDefault(d => d is not null && d.FolderId == from.FolderId) is not { } to) continue;
            var start = await db.Chunks.Where(c => c.DocumentId == from.Id && c.StartLine != null && c.StartLine <= (citation.Line ?? 1))
                .MaxAsync(c => (int?)c.Index, ct) ?? 0;
            used.Add(from.Id);
            excerpts.Add(new(from.Id,
            [
                (from.Title, await TextAsync(from.Id, start, MaxLinkedCharacters, ct)),
                (to.Title, await TextAsync(to.Id, 0, MaxLinkedCharacters, ct))
            ]));
        }
        return excerpts;
    }

    /// <summary>The document's text from a passage on; the passages before it when it is too close to the end.</summary>
    private async Task<string> TextAsync(int documentId, int start, int characters, CancellationToken ct)
    {
        const int passages = 8;
        var last = await db.Chunks.Where(c => c.DocumentId == documentId).MaxAsync(c => c.Index, ct);
        var first = Math.Max(0, Math.Min(start, last - 1));
        var text = await db.Chunks.Where(c => c.DocumentId == documentId && c.Index >= first).OrderBy(c => c.Index).Take(passages).Select(c => c.Content).ToListAsync(ct);
        return WikiText.Truncate(string.Join('\n', text), characters);
    }

    private sealed record Candidate(int Id, string Title, int? FolderId, int? RepositoryId, string? Path)
    {
        public bool IsProse => WikiDelta.Type(new(Id, Title, RepositoryId, Path, null)) == WikiDelta.Document;
    }
}
