using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <param name="AccountType">The effective type: admin when the address is in Usage:AdminEmails, else the stored one.</param>
/// <param name="AiBudgetUsd">The admin's override when set, else the plan's budget.</param>
/// <param name="Unlimited">Test and admin accounts: no quota applies, costs are still logged.</param>
public sealed record UsageEntitlements(string AccountType, string Plan, decimal AiBudgetUsd, bool AiBudgetOverridden, int MaxWikis,
    int WikiRefreshesPerWeek, bool Unlimited)
{
    public bool IsAdmin => AccountType == AccountTypes.Admin;
}

/// <param name="RemainingUsd">What a benchmark may still spend; negative once a limit was passed.</param>
/// <param name="Limit">The limit that leaves the least, one of <see cref="WikiBenchmarkStops"/>.</param>
public sealed record BenchmarkAllowance(decimal RemainingUsd, string Limit);
public sealed record UsageFeatureCost(string Feature, decimal CostUsd);
public sealed record AiBudgetDto(decimal BudgetUsd, decimal SpentUsd, decimal RemainingUsd, int WindowDays, IReadOnlyList<UsageFeatureCost> ByFeature);
public sealed record WikiQuotaDto(int Used, int Max);
public sealed record UsageDto(string AccountType, string Plan, bool Unlimited, AiBudgetDto Ai, WikiQuotaDto Wikis, int WikiRefreshesPerWeek);

/// <summary>
/// The usage rules: the AI budget over a rolling window, the number of wikis and the weekly refreshes of a wiki. Test and
/// admin accounts are exempt. Every rule reads the database, so a change of plan or credit applies at once.
/// </summary>
public sealed class QuotaService(AppDbContext db, IOptions<UsageOptions> options, TimeProvider? timeProvider = null)
{
    public static readonly TimeSpan RefreshWindow = TimeSpan.FromDays(7);

