using System.Text.Json.Serialization;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="Id">Page slug, or "doc:{id}" for a source document.</param>
public record WikiGraphNode(string Id, string Label, string Kind, string? Summary, int Degree);
/// <param name="Note">What the link means; like the evidence and origin, only given when they are asked for.</param>
/// <param name="Evidence">Citation of the text or line that shows the link.</param>
/// <param name="Origin">"code" when a line of the source code shows the link, "model" when the model stated it.</param>
public record WikiGraphEdge(string Source, string Target, string Kind,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Note = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Evidence = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Origin = null);
/// <param name="Citations">The evidence of the edges, resolved to documents and passages.</param>
public record WikiGraph(IReadOnlyList<WikiGraphNode> Nodes, IReadOnlyList<WikiGraphEdge> Edges, bool Truncated,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<WikiCitationDto>? Citations = null);
/// <param name="Functional">Functional pages (features, rules, concepts) connected to the starting point.</param>
/// <param name="Code">Code pages connected to the starting point, with what they do for it.</param>
/// <param name="Citations">Code and document citations that show the links, resolved to documents and passages.</param>
public record WikiTrace(IReadOnlyList<WikiPageSummary> Pages, IReadOnlyList<WikiLinkDto> Functional, IReadOnlyList<WikiLinkDto> Code,
    IReadOnlyList<WikiSourceDto> Sources, IReadOnlyList<WikiCitationDto>? Citations = null);

/// <summary>Follows the links between the pages of a wiki.</summary>
public class WikiGraphReader(AppDbContext db, WikiAccess wikiAccess, WikiCitations citations)
{
    public const int MaxGraphNodes = 1500;

