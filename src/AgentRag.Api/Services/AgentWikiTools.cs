using System.ComponentModel;
using AgentRag.Api.Data;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>The agent's tools on wikis, limited to what one user can read in the folder of one conversation.</summary>
/// <param name="sources">Records the documents a wiki page leads to, when given.</param>
/// <param name="onlyWikiId">Leaves out every other wiki of the folder, when given.</param>
internal sealed class AgentWikiTools(WikiService wikis, WikiSearch search, WikiPageReader pages, WikiGraphReader graphs, LibraryAccess access, string userId, int? folderId,
    SourceLedger? sources, CancellationToken ct, int? onlyWikiId = null)
{
    /// <summary>Most pages a graph answer holds.</summary>
    private const int MaxGraphPages = 40;

    public IEnumerable<AITool> All =>
    [
        AIFunctionFactory.Create(WikiSearch, "wiki_search"),
        AIFunctionFactory.Create(WikiReadPage, "wiki_read_page"),
        AIFunctionFactory.Create(WikiGraph, "wiki_graph")
    ];

    [Description("Search the wikis of the user's folders: graphs of short pages of cited facts on features, concepts, rules and code. Use it first to get context on a subject, then read the best pages with wiki_read_page. Returns, per wiki, its wikiId, folder, last refresh date and matching pages (slug, title, kind, summary, excerpt). Wiki text may be stale: confirm facts in the sources.")]
    public async Task<string> WikiSearch(
        [Description("A term, name or self-contained question.")] string query,
        [Description("Wiki ID to search; omit to search every wiki in scope.")] int? wikiId = null)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Length > 8000)
            return AgentTools.Serialize(new { error = "Provide a non-empty query of at most 8,000 characters." });
        try
        {
            var scoped = await ScopedWikisAsync();
            if (wikiId is { } id) scoped = [.. scoped.Where(w => w.Id == id)];
            if (scoped.Count == 0) return AgentTools.Serialize(new { wikis = Array.Empty<object>() });
            var results = new List<object>();
            foreach (var wiki in scoped.Where(w => w.Pages > 0).Take(8))
            {
                results.Add(new
                {
                    wikiId = wiki.Id, folder = wiki.Folder, refreshedUtc = wiki.RefreshedUtc,
                    pages = await search.SearchAsync(userId, wiki.Id, query.Trim(), 5, ct)
                });
            }

            return AgentTools.Serialize(new { wikis = results });
        }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    [Description("Read one wiki page in full: markdown content, summary, links to and from other pages (implements links go from code pages to functional pages), its source documents and its citations resolved to documentId and passage. Follow [[slug]] links with this tool. The content is a model's summary that may be stale: confirm facts with read_passages on its citations and cite those sources, not the page.")]
    public async Task<string> WikiReadPage(
        [Description("Wiki ID, as returned by wiki_search.")] int wikiId,
        [Description("Page slug, as returned by wiki_search or used in a [[slug]] link. 'index' is the entry document: the architecture of the project and where to look.")] string slug)
    {
        if (string.IsNullOrWhiteSpace(slug) || slug.Length > 200) return AgentTools.Serialize(new { error = "Provide a page slug of at most 200 characters." });
        try
        {
            var wiki = await RequireAsync(wikiId);
            var page = await pages.ReadAsync(userId, wiki.Id, slug.Trim(), ct);
            // The page's sources and citations are leads the answer may cite, by the titles given here.
            foreach (var citation in page.Citations ?? []) sources?.Record(citation.DocumentId, citation.Title);
            foreach (var source in page.Sources) if (source.DocumentId is { } id) sources?.Record(id, source.Title);
            return AgentTools.Serialize(new { refreshedUtc = wiki.RefreshedUtc, page });
        }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    [Description("See how one wiki page connects to others: the pages within a few links of it (slug, title, kind, summary) and the typed links between them (implements, part-of, depends-on, uses, stores, exposes, governs, related; for 'uses' the source uses the target), each with a note, its evidence and its origin ('code' when a line of code shows it, 'model' when a model stated it). Use it for questions about structure, dependencies or impact: what uses this, what does it depend on, which rules govern it. The evidence is resolved in citations to documentId and passage: confirm with read_passages and cite those sources.")]
    public async Task<string> WikiGraph(
        [Description("Wiki ID, as returned by wiki_search.")] int wikiId,
        [Description("Slug of the page to look around.")] string slug,
        [Description("Number of links to follow, 1 or 2.")] int depth = 1,
        [Description("Comma-separated link kinds to follow, e.g. 'uses,depends-on'; all when omitted.")] string? linkKinds = null)
    {
        if (string.IsNullOrWhiteSpace(slug) || slug.Length > 200) return AgentTools.Serialize(new { error = "Provide a page slug of at most 200 characters." });
        var kinds = linkKinds?.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries) ?? [];
        if (kinds.Any(k => !WikiLinkKinds.All.Contains(k))) return AgentTools.Serialize(new { error = "Link kinds are: " + string.Join(", ", WikiLinkKinds.All) + "." });
        try
        {
            var wiki = await RequireAsync(wikiId);
            var graph = await graphs.GraphAsync(userId, wiki.Id, ct, slug.Trim(), Math.Clamp(depth, 1, 2), linkKinds: kinds, includeEvidence: true);
            // A hub has more neighbours than an answer needs: the closest to the subject, then the most connected, are kept.
            var wanted = WikiText.Slug(slug);
            var near = graph.Edges.Where(e => e.Source == wanted || e.Target == wanted).SelectMany(e => new[] { e.Source, e.Target }).ToHashSet(StringComparer.Ordinal);
            var nodes = graph.Nodes.OrderBy(n => n.Id != wanted).ThenBy(n => !near.Contains(n.Id)).ThenByDescending(n => n.Degree).Take(MaxGraphPages).ToList();
            var kept = nodes.Select(n => n.Id).ToHashSet(StringComparer.Ordinal);
            var edges = graph.Edges.Where(e => kept.Contains(e.Source) && kept.Contains(e.Target)).ToList();
            foreach (var citation in graph.Citations ?? []) sources?.Record(citation.DocumentId, citation.Title);
            return AgentTools.Serialize(new { refreshedUtc = wiki.RefreshedUtc, pages = nodes, links = edges, citations = graph.Citations, truncated = nodes.Count < graph.Nodes.Count });
        }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    /// <summary>A wiki outside the chat's folder scope is as unavailable as one the user cannot read.</summary>
    private async Task<WikiDto> RequireAsync(int wikiId) => (await ScopedWikisAsync()).FirstOrDefault(w => w.Id == wikiId)
        ?? throw new LibraryException(404, "This item is unavailable or you no longer have access.");

    /// <summary>Wikis of the folder itself or any descendant. Access is checked by the wiki services on each call.</summary>
    private async Task<List<WikiDto>> ScopedWikisAsync()
    {
        var all = (await wikis.ListAsync(userId, ct)).Where(w => onlyWikiId is null || w.Id == onlyWikiId);
        if (folderId is not { } scope) return [.. all];
        var inside = (await access.LoadAsync(userId, ct)).Descendants(scope);
        return [.. all.Where(w => inside.Contains(w.FolderId))];
    }
}
