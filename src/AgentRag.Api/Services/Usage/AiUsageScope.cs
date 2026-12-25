namespace AgentRag.Api.Services;

/// <summary>
/// Who the model calls of the current flow are for. It is ambient (an async local) so that the shared model clients can
/// attribute every call, including the parallel calls of a wiki build and the tool rounds of the agent, without each
/// caller passing a user through layers that have no other reason to know it.
/// </summary>
/// <param name="Enforce">True when the calls count against the user's AI budget and must stop once it is spent.</param>
/// <param name="Tally">Adds up the calls of the scope, for a caller that needs their total at once.</param>
/// <param name="Waiting">Told until when a call waits for a saturated model, then null once it asks again.</param>
public sealed record AiUsageScope(string? UserId, string Feature, int? WikiRunId = null, bool Enforce = false, int? BenchmarkRunId = null,
    AiUsageTally? Tally = null, Action<DateTimeOffset?>? Waiting = null)
{
    private static readonly AsyncLocal<AiUsageScope?> Ambient = new();

    public static AiUsageScope? Current => Ambient.Value;

    /// <summary>Makes the scope current until the returned value is disposed.</summary>
    public static IDisposable Begin(AiUsageScope scope)
    {
        var previous = Ambient.Value;
        Ambient.Value = scope;
        return new Restore(previous);
    }

    private sealed class Restore(AiUsageScope? previous) : IDisposable
    {
        public void Dispose() => Ambient.Value = previous;
    }
}