    /// <param name="center">Slug of a page: only pages within <paramref name="depth"/> links of it are returned.</param>
    /// <param name="kinds">Page kinds to keep; all when empty.</param>
    /// <param name="includeSources">Adds the source documents of the pages as nodes.</param>
    /// <param name="linkKinds">Link kinds to follow and return, without the pages they leave alone; all when empty.</param>
    /// <param name="includeEvidence">Says of each edge what it means and what shows it: too heavy for a whole graph.</param>
    public async Task<WikiGraph> GraphAsync(string userId, int wikiId, CancellationToken ct, string? center = null, int depth = 1,
        IReadOnlyCollection<string>? kinds = null, bool includeSources = false, IReadOnlyCollection<string>? linkKinds = null, bool includeEvidence = false)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var pages = await wikiAccess.VisiblePages(snapshot, wikiId).Select(p => new { p.Id, p.Slug, p.Title, p.Kind, p.Summary }).ToListAsync(ct);
        var byId = pages.ToDictionary(p => p.Id);
        var links = (await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == wikiId)
                .Select(l => new { l.Id, l.FromPageId, l.ToPageId, l.Kind }).ToListAsync(ct))
            .Where(l => byId.ContainsKey(l.FromPageId) && byId.ContainsKey(l.ToPageId) && (linkKinds is not { Count: > 0 } || linkKinds.Contains(l.Kind))).ToList();

        var kept = linkKinds is { Count: > 0 } ? links.SelectMany(l => new[] { l.FromPageId, l.ToPageId }).ToHashSet() : pages.Select(p => p.Id).ToHashSet();
        if (!string.IsNullOrWhiteSpace(center))
        {
            var start = pages.FirstOrDefault(p => p.Slug == center || p.Slug == WikiText.Slug(center))
                ?? throw new LibraryException(404, "This page is unavailable.");
            kept = [start.Id];
            var frontier = new List<int> { start.Id };
            for (var level = 0; level < Math.Clamp(depth, 1, 4) && frontier.Count > 0; level++)
            {
                // The overview links to everything: walking through it would return the whole wiki.
                var from = frontier.Where(id => level == 0 || byId[id].Kind != WikiPageKinds.Overview).ToHashSet();
                frontier = links.SelectMany(l => from.Contains(l.FromPageId) ? [l.ToPageId] : from.Contains(l.ToPageId) ? new[] { l.FromPageId } : [])
                    .Where(kept.Add).ToList();
            }
        }
        if (kinds is { Count: > 0 }) kept.RemoveWhere(id => !kinds.Contains(byId[id].Kind));
        var truncated = kept.Count > MaxGraphNodes;
        var degree = links.SelectMany(l => new[] { l.FromPageId, l.ToPageId }).GroupBy(id => id).ToDictionary(g => g.Key, g => g.Count());
        if (truncated) kept = kept.OrderByDescending(id => degree.GetValueOrDefault(id)).Take(MaxGraphNodes).ToHashSet();

        var nodes = kept.Select(id => byId[id])
            .Select(p => new WikiGraphNode(p.Slug, p.Title, p.Kind, p.Summary, degree.GetValueOrDefault(p.Id))).ToList();
        var shown = links.Where(l => kept.Contains(l.FromPageId) && kept.Contains(l.ToPageId)).ToList();
        var shownIds = shown.Select(l => l.Id).ToArray();
        var details = (includeEvidence ? await db.WikiLinks.AsNoTracking().Where(l => shownIds.Contains(l.Id)).ToListAsync(ct) : []).ToDictionary(l => l.Id);
        var edges = shown.Select(l =>
        {
            var detail = details.GetValueOrDefault(l.Id);
            return new WikiGraphEdge(byId[l.FromPageId].Slug, byId[l.ToPageId].Slug, l.Kind, detail?.Note, detail?.Evidence, detail?.Origin);
        }).ToList();
        if (includeSources)
        {
            var ids = kept.ToArray();
            var sources = await db.WikiPageSources.AsNoTracking().Where(s => ids.Contains(s.PageId) && s.DocumentId != null)
                .Select(s => new { s.PageId, DocumentId = s.DocumentId!.Value, s.Document!.Title, Code = s.Document.RepositoryId != null && !s.Document.Indexed })
                .Take(MaxGraphNodes * 4).ToListAsync(ct);
            nodes.AddRange(sources.GroupBy(s => s.DocumentId)
                .Select(g => new WikiGraphNode($"doc:{g.Key}", g.First().Title, g.First().Code ? "code-file" : "document", null, g.Count())));
            edges.AddRange(sources.Select(s => new WikiGraphEdge(byId[s.PageId].Slug, $"doc:{s.DocumentId}", "source")));
        }
        return new(nodes, edges, truncated, includeEvidence ? await citations.ResolveAsync(snapshot, edges.Select(e => e.Evidence), ct) : null);
    }

    /// <summary>
    /// Follows the links between functional documentation and code from a page, a document or a repository file path.
    /// </summary>
    public async Task<WikiTrace> TraceAsync(string userId, int wikiId, string? slug, int? documentId, string? path, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var visible = wikiAccess.VisiblePages(snapshot, wikiId);
        IQueryable<WikiPage> start;
        if (!string.IsNullOrWhiteSpace(slug))
        {
            var wanted = WikiText.Slug(slug);
            start = visible.Where(p => p.Slug == slug || p.Slug == wanted);
        }
        else if (documentId is { } id)
        {
            start = visible.Where(p => p.Sources.Any(s => s.DocumentId == id));
        }
        else if (!string.IsNullOrWhiteSpace(path))
        {
            // The full path or its end at a folder boundary: "Orders/OrderService.cs" matches, "Service.cs" does not.
            var relative = path.Trim().Replace('\\', '/').TrimStart('/');
            var (whole, tail) = (":" + relative, "/" + relative);
#pragma warning disable CA1310 // EF Core translates EndsWith(string) to SQL; the StringComparison overload is not translatable.
            start = visible.Where(p => p.Sources.Any(s => s.SourceKey.EndsWith(whole) || s.SourceKey.EndsWith(tail)));
#pragma warning restore CA1310
        }
        else
        {
            throw new LibraryException(400, "Give a page slug, a document ID or a file path.");
        }

        var pages = await start.OrderBy(p => p.Kind).ThenBy(p => p.Title).Take(50).ToListAsync(ct);
        var ids = pages.Select(p => p.Id).ToArray();
        // "implements" goes from code to functional; both directions are followed, plus one hop through plain links
        // so a file's module page leads to the features its components implement.
        var around = await db.WikiLinks.AsNoTracking()
            .Where(l => (ids.Contains(l.FromPageId) && visible.Any(p => p.Id == l.ToPageId)) || (ids.Contains(l.ToPageId) && visible.Any(p => p.Id == l.FromPageId)))
            .Select(l => new { l.Kind, l.Note, l.Evidence, l.Origin, From = new { l.FromPage!.Id, l.FromPage.Slug, l.FromPage.Title, l.FromPage.Kind },
                To = new { l.ToPage!.Id, l.ToPage.Slug, l.ToPage.Title, l.ToPage.Kind } }).ToListAsync(ct);
        var others = around.Select(l => ids.Contains(l.From.Id) ? (Page: l.To, l.Kind, l.Note, l.Evidence, l.Origin) : (Page: l.From, l.Kind, l.Note, l.Evidence, l.Origin))
            .Where(o => !ids.Contains(o.Page.Id)).ToList();
        var functional = others.Where(o => WikiPageKinds.Functional.Contains(o.Page.Kind));
        var code = others.Where(o => WikiPageKinds.Technical.Contains(o.Page.Kind));
        // A page linked twice (implements and part-of) is listed once, with its most informative link.
        static IReadOnlyList<WikiLinkDto> Once(IEnumerable<WikiLinkDto> links) =>
            WikiPageReader.Order(links.Distinct().ToList()).DistinctBy(l => l.Slug).ToList();
        return new(pages.Select(p => new WikiPageSummary(p.Slug, p.Title, p.Kind, p.Summary, p.Stale, p.UpdatedUtc)).ToList(),
            Once(functional.Select(o => new WikiLinkDto(o.Page.Slug, o.Page.Title, o.Page.Kind, o.Kind, o.Note, o.Evidence, o.Origin))),
            Once(code.Select(o => new WikiLinkDto(o.Page.Slug, o.Page.Title, o.Page.Kind, o.Kind, o.Note, o.Evidence, o.Origin))),
            await citations.SourcesAsync(ids, ct),
            await citations.ResolveAsync(snapshot, others.Select(o => o.Evidence ?? o.Note), ct));
    }
}
