using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Data;

internal static class AppDbContextExtensions
{
    /// <summary>
    /// Runs a query with a PostgreSQL setting. SET LOCAL lasts for one transaction only, so pooled connections are never
    /// left reconfigured.
    /// </summary>
    public static async Task<T> WithLocalSettingAsync<T>(this AppDbContext db, string setting, Func<Task<T>> query, CancellationToken ct)
    {
        if (!db.Database.IsRelational()) return await query();
        await using var transaction = await db.Database.BeginTransactionAsync(ct);
        await db.Database.ExecuteSqlRawAsync(setting, ct);
        var result = await query();
        await transaction.CommitAsync(ct);
        return result;
    }

    /// <summary>
    /// Saves with a longer command timeout, then restores the previous one: large vector inserts may take longer than
    /// ordinary retrieval queries.
    /// </summary>
    public static async Task SaveWithTimeoutAsync(this AppDbContext db, int seconds, CancellationToken ct)
    {
        var relational = db.Database.IsRelational();
        var previous = relational ? db.Database.GetCommandTimeout() : null;
        try
        {
            if (relational) db.Database.SetCommandTimeout(seconds);
            await db.SaveChangesAsync(ct);
        }
        finally { if (relational) db.Database.SetCommandTimeout(previous); }
    }
}
