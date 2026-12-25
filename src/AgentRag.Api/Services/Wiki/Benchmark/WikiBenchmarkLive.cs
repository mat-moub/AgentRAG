using System.Collections.Concurrent;

namespace AgentRag.Api.Services;

/// <summary>What a benchmark does with a question: two answers, in either order, then their check.</summary>
public static class WikiBenchmarkStages
{
    public const string WithoutGraph = "without_graph";
    public const string WithGraph = "with_graph";
    public const string Checking = "checking";
}

/// <summary>Where the question in progress has got.</summary>
/// <param name="Question">Null for anyone but the user who asked for the benchmark: it may tell of documents others cannot read.</param>
/// <param name="Stages">The stages of the question in order, among <see cref="WikiBenchmarkStages"/>.</param>
/// <param name="Current">Index of the stage in progress.</param>
/// <param name="Searches">Tools called so far in this stage.</param>
/// <param name="ElapsedSeconds">Time since this stage started.</param>
/// <param name="WaitSeconds">Time before a saturated model is asked again; null when it is not.</param>
public sealed record WikiBenchmarkLiveDto(string? Question, IReadOnlyList<string> Stages, int Current, int Searches, int ElapsedSeconds, int? WaitSeconds);

/// <summary>
/// Follows one question while it is measured. It is kept in memory only: it is worth nothing once the question is measured
/// or the application restarted.
/// </summary>
public sealed class WikiBenchmarkLive(string question, bool graphFirst, TimeProvider time)
{
    private readonly Lock gate = new();
    private readonly string[] stages = graphFirst
        ? [WikiBenchmarkStages.WithGraph, WikiBenchmarkStages.WithoutGraph, WikiBenchmarkStages.Checking]
        : [WikiBenchmarkStages.WithoutGraph, WikiBenchmarkStages.WithGraph, WikiBenchmarkStages.Checking];
    private int current;
    private int searches;
    private DateTimeOffset since = time.GetUtcNow();
    private DateTimeOffset? waitingUntil;

    public void Next()
    {
        lock (gate)
        {
            (current, searches, since, waitingUntil) = (current + 1, 0, time.GetUtcNow(), null);
        }
    }

    public void Searched()
    {
        lock (gate) searches++;
    }

    public void Wait(DateTimeOffset? until)
    {
        lock (gate) waitingUntil = until;
    }

    public WikiBenchmarkLiveDto Read(bool withQuestion)
    {
        lock (gate)
        {
            var now = time.GetUtcNow();
            return new(withQuestion ? question : null, stages, current, searches, (int)(now - since).TotalSeconds,
                waitingUntil is { } until ? Math.Max(0, (int)Math.Ceiling((until - now).TotalSeconds)) : null);
        }
    }
}

/// <summary>Wakes the worker when a benchmark is queued, lets a request cancel the one in progress and see where it is.</summary>
public sealed class WikiBenchmarkQueue : BackgroundWorkQueue
{
    private readonly ConcurrentDictionary<int, WikiBenchmarkLive> live = new();

    public void Follow(int runId, WikiBenchmarkLive question) => live[runId] = question;
    public void Unfollow(int runId) => live.TryRemove(runId, out _);

    /// <summary>The question in progress; null between two questions.</summary>
    public WikiBenchmarkLive? Live(int runId) => live.GetValueOrDefault(runId);
}
