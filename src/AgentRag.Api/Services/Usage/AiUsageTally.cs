namespace AgentRag.Api.Services;

/// <summary>Tokens and cost of the model calls made in one <see cref="AiUsageScope"/>.</summary>
public sealed class AiUsageTally
{
    private readonly Lock gate = new();

    public long InputTokens { get; private set; }
    public long OutputTokens { get; private set; }
    public decimal CostUsd { get; private set; }
    /// <summary>Time lost to a saturated model, which says nothing about the work measured.</summary>
    public TimeSpan Waited { get; private set; }

    public void AddWait(TimeSpan time)
    {
        lock (gate) Waited += time;
    }

    public void Add(long inputTokens, long outputTokens, decimal costUsd)
    {
        lock (gate)
        {
            InputTokens += inputTokens;
            OutputTokens += outputTokens;
            CostUsd += costUsd;
        }
    }
}
