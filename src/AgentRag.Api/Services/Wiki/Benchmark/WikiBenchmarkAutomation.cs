using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>
/// Queues a benchmark once a wiki was built: always after its first build, then after each refresh when its writers asked
/// for it. Nobody confirms its cost, so it gives up as soon as it would eat into what the user keeps for their questions.
/// </summary>
public sealed class WikiBenchmarkAutomation(AppDbContext db, QuotaService quotas, WikiBenchmarkEstimate estimate, IOptions<UsageOptions> options)
{
    /// <param name="build">The build that has just succeeded, whether or not it is saved as completed yet.</param>
    /// <returns>True when a benchmark was queued.</returns>
    public async Task<bool> QueueAfterAsync(WikiRun build, CancellationToken ct)
    {
        if (build.Mode == WikiRunModes.Lint || !await WantedAsync(build, ct) || !await AffordableAsync(build, ct)) return false;
        if (await db.WikiBenchmarkRuns.AnyAsync(r => r.WikiId == build.WikiId && (r.Status == WikiRunStatus.Queued || r.Status == WikiRunStatus.Running), ct))
            return false;
        // The questions are left empty: the benchmark fills them in when it starts, after proposing some if there are none.
        db.WikiBenchmarkRuns.Add(new() { WikiId = build.WikiId, RequestedById = build.RequestedById, CreatedUtc = quotas.UtcNow });
        await db.SaveChangesAsync(ct);
        return true;
    }

    private async Task<bool> WantedAsync(WikiRun build, CancellationToken ct)
    {
        if (!await db.WikiPages.AnyAsync(p => p.WikiId == build.WikiId, ct)) return false;
        var questions = await db.WikiBenchmarkQuestions.Where(q => q.WikiId == build.WikiId).Select(q => q.Enabled).ToListAsync(ct);
        // Questions that are all turned off say that nobody wants a benchmark now.
        if (questions.Count > 0 && !questions.Contains(true)) return false;
        var refreshed = await db.WikiRuns.AnyAsync(r => r.WikiId == build.WikiId && r.Id != build.Id && r.Mode != WikiRunModes.Lint && r.Status == WikiRunStatus.Completed, ct);
        if (!refreshed) return !await db.WikiBenchmarkRuns.AnyAsync(r => r.WikiId == build.WikiId, ct);
        if (!await db.Wikis.AnyAsync(w => w.Id == build.WikiId && w.BenchmarkAfterRefresh, ct)) return false;
        // A refresh that changed no page would only measure the same thing again.
        var stats = build.Stats is null ? null : JsonSerializer.Deserialize<WikiRunStats>(build.Stats, JsonSerializerOptions.Web);
        return stats is null || stats.PagesCreated + stats.PagesUpdated + stats.PagesRemoved > 0;
    }

    private async Task<bool> AffordableAsync(WikiRun build, CancellationToken ct)
    {
        var allowance = await quotas.BenchmarkAllowanceAsync(build.RequestedById, 0, ct);
        if (allowance.RemainingUsd < WikiBenchmarkVerdict.MinQuestions * await estimate.PerQuestionAsync(build.WikiId, ct)) return false;
        var entitlements = await quotas.GetEntitlementsAsync(build.RequestedById, ct);
        return entitlements.Unlimited
            || entitlements.AiBudgetUsd - await quotas.SpentAsync(build.RequestedById, ct) >= options.Value.Benchmarks.AutomaticReserveUsd;
    }
}
