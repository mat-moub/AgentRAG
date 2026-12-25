using System.Text;
using AgentRag.Api.Data;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <param name="Ms">Time from the call of the tool to its result.</param>
public sealed record BenchmarkStep(ChatStep Step, int Ms);
internal sealed record BenchmarkAnswer(string Text, IReadOnlyList<BenchmarkStep> Steps, TimeSpan Duration, AiUsageTally Usage, SourceLedger Sources)
{
    public bool Cites(int documentId) => Citations.Parse(Text).SelectMany(c => c.References).Any(r => Sources.Resolve(r.Title) == documentId);
}

/// <summary>Asks one question the way the chat does, with or without the graph, and measures the answer.</summary>
public sealed class WikiBenchmarkAgent(RagAgentFactory factory, TimeProvider? timeProvider = null)
{
    /// <param name="withGraph">False hides the wiki tools and their instructions: the agent only has the documents.</param>
    internal async Task<BenchmarkAnswer> AskAsync(WikiBenchmarkRun run, int folderId, string question, bool withGraph, WikiBenchmarkLive live, CancellationToken ct)
    {
        var time = timeProvider ?? TimeProvider.System;
        var tally = new AiUsageTally();
        using var usage = AiUsageScope.Begin(new(run.RequestedById, AiFeatures.Benchmark, Enforce: true, BenchmarkRunId: run.Id, Tally: tally, Waiting: live.Wait));
        var ledger = new SourceLedger();
        var agent = factory.CreateForBenchmark(run.RequestedById, folderId, withGraph ? run.WikiId : null, ledger, ct);
        var answer = new StringBuilder();
        var steps = new List<BenchmarkStep>();
        var calls = new Dictionary<string, (ChatStep Step, long Started)>(StringComparer.Ordinal);
        var asked = time.GetTimestamp();
        await foreach (var update in agent.RunStreamingAsync([new ChatMessage(ChatRole.User, question)], cancellationToken: ct))
        {
            foreach (var content in update.Contents)
            {
                if (content is FunctionCallContent call)
                {
                    if (calls.TryAdd(call.CallId, (ChatSteps.FromCall(call), time.GetTimestamp()))) live.Searched();
                }
                else if (content is FunctionResultContent result && calls.Remove(result.CallId, out var started))
                {
                    steps.Add(new(ChatSteps.FromResult(started.Step, result), (int)time.GetElapsedTime(started.Started).TotalMilliseconds));
                }
            }
            if (update.Role is null || update.Role == ChatRole.Assistant) answer.Append(update.Text);
        }
        var duration = time.GetElapsedTime(asked) - tally.Waited;
        return answer.Length == 0
            ? throw new InvalidOperationException("The agent returned no answer text.")
            : new(answer.ToString(), steps, duration, tally, ledger);
    }
}
