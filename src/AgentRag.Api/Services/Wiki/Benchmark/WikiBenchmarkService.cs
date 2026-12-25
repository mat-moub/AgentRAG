using System.Text.Json;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="CostUsd">Likely cost of a benchmark with the active questions.</param>
/// <param name="AvailableUsd">Most it may spend now: the tightest of the limits of one benchmark, of all benchmarks and of the AI budget.</param>
/// <param name="Limit">Which limit that is, one of <see cref="WikiBenchmarkStops"/>.</param>
public sealed record WikiBenchmarkEstimateDto(int Questions, decimal CostUsd, decimal AvailableUsd, string Limit);

/// <param name="Completed">Questions tried so far.</param>
/// <param name="StopReason">The limit that ended the benchmark early, one of <see cref="WikiBenchmarkStops"/>.</param>
/// <param name="Summary">Null until a question the caller may see was measured.</param>
/// <param name="HiddenQuestions">Measured questions left out because their answers rest on documents the caller cannot read.</param>
public sealed record WikiBenchmarkRunDto(int Id, string Status, string? StopReason, int Completed, int Total, decimal CostUsd,
    DateTime CreatedUtc, DateTime? StartedUtc, DateTime? FinishedUtc, string? Error, BenchmarkSummary? Summary, int HiddenQuestions);

/// <param name="FoundFacts">Indexes of the expected facts the answer states.</param>
/// <param name="SourceCited">Whether the answer cites the source of the question; null when it has none.</param>
public sealed record WikiBenchmarkAnswerDto(int DurationMs, int ToolCalls, long InputTokens, long OutputTokens, decimal CostUsd,
    IReadOnlyList<int> FoundFacts, bool? SourceCited, string Answer, IReadOnlyList<BenchmarkStep> Steps);
public sealed record WikiBenchmarkMeasuredQuestion(int Position, string Text, IReadOnlyList<string> ExpectedFacts,
    WikiBenchmarkAnswerDto WithoutGraph, WikiBenchmarkAnswerDto WithGraph);
/// <param name="Live">Where the question in progress has got; null when there is none.</param>
public sealed record WikiBenchmarkRunDetail(WikiBenchmarkRunDto Run, IReadOnlyList<WikiBenchmarkMeasuredQuestion> Questions, WikiBenchmarkLiveDto? Live);

/// <param name="AfterRefresh">Measures the wiki again after each refresh, on the budget of whoever refreshed it.</param>
public sealed record WikiBenchmarkSettings(bool AfterRefresh);

/// <summary>Queues, reads and cancels the benchmarks of a wiki; <see cref="WikiBenchmarkWorker"/> executes them.</summary>
public sealed class WikiBenchmarkService(AppDbContext db, WikiAccess wikiAccess, QuotaService quotas, WikiBenchmarkEstimate estimate, WikiBenchmarkQueue queue)
{
    private const int HistoryLength = 20;

