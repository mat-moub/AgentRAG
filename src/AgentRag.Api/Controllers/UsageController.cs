using System.Security.Claims;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

/// <summary>The caller's own quotas and spending.</summary>
[ApiController, Authorize, Route("api/usage")]
public class UsageController(QuotaService quotas) : ControllerBase
{
    [HttpGet]
    public Task<UsageDto> Get(CancellationToken ct) => quotas.SummaryAsync(User.FindFirstValue(ClaimTypes.NameIdentifier)!, ct);
}

/// <summary>Accounts, plans, credits and the journal of AI costs; every action is for admins only.</summary>
[ApiController, Authorize, Route("api/admin")]
public class AdminController(QuotaService quotas, UsageAdminService admin) : ControllerBase
{
    private string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;

    [HttpGet("users")]
    public async Task<AdminUserPage> Users(CancellationToken ct, string? query = null, int page = 1)
    {
        await quotas.RequireAdminAsync(UserId, ct);
        return await admin.ListUsersAsync(query, page, ct);
    }

    [HttpPatch("users/{id}")]
    public async Task<AdminUserDto> UpdateUser(string id, UpdateAdminUserRequest request, CancellationToken ct)
    {
        await quotas.RequireAdminAsync(UserId, ct);
        return await admin.UpdateUserAsync(UserId, id, request, ct);
    }

    [HttpGet("usage")]
    public async Task<AiUsagePage> Usage(CancellationToken ct, string? userId = null, DateTime? from = null, DateTime? to = null,
        string? feature = null, int page = 1)
    {
        await quotas.RequireAdminAsync(UserId, ct);
        return await admin.ListUsageAsync(new(userId, from, to, feature, page), ct);
    }
}
