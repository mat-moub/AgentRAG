using System.Text.RegularExpressions;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Pgvector;
using Pgvector.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="Match">"literal" when the text was found in the page, "terms" when the page holds most words of the query,
/// "semantic" when the page is close in meaning.</param>
public record WikiPageHit(string Slug, string Title, string Kind, string Summary, string Match, string? Excerpt);

/// <summary>Searches the pages of a wiki: the whole query, then most of its words, then its meaning.</summary>
public class WikiSearch(AppDbContext db, WikiAccess wikiAccess, EmbeddingService embeddings)
{
    public const int MaxSearchTerms = 8;

    private static readonly HashSet<string> StopWords = new(StringComparer.OrdinalIgnoreCase)
    {
        "the", "and", "for", "with", "how", "does", "what", "which", "where", "when", "why", "this", "that", "from", "into", "are", "is",
        "les", "des", "une", "dans", "pour", "par", "sur", "aux", "est", "sont", "comment", "quoi", "que", "qui", "quel", "quelle",
        "quels", "quelles", "fonctionne", "fonctionnent", "avec", "sans", "leur", "leurs", "son", "ses", "cette", "ces", "dont",
    };

    /// <summary>Literal matches first, then pages close in meaning when the literal search leaves room.</summary>
    public async Task<IReadOnlyList<WikiPageHit>> SearchAsync(string userId, int wikiId, string query, int top, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var visible = wikiAccess.VisiblePages(snapshot, wikiId);
        query = query.Trim();
        var literal = await visible.Containing(db, query, content: true).OrderBy(p => p.Title).Take(top * 4)
            .Select(p => new { p.Slug, p.Title, p.Kind, p.Summary, p.Content }).ToListAsync(ct);
        var hits = literal
            .OrderByDescending(p => p.Title.Contains(query, StringComparison.OrdinalIgnoreCase))
            .ThenByDescending(p => p.Summary.Contains(query, StringComparison.OrdinalIgnoreCase))
            .Take(top)
            .Select(p => new WikiPageHit(p.Slug, p.Title, p.Kind, p.Summary, "literal",
                p.Content.Contains(query, StringComparison.OrdinalIgnoreCase) ? PassageExcerpt.Excerpt(p.Content, query, false, false) : null))
            .ToList();
        if (hits.Count < top) hits.AddRange(await TermHitsAsync(visible, query, top - hits.Count, hits.Select(h => h.Slug).ToHashSet(), ct));
        if (hits.Count >= top || !db.Database.IsRelational()) return hits;
        HalfVector vector;
        // The semantic pass only adds pages: when the embedding model is unavailable, the literal hits still answer.
        try { vector = EmbeddingService.ToHalfVector((await embeddings.GenerateAsync([query], ct: ct))[0].Vector); }
        catch (Exception ex) when (ex is not OperationCanceledException) { return hits; }
        var found = hits.Select(h => h.Slug).ToArray();
        var close = await visible.Where(p => p.Embedding != null && !found.Contains(p.Slug))
            .OrderBy(p => p.Embedding!.CosineDistance(vector)).Take(top - hits.Count)
            .Select(p => new WikiPageHit(p.Slug, p.Title, p.Kind, p.Summary, "semantic", null)).ToListAsync(ct);
        return [.. hits, .. close];
    }

    /// <summary>Distinctive words of a query: at least three characters, without common English and French words.</summary>
    internal static IReadOnlyList<string> Terms(string query) =>
        Regex.Split(query, @"[^\p{L}\p{N}_]+")
            .Where(t => t.Length >= 3 && !StopWords.Contains(t))
            .Distinct(StringComparer.OrdinalIgnoreCase).Take(MaxSearchTerms).ToList();

    /// <summary>
    /// Pages holding most of the words of a query that matched nowhere as a whole, such as a question or
    /// "calculation LMNP simulation". Ranked by the number of words found, then by words in the title and aliases.
    /// </summary>
    private async Task<IReadOnlyList<WikiPageHit>> TermHitsAsync(IQueryable<WikiPage> visible, string query, int top, HashSet<string> found,
        CancellationToken ct)
    {
        var terms = Terms(query);
        // A single word is the query itself, already searched literally.
        if (terms.Count < 2) return [];
        var matched = new Dictionary<int, int>();
        foreach (var term in terms)
        {
            foreach (var id in await visible.Containing(db, term, content: true).Select(p => p.Id).Take(200).ToListAsync(ct))
                matched[id] = matched.GetValueOrDefault(id) + 1;
        }
        var needed = Math.Max(2, (terms.Count + 1) / 2);
        var candidates = matched.Where(m => m.Value >= needed).OrderByDescending(m => m.Value).Take(top * 4).Select(m => m.Key).ToArray();
        if (candidates.Length == 0) return [];
        var pages = await visible.Where(p => candidates.Contains(p.Id))
            .Select(p => new { p.Id, p.Slug, p.Title, p.Kind, p.Summary, p.Aliases, p.Content }).ToListAsync(ct);
        int InHeading(string title, string[] aliases) =>
            terms.Count(t => title.Contains(t, StringComparison.OrdinalIgnoreCase) || aliases.Any(a => a.Contains(t, StringComparison.OrdinalIgnoreCase)));
        return pages.Where(p => !found.Contains(p.Slug))
            .OrderByDescending(p => matched[p.Id]).ThenByDescending(p => InHeading(p.Title, p.Aliases)).ThenBy(p => p.Title, StringComparer.OrdinalIgnoreCase)
            .Take(top)
            .Select(p => new WikiPageHit(p.Slug, p.Title, p.Kind, p.Summary, "terms",
                terms.FirstOrDefault(t => p.Content.Contains(t, StringComparison.OrdinalIgnoreCase)) is { } term
                    ? PassageExcerpt.Excerpt(p.Content, term, false, false)
                    : null))
            .ToList();
    }
}

internal static class WikiPageFilters
{
    /// <summary>Pages holding a text in their title, summary, aliases and, when asked, content.</summary>
    public static IQueryable<WikiPage> Containing(this IQueryable<WikiPage> pages, AppDbContext db, string text, bool content)
    {
        if (!db.Database.IsRelational())
        {
            var lower = text.ToLowerInvariant();
            return pages.Where(p => p.Title.ToLower().Contains(lower) || p.Summary.ToLower().Contains(lower) ||
                                    string.Join("\n", p.Aliases).ToLower().Contains(lower) || (content && p.Content.ToLower().Contains(lower)));
        }
        var like = "%" + DocumentFilters.EscapeLike(text) + "%";
        return pages.Where(p => EF.Functions.ILike(p.Title, like, @"\") || EF.Functions.ILike(p.Summary, like, @"\") ||
                                p.Aliases.Any(a => EF.Functions.ILike(a, like, @"\")) || (content && EF.Functions.ILike(p.Content, like, @"\")));
    }
}
