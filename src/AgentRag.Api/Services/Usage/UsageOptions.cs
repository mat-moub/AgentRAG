using AgentRag.Api.Data;

namespace AgentRag.Api.Services;

/// <summary>Quotas, plans and model prices, bound from the "Usage" section.</summary>
public sealed class UsageOptions
{
    /// <summary>Days over which the AI budget is counted, as a rolling window.</summary>
    public int BudgetWindowDays { get; set; } = 30;

    /// <summary>Addresses treated as admins whatever their stored account type: how the first admin is made.</summary>
    public string[] AdminEmails { get; set; } = [];

    /// <summary>Plans by name; "free" is the plan of every new account. Future packages are new entries.</summary>
    public Dictionary<string, UsagePlan> Plans { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Prices by model name, in US dollars per million tokens or per thousand pages.</summary>
    public Dictionary<string, ModelPrice> Pricing { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Limits of wiki benchmarks, inside the AI budget.</summary>
    public BenchmarkLimits Benchmarks { get; set; } = new();

    /// <summary>The named plan, else the free one; the defaults of <see cref="UsagePlan"/> when nothing is configured.</summary>
    public UsagePlan Plan(string? name)
    {
        if (name is not null && Plans.TryGetValue(name, out var plan)) return plan;
        return Plans.TryGetValue(UsagePlans.Free, out var free) ? free : new UsagePlan();
    }

    public bool IsAdminEmail(string? email) =>
        email is { Length: > 0 } && AdminEmails.Contains(email.Trim(), StringComparer.OrdinalIgnoreCase);

    /// <summary>Why the options cannot run the application, or null when they can.</summary>
    /// <param name="models">The model names the application is configured to call: each one needs a price.</param>
    public string? Validate(IEnumerable<string?> models)
    {
        if (BudgetWindowDays is < 1 or > 366) return "Usage:BudgetWindowDays must be between 1 and 366.";
        if (!Plans.ContainsKey(UsagePlans.Free)) return "Usage:Plans must define the \"free\" plan.";
        if (Plans.FirstOrDefault(p => p.Value.AiBudgetUsd < 0 || p.Value.MaxWikis < 0 || p.Value.WikiRefreshesPerWeek < 0) is { Key: { } plan })
            return $"Usage:Plans:{plan} must not hold negative limits.";
        if (Pricing.FirstOrDefault(p => p.Value.InputPerMillion < 0 || p.Value.CachedInputPerMillion < 0 || p.Value.OutputPerMillion < 0 || p.Value.PerThousandPages < 0) is { Key: { } priced })
            return $"Usage:Pricing:{priced} must not hold negative prices.";
        if (Benchmarks.MaxRunUsd < 0 || Benchmarks.MaxWindowUsd < 0 || Benchmarks.AutomaticReserveUsd < 0 || Benchmarks.EstimatedQuestionUsd <= 0)
            return "Usage:Benchmarks must not hold negative limits, and needs a positive EstimatedQuestionUsd.";
        var unpriced = models.Where(m => !string.IsNullOrWhiteSpace(m)).Distinct(StringComparer.OrdinalIgnoreCase)
            .Where(m => AiPricing.Find(Pricing, m!) is null).ToList();
        return unpriced.Count == 0 ? null : $"Usage:Pricing has no price for the model {string.Join(", ", unpriced)}.";
    }
}

public sealed class UsagePlan
{
    /// <summary>AI spending allowed over the rolling window, for questions, wiki builds and OCR.</summary>
    public decimal AiBudgetUsd { get; set; } = 5;
    public int MaxWikis { get; set; } = 5;
    /// <summary>Refreshes of one wiki allowed in seven days; its first build is not one.</summary>
    public int WikiRefreshesPerWeek { get; set; } = 1;
}

/// <summary>What wiki benchmarks may spend. The limits hold for every account, those without a budget included.</summary>
public sealed class BenchmarkLimits
{
    /// <summary>AI spending of one benchmark. It is checked before each question.</summary>
    public decimal MaxRunUsd { get; set; } = 0.25m;
    /// <summary>AI spending of all the benchmarks of a user over the budget window.</summary>
    public decimal MaxWindowUsd { get; set; } = 1;
    /// <summary>Cost of a question asked with and without the wiki, until a benchmark has measured it.</summary>
    public decimal EstimatedQuestionUsd { get; set; } = 0.011m;
    /// <summary>AI budget a user must have left for a benchmark to start by itself after a build.</summary>
    public decimal AutomaticReserveUsd { get; set; } = 1;
}

public sealed class ModelPrice
{
    public decimal InputPerMillion { get; set; }
    /// <summary>Price of input tokens read from the prompt cache; the input price when not set.</summary>
    public decimal? CachedInputPerMillion { get; set; }
    public decimal OutputPerMillion { get; set; }
    /// <summary>Price of a thousand pages, for an OCR model.</summary>
    public decimal PerThousandPages { get; set; }
}
