using System.ComponentModel;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>The agent's tools on wikis, limited to what one user can read in the folder of one conversation.</summary>
/// <param name="sources">Records the documents a wiki page leads to, when given.</param>
internal sealed class AgentWikiTools(WikiService wikis, WikiSearch search, WikiPageReader pages, LibraryAccess access, string userId, int? folderId,
    SourceLedger? sources, CancellationToken ct)
{
    public IEnumerable<AITool> All =>
    [
        AIFunctionFactory.Create(WikiSearch, "wiki_search"),
        AIFunctionFactory.Create(WikiReadPage, "wiki_read_page")
    ];

    [Description("Search the wikis of the user's folders: LLM-compiled pages on features, concepts, rules and code. Use it first to get context on a subject, then read the best pages with wiki_read_page. Returns, per wiki, its wikiId, folder, last refresh date and matching pages (slug, title, kind, summary, excerpt). Wiki text may be stale: confirm facts in the sources.")]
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
        [Description("Page slug, as returned by wiki_search or used in a [[slug]] link. 'index' is the overview page.")] string slug)
    {
        if (string.IsNullOrWhiteSpace(slug) || slug.Length > 200) return AgentTools.Serialize(new { error = "Provide a page slug of at most 200 characters." });
        try
        {
            // A wiki outside the chat's folder scope is as unavailable as one the user cannot read.
            var wiki = (await ScopedWikisAsync()).FirstOrDefault(w => w.Id == wikiId)
                ?? throw new LibraryException(404, "This item is unavailable or you no longer have access.");
            var page = await pages.ReadAsync(userId, wiki.Id, slug.Trim(), ct);
            // The page's sources and citations are leads the answer may cite, by the titles given here.
            foreach (var citation in page.Citations ?? []) sources?.Record(citation.DocumentId, citation.Title);
            foreach (var source in page.Sources) if (source.DocumentId is { } id) sources?.Record(id, source.Title);
            return AgentTools.Serialize(new { refreshedUtc = wiki.RefreshedUtc, page });
        }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    /// <summary>Wikis of the folder itself or any descendant. Access is checked by the wiki services on each call.</summary>
    private async Task<List<WikiDto>> ScopedWikisAsync()
    {
        var all = await wikis.ListAsync(userId, ct);
        if (folderId is not { } scope) return [.. all];
        var inside = (await access.LoadAsync(userId, ct)).Descendants(scope);
        return [.. all.Where(w => inside.Contains(w.FolderId))];
    }
}
