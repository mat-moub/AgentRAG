using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Wakes the worker when a benchmark is queued and lets a request cancel the one in progress.</summary>
public sealed class WikiBenchmarkQueue : BackgroundWorkQueue;

/// <summary>
/// Executes wiki benchmarks outside HTTP requests, one at a time so that they do not slow each other down, and only while
/// no wiki is being built. A benchmark survives a restart: each question is saved once measured.
/// </summary>
public sealed class WikiBenchmarkWorker(IServiceScopeFactory scopes, WikiBenchmarkQueue queue, ILogger<WikiBenchmarkWorker> logger) : BackgroundService
{
    private static readonly TimeSpan Pause = TimeSpan.FromSeconds(30);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        var recovered = false;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (!recovered) recovered = await RecoverAsync(stoppingToken);
                if (await NextAsync(stoppingToken) is { } runId) await RunAsync(runId, stoppingToken);
                else await queue.WaitAsync(Pause, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
            catch (Exception ex)
            {
                logger.LogError(ex, "The wiki benchmark worker could not read its queue");
                await queue.WaitAsync(Pause, stoppingToken);
            }
        }
    }

    /// <summary>Benchmarks interrupted by a restart go back to the queue.</summary>
    internal async Task<bool> RecoverAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        foreach (var run in await db.WikiBenchmarkRuns.Where(r => r.Status == WikiRunStatus.Running).ToListAsync(ct))
            run.Status = WikiRunStatus.Queued;
        await db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>The oldest queued benchmark; null when there is none or a wiki is being built.</summary>
    internal async Task<int?> NextAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var next = await db.WikiBenchmarkRuns.Where(r => r.Status == WikiRunStatus.Queued).OrderBy(r => r.Id).Select(r => (int?)r.Id).FirstOrDefaultAsync(ct);
        return next is null || await WikiBenchmarkRunner.WikiBuildsAsync(db, ct) ? null : next;
    }

    internal async Task RunAsync(int runId, CancellationToken stopping)
    {
        using var cancellation = queue.Begin(runId, stopping);
        var status = WikiRunStatus.Completed;
        string? error = null;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            if (!await scope.ServiceProvider.GetRequiredService<WikiBenchmarkRunner>().RunAsync(runId, cancellation.Token)) status = WikiRunStatus.Queued;
        }
        // The application is stopping: the benchmark stays "running" and is requeued at the next start.
        catch (OperationCanceledException) when (stopping.IsCancellationRequested) { return; }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested) { status = WikiRunStatus.Cancelled; }
        catch (Exception ex)
        {
            status = WikiRunStatus.Failed;
            error = ex is LibraryException ? ex.Message : "The benchmark failed. Try again later.";
            if (ex is not LibraryException) logger.LogError(ex, "Wiki benchmark {RunId} failed", runId);
        }
        finally { queue.End(runId); }

        // A fresh context: the runner's one may hold the changes that failed to save.
        await using var closing = scopes.CreateAsyncScope();
        var db = closing.ServiceProvider.GetRequiredService<AppDbContext>();
        // The wiki, and the benchmark with it, may have been deleted meanwhile.
        if (await db.WikiBenchmarkRuns.SingleOrDefaultAsync(r => r.Id == runId, CancellationToken.None) is not { } run) return;
        (run.Status, run.Error, run.FinishedUtc) = (status, error, WikiRunStatus.IsActive(status) ? null : DateTime.UtcNow);
        run.CostUsd = await db.AiUsage.Where(u => u.BenchmarkRunId == runId).SumAsync(u => u.CostUsd, CancellationToken.None);
        await db.SaveChangesAsync(CancellationToken.None);
    }
}