    public DateTime UtcNow => (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;

    private UsageOptions Options => options.Value;
    private DateTime BudgetWindowStart => UtcNow.AddDays(-Options.BudgetWindowDays);

    public async Task<UsageEntitlements> GetEntitlementsAsync(string userId, CancellationToken ct)
    {
        var user = await db.Users.AsNoTracking().Where(u => u.Id == userId)
            .Select(u => new { u.Email, u.AccountType, u.Plan, u.AiBudgetUsdOverride }).SingleOrDefaultAsync(ct)
            ?? throw new LibraryException(404, "This user does not exist.");
        return Entitlements(Options, user.Email, user.AccountType, user.Plan, user.AiBudgetUsdOverride);
    }

    internal static UsageEntitlements Entitlements(UsageOptions options, string? email, string? accountType, string? planName, decimal? budgetOverride)
    {
        var type = AccountTypes.Standard;
        if (options.IsAdminEmail(email)) type = AccountTypes.Admin;
        else if (AccountTypes.All.Contains(accountType)) type = accountType!;
        var plan = options.Plan(planName);
        var name = planName is not null && options.Plans.ContainsKey(planName) ? planName : UsagePlans.Free;
        return new(type, name, budgetOverride ?? plan.AiBudgetUsd, budgetOverride is not null, plan.MaxWikis, plan.WikiRefreshesPerWeek,
            type is AccountTypes.Test or AccountTypes.Admin);
    }

    /// <summary>What the user spent on budgeted features (questions, wiki builds) during the rolling window.</summary>
    public async Task<decimal> SpentAsync(string userId, CancellationToken ct) =>
        await BudgetedSpending(userId).SumAsync(u => u.CostUsd, ct);

    internal IQueryable<AiUsageEntry> BudgetedSpending(string userId)
    {
        var since = BudgetWindowStart;
        return db.AiUsage.AsNoTracking().Where(u => u.UserId == userId && AiFeatures.Budgeted.Contains(u.Feature) && u.CreatedUtc >= since);
    }

    /// <summary>
    /// Refuses a model call once the budget is spent. The check is not atomic with the calls already running, so a
    /// user can overspend by the calls in flight (at most Wiki:MaxParallelism for a build): a bounded overshoot is
    /// cheaper than serializing every model call of the application on a lock.
    /// </summary>
    public async Task EnsureAiBudgetAsync(string userId, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        if (entitlements.Unlimited) return;
        if (await SpentAsync(userId, ct) >= entitlements.AiBudgetUsd)
        {
            throw new LibraryException(402, "Your AI budget is used up for now. It frees up as older spending leaves the rolling window; an administrator can also add credit.",
                LibraryException.AiBudgetExhausted);
        }
    }

    public async Task EnsureCanCreateWikiAsync(string userId, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        if (entitlements.Unlimited) return;
        if (await db.Wikis.CountAsync(w => w.CreatedById == userId, ct) >= entitlements.MaxWikis)
        {
            throw new LibraryException(403, "You have reached the maximum number of wikis for your plan. Delete a wiki to create another one.",
                LibraryException.WikiLimitReached);
        }
    }

    /// <summary>Refuses a run the plan does not allow yet; lint runs call no model and are always allowed.</summary>
    public async Task EnsureCanRunWikiAsync(string userId, int wikiId, string mode, CancellationToken ct)
    {
        if (mode == WikiRunModes.Lint) return;
        var entitlements = await GetEntitlementsAsync(userId, ct);
        if (entitlements.Unlimited) return;
        if (await NextRefreshAsync(wikiId, entitlements.WikiRefreshesPerWeek, ct) is { } next)
        {
            throw new LibraryException(429, "This wiki was already refreshed this week. Try again once the next refresh date has come.",
                LibraryException.WikiRefreshLimit) { RetryAfterUtc = next };
        }
        await EnsureAiBudgetAsync(userId, ct);
    }

    /// <summary>
    /// What a benchmark may still spend: the tightest of its own limit, of the limit of the user's benchmarks over the
    /// window and of their AI budget. The first two hold for test and admin accounts too.
    /// </summary>
    /// <param name="runSpentUsd">What this benchmark has already spent.</param>
    public async Task<BenchmarkAllowance> BenchmarkAllowanceAsync(string userId, decimal runSpentUsd, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        var limits = Options.Benchmarks;
        var benchmarks = await BudgetedSpending(userId).Where(u => u.Feature == AiFeatures.Benchmark).SumAsync(u => u.CostUsd, ct);
        List<BenchmarkAllowance> allowances =
        [
            new(limits.MaxRunUsd - runSpentUsd, WikiBenchmarkStops.RunLimit),
            new(limits.MaxWindowUsd - benchmarks, WikiBenchmarkStops.WindowLimit)
        ];
        if (!entitlements.Unlimited) allowances.Add(new(entitlements.AiBudgetUsd - await SpentAsync(userId, ct), WikiBenchmarkStops.Budget));
        return allowances.MinBy(a => a.RemainingUsd)!;
    }

    /// <summary>Refuses a benchmark that could not even measure one question.</summary>
    public async Task EnsureCanRunBenchmarkAsync(string userId, decimal questionUsd, CancellationToken ct)
    {
        var allowance = await BenchmarkAllowanceAsync(userId, 0, ct);
        if (allowance.RemainingUsd >= questionUsd) return;
        throw allowance.Limit == WikiBenchmarkStops.Budget
            ? new LibraryException(402, "Your AI budget is used up for now. It frees up as older spending leaves the rolling window; an administrator can also add credit.",
                LibraryException.AiBudgetExhausted)
            : new LibraryException(429, "Your benchmarks have spent what they may for now. It frees up as older spending leaves the rolling window.",
                LibraryException.BenchmarkLimitReached);
    }

    /// <summary>When the user can next refresh the wiki, or null when a refresh is possible now.</summary>
    public async Task<DateTime?> NextRefreshAsync(string userId, int wikiId, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        return entitlements.Unlimited ? null : await NextRefreshAsync(wikiId, entitlements.WikiRefreshesPerWeek, ct);
    }

    /// <summary>
    /// A refresh is a run that calls the model after the wiki's first completed build. The first build is free, and so
    /// are its retries after a failure; failed and cancelled refreshes do not count, their cost is in the budget anyway.
    /// The limit belongs to the wiki, whoever asks: several writers of a folder share it.
    /// </summary>
    private async Task<DateTime?> NextRefreshAsync(int wikiId, int perWeek, CancellationToken ct)
    {
        var built = await db.WikiRuns.AsNoTracking()
            .Where(r => r.WikiId == wikiId && r.Mode != WikiRunModes.Lint && r.Status == WikiRunStatus.Completed)
            .OrderBy(r => r.Id).Select(r => (int?)r.Id).FirstOrDefaultAsync(ct);
        if (built is not { } firstBuild) return null;
        var since = UtcNow - RefreshWindow;
        var refreshes = await db.WikiRuns.AsNoTracking()
            .Where(r => r.WikiId == wikiId && r.Id > firstBuild && r.Mode != WikiRunModes.Lint && r.CreatedUtc > since
                        && (r.Status == WikiRunStatus.Queued || r.Status == WikiRunStatus.Running || r.Status == WikiRunStatus.Completed))
            .OrderBy(r => r.CreatedUtc).Select(r => r.CreatedUtc).ToListAsync(ct);
        if (refreshes.Count < perWeek) return null;
        // The window frees a place when the oldest refresh that keeps the count at the limit leaves it.
        return perWeek == 0 ? UtcNow + RefreshWindow : refreshes[refreshes.Count - perWeek] + RefreshWindow;
    }

    public async Task<UsageEntitlements> RequireAdminAsync(string userId, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        return entitlements.IsAdmin ? entitlements : throw new LibraryException(403, "This page is for administrators.");
    }

    public async Task<UsageDto> SummaryAsync(string userId, CancellationToken ct)
    {
        var entitlements = await GetEntitlementsAsync(userId, ct);
        var since = BudgetWindowStart;
        var byFeature = (await db.AiUsage.AsNoTracking().Where(u => u.UserId == userId && u.CreatedUtc >= since)
                .GroupBy(u => u.Feature).Select(g => new { Feature = g.Key, Cost = g.Sum(u => u.CostUsd) }).ToListAsync(ct))
            .OrderBy(f => Array.IndexOf(AiFeatures.All, f.Feature)).Select(f => new UsageFeatureCost(f.Feature, f.Cost)).ToList();
        var spent = byFeature.Where(f => AiFeatures.Budgeted.Contains(f.Feature)).Sum(f => f.CostUsd);
        var wikis = await db.Wikis.CountAsync(w => w.CreatedById == userId, ct);
        return new(entitlements.AccountType, entitlements.Plan, entitlements.Unlimited,
            new(entitlements.AiBudgetUsd, spent, Math.Max(0, entitlements.AiBudgetUsd - spent), Options.BudgetWindowDays, byFeature),
            new(wikis, entitlements.MaxWikis), entitlements.WikiRefreshesPerWeek);
    }
}
