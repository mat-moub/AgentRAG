using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Writes the home page of a wiki, which presents its other pages.</summary>
internal sealed class WikiOverviewWriter(AppDbContext db, WikiModel model, ILogger<WikiOverviewWriter> logger)
{
    /// <summary>Writes the overview when the list of pages changed; returns the pages with it.</summary>
    public async Task<List<WikiPage>> WriteAsync(WikiBuild run, List<WikiPage> pages, CancellationToken ct)
    {
        var overview = pages.FirstOrDefault(p => p.Kind == WikiPageKinds.Overview);
        var listed = pages.Where(p => p.Kind != WikiPageKinds.Overview).OrderBy(p => PagePlan.Rank(p.Kind)).ThenBy(p => p.Title, StringComparer.OrdinalIgnoreCase)
            .Take(250).Select(p => new PageReference(p.Slug, p.Title, p.Kind, WikiText.Truncate(p.Summary, 200))).ToList();
        if (listed.Count == 0)
        {
            if (overview is not null) db.WikiPages.Remove(overview);
            await db.SaveChangesAsync(ct);
            return pages.Where(p => p != overview).ToList();
        }
        var hash = WikiText.Hash(JsonSerializer.Serialize(new { listed, run.Wiki.Language, run.Wiki.Guidelines }));
        if (overview?.InputHash == hash) return pages;
        var name = await db.Folders.Where(f => f.Id == run.Wiki.FolderId).Select(f => f.Name).SingleAsync(ct);
        WrittenPage written;
        try { written = await model.WriteOverviewAsync(name, listed, run.Wiki.Language, run.Wiki.Guidelines, ct); }
        catch (Exception ex) when (ModelCalls.CanContinue(ex))
        {
            // The pages are usable without their home page; it is written at the next refresh.
            logger.LogWarning(ex, "Wiki {WikiId}: the overview could not be written", run.Wiki.Id);
            return pages;
        }
        if (overview is null)
        {
            db.WikiPages.Add(overview = new WikiPage { WikiId = run.Wiki.Id, Slug = WikiBuilder.OverviewSlug, Kind = WikiPageKinds.Overview });
            pages = [.. pages, overview];
        }
        var slugs = listed.Select(p => p.Slug).ToHashSet(StringComparer.Ordinal);
        (overview.Title, overview.Summary) = (WikiText.Truncate(name, 200), WikiText.Truncate(written.Summary?.Trim(), 1000));
        overview.Content = WikiText.ReplaceLinks(written.Content?.Trim() ?? "", (slug, label) => slugs.Contains(slug) ? $"[[{slug}|{label}]]" : null);
        (overview.InputHash, overview.UpdatedUtc, overview.Embedding) = (hash, DateTime.UtcNow, null);
        await db.SaveChangesAsync(ct);
        return pages;
    }
}
