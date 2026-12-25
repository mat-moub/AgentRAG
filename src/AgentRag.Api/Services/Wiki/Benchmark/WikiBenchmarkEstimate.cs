using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>What a question costs, both answers and their checks included.</summary>
public sealed class WikiBenchmarkEstimate(AppDbContext db, IOptions<UsageOptions> options)
{
    /// <summary>The cost per question of the wiki's last benchmark, else the configured guess.</summary>
    public async Task<decimal> PerQuestionAsync(int wikiId, CancellationToken ct)
    {
        var last = await db.WikiBenchmarkRuns.AsNoTracking()
            .Where(r => r.WikiId == wikiId && r.Status == WikiRunStatus.Completed && r.Completed > 0 && r.CostUsd > 0)
            .OrderByDescending(r => r.Id).Select(r => new { r.CostUsd, r.Completed }).FirstOrDefaultAsync(ct);
        return last is null ? options.Value.Benchmarks.EstimatedQuestionUsd : last.CostUsd / last.Completed;
    }
}
