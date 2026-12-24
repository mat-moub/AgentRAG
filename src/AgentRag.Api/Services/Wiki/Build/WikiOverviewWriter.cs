using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>
/// Writes the entry document of the graph, once its nodes and edges are known: the global architecture of the project and
/// where to look, as an AGENTS.md would say it.
/// </summary>
internal sealed class WikiOverviewWriter(AppDbContext db, WikiModel model, ILogger<WikiOverviewWriter> logger)
{
    private const int MaxModules = 80;
    private const int MaxConnections = 6;
    private const int SummaryLength = 200;

    /// <summary>Most nodes of each kind presented to the model, the most connected first.</summary>
    private static readonly Dictionary<string, int> MaxSubjects = new(StringComparer.Ordinal)
    {
        [WikiPageKinds.Feature] = 60, [WikiPageKinds.Rule] = 40, [WikiPageKinds.Concept] = 30, [WikiPageKinds.Component] = 60,
        [WikiPageKinds.DataEntity] = 40, [WikiPageKinds.Api] = 40, [WikiPageKinds.External] = 30
    };

    /// <summary>Writes the overview when what it presents changed; returns the pages with it.</summary>
    public async Task<List<WikiPage>> WriteAsync(WikiBuild run, WikiScope scope, List<WikiPage> pages, CancellationToken ct)
    {
        var overview = pages.FirstOrDefault(p => p.Kind == WikiPageKinds.Overview);
        if (pages.All(p => p.Kind == WikiPageKinds.Overview))
        {
            if (overview is not null) db.WikiPages.Remove(overview);
            await db.SaveChangesAsync(ct);
            return [];
        }
        var files = ProjectFiles.Choose(scope.Documents.Values);
        var brief = await BriefAsync(run.Wiki, pages, files, ct);
        var hash = WikiText.Hash(JsonSerializer.Serialize(brief));
        if (overview?.InputHash != hash)
        {
            WrittenPage written;
            try { written = await model.WriteOverviewAsync(brief, ct); }
            catch (Exception ex) when (ModelCalls.CanContinue(ex))
            {
                // The graph is usable without its entry document; it is written at the next refresh.
                logger.LogWarning(ex, "Wiki {WikiId}: the overview could not be written", run.Wiki.Id);
                return pages;
            }
            if (overview is null)
            {
                db.WikiPages.Add(overview = new WikiPage { WikiId = run.Wiki.Id, Slug = WikiBuilder.OverviewSlug, Kind = WikiPageKinds.Overview });
                pages = [.. pages, overview];
            }
            var slugs = pages.Where(p => p != overview).Select(p => p.Slug).ToHashSet(StringComparer.Ordinal);
            (overview.Title, overview.Summary) = (WikiText.Truncate(brief.Name, 200), WikiText.Truncate(written.Summary?.Trim(), 1000));
            overview.Content = WikiText.ReplaceLinks(written.Content?.Trim() ?? "", (slug, label) => slugs.Contains(slug) ? $"[[{slug}|{label}]]" : null);
            (overview.InputHash, overview.UpdatedUtc, overview.Embedding) = (hash, DateTime.UtcNow, null);
        }
        overview.Stale = false;
        await db.SaveChangesAsync(ct);
        // It quotes these files, so it is shown only to users who can read them.
        var sources = await db.WikiPageSources.Where(s => s.PageId == overview.Id).ToListAsync(ct);
        db.SyncWikiPageSources(overview.Id, sources, files.ToDictionary(f => WikiDelta.Key(f), f => (int?)f.Id, StringComparer.Ordinal));
        await db.SaveChangesAsync(ct);
        return pages;
    }

    private async Task<ProjectBrief> BriefAsync(Wiki wiki, List<WikiPage> pages, IReadOnlyList<ScopeDocument> files, CancellationToken ct)
    {
        var name = await db.Folders.Where(f => f.Id == wiki.FolderId).Select(f => f.Name).SingleAsync(ct);
        var byId = pages.Where(p => p.Kind != WikiPageKinds.Overview).ToDictionary(p => p.Id);
        var links = (await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == wiki.Id).Select(l => new { l.FromPageId, l.ToPageId, l.Kind }).ToListAsync(ct))
            .Where(l => byId.ContainsKey(l.FromPageId) && byId.ContainsKey(l.ToPageId))
            .Select(l => (From: byId[l.FromPageId], To: byId[l.ToPageId], l.Kind)).ToList();
        var ends = links.SelectMany(l => new[] { (Page: l.From, Other: l.To, l.Kind), (Page: l.To, Other: l.From, l.Kind) }).ToLookup(l => l.Page, l => (l.Other, l.Kind));
        var ranked = byId.Values.OrderByDescending(p => ends[p].Count()).ThenBy(p => p.Slug, StringComparer.Ordinal).ToList();
        var dependencies = links.Where(l => l.Kind == WikiLinkKinds.DependsOn && l.To.Kind == WikiPageKinds.Module).ToLookup(l => l.From, l => l.To.Slug);

        var modules = ranked.Where(p => p.Kind == WikiPageKinds.Module).Take(MaxModules)
            .Select(p => new ModuleBrief(Reference(p), p.Aliases.FirstOrDefault(a => a.Contains(": ", StringComparison.Ordinal)) ?? "",
                dependencies[p].Order(StringComparer.Ordinal).ToList())).ToList();
        var subjects = ranked.Where(p => MaxSubjects.ContainsKey(p.Kind)).GroupBy(p => p.Kind).OrderBy(g => PagePlan.Rank(g.Key))
            .SelectMany(g => g.Take(MaxSubjects[g.Key]))
            .Select(p => new SubjectBrief(Reference(p), ends[p]
                .Where(e => e.Kind != WikiLinkKinds.Related && WikiPageKinds.Technical.Contains(e.Other.Kind))
                .OrderByDescending(e => e.Kind == WikiLinkKinds.Implements).ThenByDescending(e => ends[e.Other].Count()).ThenBy(e => e.Other.Slug, StringComparer.Ordinal)
                .Select(e => e.Other.Slug).Distinct().Take(MaxConnections).ToList())).ToList();
        return new(name, modules, subjects, await ReadAsync(files, ct), wiki.Language, wiki.Guidelines);
    }

    private async Task<IReadOnlyList<ProjectFile>> ReadAsync(IReadOnlyList<ScopeDocument> files, CancellationToken ct)
    {
        var result = new List<ProjectFile>();
        foreach (var file in files)
        {
            var max = ProjectFiles.MaxCharacters(file);
            var text = await db.DocumentTexts.AsNoTracking().Where(t => t.DocumentId == file.Id)
                .Select(t => t.Content.Length > max ? t.Content.Substring(0, max) : t.Content).FirstOrDefaultAsync(ct);
            if (!string.IsNullOrWhiteSpace(text)) result.Add(new(file.SourcePath!, WikiText.CodeCitation(file.RepositoryId!.Value, file.SourcePath!, null), text));
        }
        return result;
    }

    private static PageReference Reference(WikiPage page) => new(page.Slug, page.Title, page.Kind, WikiText.Truncate(page.Summary, SummaryLength));
}
