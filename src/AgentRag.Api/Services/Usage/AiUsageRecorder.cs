using AgentRag.Api.Data;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>
/// Writes the cost of each model call to the journal and checks the budget before the calls that count against it. It
/// serves the shared model clients, so it opens its own database scope for every operation.
/// </summary>
public class AiUsageRecorder(IServiceScopeFactory scopes, IOptions<UsageOptions> options, ILogger<AiUsageRecorder> logger, TimeProvider? timeProvider = null)
{
    /// <summary>Throws the budget error when the current scope enforces a budget that is spent.</summary>
    public virtual async Task EnsureBudgetAsync(CancellationToken ct)
    {
        if (AiUsageScope.Current is not { Enforce: true, UserId: { } userId }) return;
        await using var scope = scopes.CreateAsyncScope();
        await scope.ServiceProvider.GetRequiredService<QuotaService>().EnsureAiBudgetAsync(userId, ct);
    }

    /// <summary>Records one call for the current scope. A failure to record is logged and never fails the call it measures.</summary>
    public virtual async Task RecordAsync(string model, long inputTokens, long cachedInputTokens, long outputTokens)
    {
        if (inputTokens <= 0 && outputTokens <= 0) return;
        await SaveAsync(model, price => AiPricing.Cost(price, inputTokens, cachedInputTokens, outputTokens), inputTokens, cachedInputTokens, outputTokens);
    }

    /// <summary>Records an OCR call, billed by the page: the entry has a cost and no token.</summary>
    public virtual Task RecordPagesAsync(string model, int pages) => SaveAsync(model, price => price.PerThousandPages * pages / 1000m, 0, 0, 0);

    private async Task SaveAsync(string model, Func<ModelPrice, decimal> cost, long inputTokens, long cachedInputTokens, long outputTokens)
    {
        var current = AiUsageScope.Current;
        var price = AiPricing.Find(options.Value.Pricing, model);
        if (price is null) logger.LogWarning("No price is configured for the model {Model}: its calls are logged at no cost", model);
        var entry = new AiUsageEntry
        {
            UserId = current?.UserId,
            Feature = current?.Feature ?? AiFeatures.Search,
            Model = model.Length > 100 ? model[..100] : model,
            InputTokens = inputTokens,
            CachedInputTokens = cachedInputTokens,
            OutputTokens = outputTokens,
            CostUsd = price is null ? 0 : cost(price),
            WikiRunId = current?.WikiRunId,
            BenchmarkRunId = current?.BenchmarkRunId,
            CreatedUtc = (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime,
        };
        current?.Tally?.Add(inputTokens, outputTokens, entry.CostUsd);
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            db.AiUsage.Add(entry);
            // The call was made and paid for: its cost is saved even when the request that asked for it was cancelled.
            await db.SaveChangesAsync(CancellationToken.None);
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "The cost of a {Feature} call to {Model} could not be logged", entry.Feature, entry.Model);
        }
    }
}