    public async Task<WikiBenchmarkEstimateDto> EstimateAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var questions = await WikiBenchmarkQuestions.Visible(db, snapshot, wikiId).CountAsync(q => q.Enabled, ct);
        var allowance = await quotas.BenchmarkAllowanceAsync(userId, 0, ct);
        return new(questions, questions * await estimate.PerQuestionAsync(wikiId, ct), Math.Max(0, allowance.RemainingUsd), allowance.Limit);
    }

    public async Task<WikiBenchmarkSettings> SettingsAsync(string userId, int wikiId, CancellationToken ct) =>
        new((await wikiAccess.RequireAsync(userId, wikiId, ct)).Wiki.BenchmarkAfterRefresh);

    public async Task<WikiBenchmarkSettings> ChangeSettingsAsync(string userId, int wikiId, WikiBenchmarkSettings settings, CancellationToken ct)
    {
        var (wiki, _) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        wiki.BenchmarkAfterRefresh = settings.AfterRefresh;
        await db.SaveChangesAsync(ct);
        return settings;
    }

    public async Task<WikiBenchmarkRunDto> StartAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        if (!await db.WikiPages.AnyAsync(p => p.WikiId == wikiId, ct)) throw new LibraryException(409, "Build this wiki before measuring it.");
        var questions = await WikiBenchmarkQuestions.ActiveAsync(db, snapshot, wikiId, ct);
        if (questions.Length == 0) throw new LibraryException(400, "Add a question to the benchmark first.");
        if (await db.WikiBenchmarkRuns.AnyAsync(r => r.WikiId == wikiId && (r.Status == WikiRunStatus.Queued || r.Status == WikiRunStatus.Running), ct))
            throw new LibraryException(409, "A benchmark of this wiki is already running.");
        await quotas.EnsureCanRunBenchmarkAsync(userId, await estimate.PerQuestionAsync(wikiId, ct), ct);
        var run = new WikiBenchmarkRun
        {
            WikiId = wikiId, RequestedById = userId, Questions = JsonSerializer.Serialize(questions), Total = questions.Length, CreatedUtc = quotas.UtcNow
        };
        db.WikiBenchmarkRuns.Add(run);
        // The partial unique index settles a race between two requests.
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { throw new LibraryException(409, "A benchmark of this wiki is already running."); }
        queue.Signal();
        return Dto(run, [], Visibility.Everything);
    }

    /// <summary>The last benchmarks, newest first.</summary>
    public async Task<IReadOnlyList<WikiBenchmarkRunDto>> ListAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var runs = await db.WikiBenchmarkRuns.AsNoTracking().Where(r => r.WikiId == wikiId).OrderByDescending(r => r.Id).Take(HistoryLength).ToListAsync(ct);
        var ids = runs.Select(r => r.Id).ToArray();
        // The answers and their steps are the bulk of the rows and are not listed.
        var results = await db.WikiBenchmarkResults.AsNoTracking().Where(r => ids.Contains(r.RunId)).Select(r => new WikiBenchmarkResult
        {
            RunId = r.RunId, Position = r.Position, WithGraph = r.WithGraph, DurationMs = r.DurationMs, ToolCalls = r.ToolCalls,
            InputTokens = r.InputTokens, CostUsd = r.CostUsd, FoundFacts = r.FoundFacts, SourceCited = r.SourceCited, DocumentIds = r.DocumentIds
        }).ToListAsync(ct);
        var visibility = await VisibilityAsync(snapshot, wikiId, results, ct);
        return runs.Select(run => Dto(run, Pairs(results.Where(r => r.RunId == run.Id)), visibility)).ToList();
    }

    public async Task<WikiBenchmarkRunDetail> GetAsync(string userId, int wikiId, int runId, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var run = await RequireRunAsync(db.WikiBenchmarkRuns.AsNoTracking(), wikiId, runId, ct);
        var results = await db.WikiBenchmarkResults.AsNoTracking().Where(r => r.RunId == runId).ToListAsync(ct);
        var visibility = await VisibilityAsync(snapshot, wikiId, results, ct);
        var pairs = Pairs(results);
        var questions = Questions(run);
        return new(Dto(run, pairs, visibility), pairs.Where(visibility.Shows)
            .Select(p => new WikiBenchmarkMeasuredQuestion(p.Without.Position, questions[p.Without.Position].Text, questions[p.Without.Position].ExpectedFacts,
                Answer(p.Without), Answer(p.With))).ToList(),
            run.Status == WikiRunStatus.Running ? queue.Live(runId)?.Read(withQuestion: run.RequestedById == userId) : null);
    }

    public async Task<WikiBenchmarkRunDto> CancelAsync(string userId, int wikiId, int runId, CancellationToken ct)
    {
        await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        var run = await RequireRunAsync(db.WikiBenchmarkRuns, wikiId, runId, ct);
        // A running benchmark stops at its next model call and records the cancellation itself.
        if (!(run.Status == WikiRunStatus.Running && queue.Cancel(runId)) && WikiRunStatus.IsActive(run.Status))
        {
            (run.Status, run.FinishedUtc) = (WikiRunStatus.Cancelled, DateTime.UtcNow);
            await db.SaveChangesAsync(ct);
        }
        return Dto(run, [], Visibility.Everything);
    }

    private static async Task<WikiBenchmarkRun> RequireRunAsync(IQueryable<WikiBenchmarkRun> runs, int wikiId, int runId, CancellationToken ct) =>
        await runs.SingleOrDefaultAsync(r => r.Id == runId && r.WikiId == wikiId, ct) ?? throw new LibraryException(404, "This run is unavailable.");

    private static BenchmarkQuestion[] Questions(WikiBenchmarkRun run) => JsonSerializer.Deserialize<BenchmarkQuestion[]>(run.Questions)!;

    /// <summary>The two answers of each question, in the order of the questions.</summary>
    private static List<AnswerPair> Pairs(IEnumerable<WikiBenchmarkResult> results) =>
        results.GroupBy(r => r.Position).Where(g => g.Any(r => r.WithGraph) && g.Any(r => !r.WithGraph)).OrderBy(g => g.Key)
            .Select(g => new AnswerPair(g.First(r => !r.WithGraph), g.First(r => r.WithGraph))).ToList();

    private static WikiBenchmarkRunDto Dto(WikiBenchmarkRun run, List<AnswerPair> pairs, Visibility visibility)
    {
        var questions = Questions(run);
        var shown = pairs.Where(visibility.Shows).ToList();
        var summary = WikiBenchmarkVerdict.Compute([.. shown.Select(p =>
            new BenchmarkPair(Measure(p.Without), Measure(p.With), questions[p.Without.Position].ExpectedFacts.Length, p.Without.SourceCited is not null))]);
        return new(run.Id, run.Status, run.StopReason, run.Completed, run.Total, run.CostUsd, run.CreatedUtc, run.StartedUtc, run.FinishedUtc,
            run.Error is null ? null : ServerMessages.Localize(run.Error), summary, pairs.Count - shown.Count);
    }

    private static BenchmarkMeasure Measure(WikiBenchmarkResult result) =>
        new(result.DurationMs, result.ToolCalls, result.InputTokens, result.CostUsd, result.FoundFacts.Length, result.SourceCited == true);

    private static WikiBenchmarkAnswerDto Answer(WikiBenchmarkResult result) =>
        new(result.DurationMs, result.ToolCalls, result.InputTokens, result.OutputTokens, result.CostUsd, result.FoundFacts, result.SourceCited, result.Answer,
            JsonSerializer.Deserialize<BenchmarkStep[]>(result.Steps, JsonSerializerOptions.Web)!);

    /// <summary>
    /// A benchmark was run with the access of one user and is read by others: an answer is shown only to those who can read
    /// every document its tools returned and, as it may repeat any page, the whole wiki. A deleted document hides nothing.
    /// </summary>
    private async Task<Visibility> VisibilityAsync(LibrarySnapshot snapshot, int wikiId, List<WikiBenchmarkResult> results, CancellationToken ct)
    {
        var used = results.SelectMany(r => r.DocumentIds).Distinct().ToArray();
        var readable = snapshot.Documents(db).Select(d => d.Id);
        var unreadable = await db.Documents.Where(d => used.Contains(d.Id) && !readable.Contains(d.Id)).Select(d => d.Id).ToListAsync(ct);
        var wholeWiki = await wikiAccess.VisiblePages(snapshot, wikiId).CountAsync(ct) == await db.WikiPages.CountAsync(p => p.WikiId == wikiId, ct);
        return new(wholeWiki, [.. unreadable]);
    }

    private sealed record AnswerPair(WikiBenchmarkResult Without, WikiBenchmarkResult With);

    private sealed record Visibility(bool WholeWiki, HashSet<int> UnreadableDocuments)
    {
        public static readonly Visibility Everything = new(true, []);

        public bool Shows(AnswerPair pair) => WholeWiki && !pair.Without.DocumentIds.Concat(pair.With.DocumentIds).Any(UnreadableDocuments.Contains);
    }
}
