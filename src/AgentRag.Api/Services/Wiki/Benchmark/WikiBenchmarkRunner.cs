using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>A question as it was when its benchmark was asked for.</summary>
public sealed record BenchmarkQuestion(string Text, string[] ExpectedFacts, int? SourceDocumentId = null);

/// <summary>
/// Executes one benchmark: each question is asked twice in a row, with and without the graph, and both answers are saved
/// together. Before each question it checks the access of the user, the limits and that no build is running, so a
/// benchmark that is interrupted resumes at its next question.
/// </summary>
public sealed class WikiBenchmarkRunner(AppDbContext db, WikiAccess wikiAccess, QuotaService quotas, WikiBenchmarkEstimate estimate,
    WikiBenchmarkProposer proposer, WikiBenchmarkAgent agent, WikiBenchmarkJudge judge, WikiBenchmarkQueue queue, ILogger<WikiBenchmarkRunner> logger,
    TimeProvider? timeProvider = null)
{
    /// <returns>False when a build is waiting: the benchmark goes back to the queue, since a build would distort its times.</returns>
    public async Task<bool> RunAsync(int runId, CancellationToken ct)
    {
        var run = await db.WikiBenchmarkRuns.SingleAsync(r => r.Id == runId, ct);
        (run.Status, run.StartedUtc) = (WikiRunStatus.Running, run.StartedUtc ?? DateTime.UtcNow);
        await db.SaveChangesAsync(ct);
        var questions = JsonSerializer.Deserialize<BenchmarkQuestion[]>(run.Questions)!;
        if (questions.Length == 0)
        {
            if (await WikiBuildsAsync(db, ct)) return false;
            try { questions = await PrepareAsync(run, ct); }
            catch (LibraryException ex) when (LibraryException.IsAiBudgetExhausted(ex)) { run.StopReason = WikiBenchmarkStops.Budget; }
        }
        var measured = (await db.WikiBenchmarkResults.Where(r => r.RunId == runId).Select(r => r.Position).ToListAsync(ct)).ToHashSet();
        run.Completed = measured.Count;
        var expected = await estimate.PerQuestionAsync(run.WikiId, ct);
        var spent = await SpentAsync(runId, ct);
        for (var position = 0; position < questions.Length; position++)
        {
            if (measured.Contains(position)) continue;
            var (wiki, _) = await wikiAccess.RequireAsync(run.RequestedById, run.WikiId, ct, write: true);
            if (await WikiBuildsAsync(db, ct)) return false;
            // The dearest question so far is a better guess than the average: a limit is better met early than passed.
            var allowance = await quotas.BenchmarkAllowanceAsync(run.RequestedById, spent, ct);
            if (allowance.RemainingUsd < expected)
            {
                run.StopReason = allowance.Limit;
                break;
            }
            var done = false;
            try
            {
                db.WikiBenchmarkResults.AddRange(await MeasureAsync(run, wiki.FolderId, position, questions[position], ct));
                measured.Add(position);
                done = true;
            }
            catch (LibraryException ex) when (LibraryException.IsAiBudgetExhausted(ex)) { run.StopReason = WikiBenchmarkStops.Budget; }
            catch (Exception ex) when (ModelFailures.IsRateLimit(ex) && !ct.IsCancellationRequested)
            {
                // Every wait was in vain: the next questions would fail the same way. Those already measured are kept.
                logger.LogWarning(ex, "Wiki benchmark {RunId} stopped at question {Position}: the model stays saturated", runId, position + 1);
                throw new LibraryException(503, ModelFailures.RateLimitMessage);
            }
            catch (Exception ex) when (ex is not LibraryException && !ct.IsCancellationRequested)
            {
                // One question the model could not answer does not lose the others.
                logger.LogWarning(ex, "Question {Position} of wiki benchmark {RunId} could not be measured", position + 1, runId);
                done = true;
            }
            var total = await SpentAsync(runId, ct);
            (expected, spent, run.CostUsd) = (Math.Max(expected, total - spent), total, total);
            if (done) run.Completed++;
            await db.SaveChangesAsync(ct);
            if (run.StopReason is not null) break;
        }
        if (measured.Count == 0 && run.StopReason is null) throw new InvalidOperationException("No question of the benchmark could be measured.");
        await db.SaveChangesAsync(ct);
        return true;
    }

    /// <summary>The questions of a benchmark queued after a build, written now when the wiki has none.</summary>
    private async Task<BenchmarkQuestion[]> PrepareAsync(WikiBenchmarkRun run, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(run.RequestedById, run.WikiId, ct, write: true);
        if (!await db.WikiBenchmarkQuestions.AnyAsync(q => q.WikiId == run.WikiId, ct)) await proposer.AddAsync(run.RequestedById, run.WikiId, run.Id, ct);
        var questions = await WikiBenchmarkQuestions.ActiveAsync(db, snapshot, run.WikiId, ct);
        if (questions.Length == 0) throw new LibraryException(409, WikiBenchmarkProposer.NothingProposed);
        (run.Questions, run.Total) = (JsonSerializer.Serialize(questions), questions.Length);
        await db.SaveChangesAsync(ct);
        return questions;
    }

    /// <summary>True while a wiki is being built, or waits to be: benchmarks give way to builds.</summary>
    internal static Task<bool> WikiBuildsAsync(AppDbContext db, CancellationToken ct) =>
        db.WikiRuns.AnyAsync(r => r.Status == WikiRunStatus.Queued || r.Status == WikiRunStatus.Running, ct);

    private async Task<WikiBenchmarkResult[]> MeasureAsync(WikiBenchmarkRun run, int folderId, int position, BenchmarkQuestion question, CancellationToken ct)
    {
        // The second answer may profit from what the provider cached for the first: each side goes first every other time.
        var graphFirst = position % 2 == 1;
        var live = new WikiBenchmarkLive(question.Text, graphFirst, timeProvider ?? TimeProvider.System);
        queue.Follow(run.Id, live);
        try
        {
            var first = await agent.AskAsync(run, folderId, question.Text, graphFirst, live, ct);
            live.Next();
            var second = await agent.AskAsync(run, folderId, question.Text, !graphFirst, live, ct);
            live.Next();
            using var usage = AiUsageScope.Begin(new(run.RequestedById, AiFeatures.Benchmark, Enforce: true, BenchmarkRunId: run.Id, Waiting: live.Wait));
            return [await ResultAsync(first, graphFirst), await ResultAsync(second, !graphFirst)];
        }
        finally { queue.Unfollow(run.Id); }

        async Task<WikiBenchmarkResult> ResultAsync(BenchmarkAnswer answer, bool withGraph) => new()
        {
            RunId = run.Id, Position = position, WithGraph = withGraph,
            DurationMs = (int)answer.Duration.TotalMilliseconds, ToolCalls = answer.Steps.Count,
            InputTokens = answer.Usage.InputTokens, OutputTokens = answer.Usage.OutputTokens, CostUsd = answer.Usage.CostUsd,
            FoundFacts = await judge.CheckAsync(question.Text, question.ExpectedFacts, answer.Text, ct),
            SourceCited = question.SourceDocumentId is { } source ? answer.Cites(source) : null,
            Answer = answer.Text, Steps = JsonSerializer.Serialize(answer.Steps, JsonSerializerOptions.Web), DocumentIds = [.. answer.Sources.DocumentIds.Union(question.SourceDocumentId is { } origin ? [origin] : [])]
        };
    }

    private Task<decimal> SpentAsync(int runId, CancellationToken ct) => db.AiUsage.Where(u => u.BenchmarkRunId == runId).SumAsync(u => u.CostUsd, ct);
}
