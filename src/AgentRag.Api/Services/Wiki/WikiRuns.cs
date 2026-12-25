using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Wakes the worker when a run is queued and lets a request cancel the run in progress.</summary>
public sealed class WikiRunQueue : BackgroundWorkQueue;

/// <summary>
/// Executes wiki runs outside HTTP requests, one at a time. A build can take longer than any request and must
/// survive a closed browser tab; it also survives a restart, because every stage saves what it finished.
/// </summary>
public sealed class WikiRunWorker(IServiceScopeFactory scopes, WikiRunQueue queue, ILogger<WikiRunWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        var recovered = false;
        var worked = false;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                // Runs interrupted by a restart or an application-pool recycle go back to the queue once.
                if (!recovered) recovered = await RecoverAsync(stoppingToken);
                if (await NextAsync(stoppingToken) is { } runId)
                {
                    worked = true;
                    await RunAsync(runId, stoppingToken);
                    continue;
                }
                if (worked) IdleMemory.Release();
                worked = false;
                await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
            catch (Exception ex)
            {
                logger.LogError(ex, "The wiki worker could not read its queue");
                await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
            }
        }
    }

    /// <summary>Queues the benchmark that follows a build, in a scope of its own: a failure there must not touch the build.</summary>
    private async Task<bool> MeasureAsync(WikiRun run)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            return scope.ServiceProvider.GetService<WikiBenchmarkAutomation>() is { } automation && await automation.QueueAfterAsync(run, CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "The benchmark that follows wiki run {RunId} could not be queued", run.Id);
            return false;
        }
    }

    private async Task<bool> RecoverAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var interrupted = await db.WikiRuns.Where(r => r.Status == WikiRunStatus.Running).ToListAsync(ct);
        foreach (var run in interrupted)
            (run.Status, run.Stage) = (WikiRunStatus.Queued, WikiStages.Queued);
        await db.SaveChangesAsync(ct);
        if (interrupted.Count > 0) logger.LogInformation("Requeued {Count} interrupted wiki runs", interrupted.Count);
        return true;
    }

    private async Task<int?> NextAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.WikiRuns.Where(r => r.Status == WikiRunStatus.Queued).OrderBy(r => r.Id).Select(r => (int?)r.Id).FirstOrDefaultAsync(ct);
    }

    internal async Task RunAsync(int runId, CancellationToken stopping)
    {
        using var cancellation = queue.Begin(runId, stopping);
        string status = WikiRunStatus.Completed;
        string? error = null;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var requestedBy = await scope.ServiceProvider.GetRequiredService<AppDbContext>().WikiRuns
                .Where(r => r.Id == runId).Select(r => r.RequestedById).SingleAsync(cancellation.Token);
            // Every model call of the build is charged to the user who asked for it and stops once that budget is spent.
            using var usage = AiUsageScope.Begin(new(requestedBy, AiFeatures.Wiki, runId, Enforce: true));
            await scope.ServiceProvider.GetRequiredService<WikiBuilder>().RunAsync(runId, cancellation.Token);
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested)
        {
            // The application is stopping: the run stays "running" and is requeued at the next start.
            return;
        }
        catch (OperationCanceledException) { status = WikiRunStatus.Cancelled; }
        catch (Exception ex)
        {
            status = WikiRunStatus.Failed;
            error = ex is LibraryException ? ex.Message : "The graph refresh failed. What was already built is kept; refresh again to continue.";
            if (ex is not LibraryException) logger.LogError(ex, "Wiki run {RunId} failed", runId);
        }
        finally { queue.End(runId); }

        // A fresh context: the builder's one may hold the changes that failed to save.
        await using var closing = scopes.CreateAsyncScope();
        var db = closing.ServiceProvider.GetRequiredService<AppDbContext>();
        if (await db.WikiRuns.SingleOrDefaultAsync(r => r.Id == runId, CancellationToken.None) is not { } run) return;
        // Queued before the build is shown as completed, so that whoever watches it finds the benchmark at once.
        var measure = status == WikiRunStatus.Completed && await MeasureAsync(run);
        (run.Status, run.Error, run.FinishedUtc) = (status, error, DateTime.UtcNow);
        if (status != WikiRunStatus.Completed) run.Stage = status;
        await db.SaveChangesAsync(CancellationToken.None);
        if (measure) closing.ServiceProvider.GetService<WikiBenchmarkQueue>()?.Signal();
    }
}
