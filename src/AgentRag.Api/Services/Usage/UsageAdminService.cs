using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <param name="AiBudgetUsdOverride">Credit set by an admin in place of the plan's budget; null follows the plan.</param>
/// <param name="AiSpentUsd">Budgeted spending over the rolling window.</param>
public sealed record AdminUserDto(string Id, string? Email, string? DisplayName, string AccountType, bool AdminByConfiguration, string Plan,
    decimal? AiBudgetUsdOverride, decimal AiBudgetUsd, decimal AiSpentUsd, int Wikis);
public sealed record AdminUserPage(IReadOnlyList<AdminUserDto> Users, int Total, IReadOnlyList<string> Plans, IReadOnlyList<string> AccountTypes);
/// <param name="AiBudgetUsd">The new credit; null goes back to the plan's budget. Only read when <paramref name="SetAiBudget"/> is true.</param>
public sealed record UpdateAdminUserRequest(string? AccountType = null, string? Plan = null, bool SetAiBudget = false, decimal? AiBudgetUsd = null);
public sealed record AiUsageEntryDto(long Id, string? UserId, string? Email, string Feature, string Model, long InputTokens,
    long CachedInputTokens, long OutputTokens, decimal CostUsd, int? WikiRunId, DateTime CreatedUtc);
public sealed record AiUsageTotal(string Key, long InputTokens, long OutputTokens, decimal CostUsd, int Calls);
public sealed record AiUsagePage(IReadOnlyList<AiUsageEntryDto> Entries, int Total, decimal TotalCostUsd,
    IReadOnlyList<AiUsageTotal> ByFeature, IReadOnlyList<AiUsageTotal> ByModel);
internal sealed record AdminUserRow(string Id, string? Email, string? DisplayName, string AccountType, string Plan, decimal? AiBudgetUsdOverride,
    decimal Spent, int Wikis);
public sealed record AiUsageQuery(string? UserId = null, DateTime? From = null, DateTime? To = null, string? Feature = null, int Page = 1);

/// <summary>What admins see and change: accounts with their plan and credit, and the journal of AI costs.</summary>
public sealed class UsageAdminService(AppDbContext db, QuotaService quotas, IOptions<UsageOptions> options)
{
    public const int PageSize = 50;
    public const decimal MaxBudgetUsd = 100_000;

    public async Task<AdminUserPage> ListUsersAsync(string? query, int page, CancellationToken ct)
    {
        var users = Users(query);
        var total = await users.CountAsync(ct);
        var rows = await UserRows(users.OrderBy(u => u.Email).Skip((Math.Max(page, 1) - 1) * PageSize).Take(PageSize)).ToListAsync(ct);
        return new(rows.Select(u =>
        {
            var entitlements = QuotaService.Entitlements(options.Value, u.Email, u.AccountType, u.Plan, u.AiBudgetUsdOverride);
            return new AdminUserDto(u.Id, u.Email, u.DisplayName, entitlements.AccountType, options.Value.IsAdminEmail(u.Email), entitlements.Plan,
                u.AiBudgetUsdOverride, entitlements.AiBudgetUsd, u.Spent, u.Wikis);
        }).ToList(), total, PlanNames(), AccountTypes.All);
    }

    internal IQueryable<ApplicationUser> Users(string? query)
    {
        var users = db.Users.AsNoTracking();
        if (string.IsNullOrWhiteSpace(query)) return users;
        var pattern = $"%{query.Trim().ToUpperInvariant()}%";
        return users.Where(u => EF.Functions.Like(u.NormalizedEmail!, pattern) || EF.Functions.Like(u.DisplayName!.ToUpper(), pattern));
    }

    /// <summary>Each account with its budgeted spending over the window and its wiki count, in one query.</summary>
    internal IQueryable<AdminUserRow> UserRows(IQueryable<ApplicationUser> users)
    {
        var since = quotas.UtcNow.AddDays(-options.Value.BudgetWindowDays);
        return users.Select(u => new AdminUserRow(u.Id, u.Email, u.DisplayName, u.AccountType, u.Plan, u.AiBudgetUsdOverride,
            db.AiUsage.Where(a => a.UserId == u.Id && AiFeatures.Budgeted.Contains(a.Feature) && a.CreatedUtc >= since).Sum(a => a.CostUsd),
            db.Wikis.Count(w => w.CreatedById == u.Id)));
    }

