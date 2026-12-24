using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>
/// Builds a wiki in stages: what changed, extraction per source, resolution into the nodes of a graph, their cards, the edges
/// between them, then the entry document, indexing and checks. Every stage saves what it finished, so an
/// interrupted run continues where it stopped.
/// </summary>
internal sealed class WikiBuilder(AppDbContext db, WikiModel model, WikiRunTracker tracker, WikiListing listing, WikiExtraction extraction,
    WikiResolution resolution, WikiCodeAnalysis analysis, WikiWriting writing, WikiStructure structure, WikiImplementation implementation, WikiIndexing indexing, ILogger<WikiBuilder> logger)
{
    public const string OverviewSlug = "index";

    public async Task RunAsync(int runId, CancellationToken ct)
    {
        var row = await db.WikiRuns.SingleAsync(r => r.Id == runId, ct);
        var wiki = await db.Wikis.SingleAsync(w => w.Id == row.WikiId, ct);
        var run = new WikiBuild(row, wiki, new WikiRunStats());
        // A rebuild forgets what was extracted, once: a run resumed after a restart keeps what it already redid.
        var reset = row.Mode == WikiRunModes.Full && row.StartedUtc is null;
        (row.Status, row.StartedUtc, row.Error) = (WikiRunStatus.Running, row.StartedUtc ?? DateTime.UtcNow, null);
        await tracker.EnterAsync(run, WikiStages.Listing, 0, 0, ct);
        if (reset)
        {
            db.WikiSources.RemoveRange(await db.WikiSources.Where(s => s.WikiId == wiki.Id).ToListAsync(ct));
            foreach (var page in await db.WikiPages.Where(p => p.WikiId == wiki.Id).ToListAsync(ct)) page.InputHash = "";
            await db.SaveChangesAsync(ct);
            tracker.Forget(run);
        }

        var scope = await listing.ScopeAsync(run, ct);
        if (row.Mode != WikiRunModes.Lint) await BuildPagesAsync(run, scope, ct);
        await indexing.RunAsync(run, scope, ct);

        (run.Stats.InputTokens, run.Stats.OutputTokens) = (model.InputTokens, model.OutputTokens);
        // Entering "completed" closes the last stage, so its duration is in the stats.
        WikiRunTracker.Record(row, run.Stats, WikiStages.Completed, 0, 0);
        row.Stats = JsonSerializer.Serialize(run.Stats, JsonSerializerOptions.Web);
        await tracker.EnterAsync(run, WikiStages.Completed, 0, 0, ct);
        logger.LogInformation("Wiki {WikiId} run {RunId} completed: {Pages} pages, {Links} links", wiki.Id, runId, run.Stats.Pages, run.Stats.Links);
    }

    /// <summary>Every stage that needs the page plans, in a method of its own so that they are freed before the indexing stage.</summary>
    private async Task BuildPagesAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        await listing.UpdateManifestAsync(run, scope, ct);
        tracker.Forget(run);
        await extraction.RunAsync(run, scope, ct);
        var plans = await resolution.RunAsync(run, scope, ct);
        var code = await analysis.RunAsync(scope, plans, ct);
        await writing.RunAsync(run, plans, ct);
        await structure.LinkStructureAsync(run, plans, code, ct);
        await implementation.LinkAsync(run, plans, ct);
        tracker.Forget(run);
    }
}
