namespace AgentRag.Api.Services;

public static class AiPricing
{
    /// <summary>
    /// The price of a model: an exact name, else the longest configured name the model starts with, because providers
    /// answer with a dated version ("gpt-4o-mini-2024-07-18") of the deployment that was asked for.
    /// </summary>
    public static ModelPrice? Find(IReadOnlyDictionary<string, ModelPrice> pricing, string model)
    {
        if (pricing.TryGetValue(model, out var exact)) return exact;
        return pricing.Where(p => model.StartsWith(p.Key, StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(p => p.Key.Length).Select(p => p.Value).FirstOrDefault();
    }

    /// <summary>Cost in US dollars; cached input tokens are part of the input tokens and billed at the cached price.</summary>
    public static decimal Cost(ModelPrice price, long inputTokens, long cachedInputTokens, long outputTokens)
    {
        var cached = Math.Clamp(cachedInputTokens, 0, Math.Max(inputTokens, 0));
        var fresh = Math.Max(inputTokens, 0) - cached;
        return ((fresh * price.InputPerMillion)
                + (cached * (price.CachedInputPerMillion ?? price.InputPerMillion))
                + (Math.Max(outputTokens, 0) * price.OutputPerMillion)) / 1_000_000m;
    }
}