    public async Task<AdminUserDto> UpdateUserAsync(string adminId, string userId, UpdateAdminUserRequest request, CancellationToken ct)
    {
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == userId, ct) ?? throw new LibraryException(404, "This user does not exist.");
        if (request.AccountType is { } type)
        {
            type = type.Trim().ToLowerInvariant();
            if (!AccountTypes.All.Contains(type)) throw new LibraryException(400, "Choose the account type standard, test or admin.");
            // An admin who demotes themselves could leave the application without anyone able to manage it.
            if (userId == adminId && type != AccountTypes.Admin) throw new LibraryException(400, "You cannot remove your own administrator role.");
            user.AccountType = type;
        }
        if (request.Plan is { } plan)
        {
            var name = options.Value.Plans.Keys.FirstOrDefault(k => string.Equals(k, plan.Trim(), StringComparison.OrdinalIgnoreCase))
                ?? throw new LibraryException(400, "This plan does not exist.");
            user.Plan = name;
        }
        if (request.SetAiBudget)
        {
            if (request.AiBudgetUsd is < 0 or > MaxBudgetUsd) throw new LibraryException(400, "The AI budget must be between 0 and 100,000 dollars.");
            user.AiBudgetUsdOverride = request.AiBudgetUsd is { } budget ? decimal.Round(budget, 2, MidpointRounding.AwayFromZero) : null;
        }
        await db.SaveChangesAsync(ct);
        var entitlements = QuotaService.Entitlements(options.Value, user.Email, user.AccountType, user.Plan, user.AiBudgetUsdOverride);
        return new(user.Id, user.Email, user.DisplayName, entitlements.AccountType, options.Value.IsAdminEmail(user.Email), entitlements.Plan,
            user.AiBudgetUsdOverride, entitlements.AiBudgetUsd, await quotas.SpentAsync(user.Id, ct), await db.Wikis.CountAsync(w => w.CreatedById == user.Id, ct));
    }

    public async Task<AiUsagePage> ListUsageAsync(AiUsageQuery query, CancellationToken ct)
    {
        var entries = Entries(query);

        var byFeature = await entries.GroupBy(u => u.Feature)
            .Select(g => new AiUsageTotal(g.Key, g.Sum(u => u.InputTokens), g.Sum(u => u.OutputTokens), g.Sum(u => u.CostUsd), g.Count())).ToListAsync(ct);
        var byModel = await entries.GroupBy(u => u.Model)
            .Select(g => new AiUsageTotal(g.Key, g.Sum(u => u.InputTokens), g.Sum(u => u.OutputTokens), g.Sum(u => u.CostUsd), g.Count())).ToListAsync(ct);
        var page = await Page(entries, query.Page).ToListAsync(ct);
        return new(page, byFeature.Sum(f => f.Calls), byFeature.Sum(f => f.CostUsd),
            byFeature.OrderByDescending(f => f.CostUsd).ToList(), byModel.OrderByDescending(m => m.CostUsd).ToList());
    }

    internal IQueryable<AiUsageEntry> Entries(AiUsageQuery query)
    {
        var entries = db.AiUsage.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(query.UserId)) entries = entries.Where(u => u.UserId == query.UserId);
        if (!string.IsNullOrWhiteSpace(query.Feature)) entries = entries.Where(u => u.Feature == query.Feature);
        if (query.From is { } from) entries = entries.Where(u => u.CreatedUtc >= DateTime.SpecifyKind(from, DateTimeKind.Utc));
        if (query.To is { } to) entries = entries.Where(u => u.CreatedUtc < DateTime.SpecifyKind(to, DateTimeKind.Utc));
        return entries;
    }

    internal IQueryable<AiUsageEntryDto> Page(IQueryable<AiUsageEntry> entries, int page) =>
        entries.OrderByDescending(u => u.Id).Skip((Math.Max(page, 1) - 1) * PageSize).Take(PageSize)
            .Select(u => new AiUsageEntryDto(u.Id, u.UserId, db.Users.Where(x => x.Id == u.UserId).Select(x => x.Email).FirstOrDefault(),
                u.Feature, u.Model, u.InputTokens, u.CachedInputTokens, u.OutputTokens, u.CostUsd, u.WikiRunId, u.CreatedUtc));

    private List<string> PlanNames() => options.Value.Plans.Keys.Order(StringComparer.OrdinalIgnoreCase).ToList();
}
