using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="StageStartedUtc">When the current stage started; with <paramref name="StageStartCompleted"/>, gives its pace.</param>
/// <param name="StageStartCompleted">Items already done when the current stage started.</param>
/// <param name="Now">Server time of this answer, so a client can measure elapsed time without trusting its own clock.</param>
public record WikiRunDto(int Id, string Mode, string Status, string Stage, int Completed, int Total, DateTime CreatedUtc,
    DateTime? StartedUtc, DateTime? FinishedUtc, string? Error, JsonElement? Stats, DateTime? StageStartedUtc = null,
    int StageStartCompleted = 0, DateTime? Now = null)
{
    public static WikiRunDto From(WikiRun run) => new(run.Id, run.Mode, run.Status, run.Stage, run.Completed, run.Total, run.CreatedUtc,
        run.StartedUtc, run.FinishedUtc, run.Error, run.Stats is null ? null : JsonSerializer.Deserialize<JsonElement>(run.Stats),
        run.StageStartedUtc, run.StageStartCompleted, DateTime.UtcNow);
}

/// <summary>Queues, follows and cancels the builds of a wiki; <see cref="WikiRunWorker"/> executes them.</summary>
public class WikiRunService(AppDbContext db, WikiAccess wikiAccess, WikiRunQueue queue, QuotaService? quotas = null)
{
    public async Task<WikiRunDto> StartAsync(string userId, int wikiId, string? mode, CancellationToken ct)
    {
        mode = string.IsNullOrWhiteSpace(mode) ? WikiRunModes.Incremental : mode.Trim().ToLowerInvariant();
        if (!WikiRunModes.All.Contains(mode)) throw new LibraryException(400, "Choose the mode incremental, full or lint.");
        await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        if (await db.WikiRuns.AnyAsync(r => r.WikiId == wikiId && (r.Status == WikiRunStatus.Queued || r.Status == WikiRunStatus.Running), ct))
            throw new LibraryException(409, "This wiki is already being refreshed.");
        if (quotas is not null) await quotas.EnsureCanRunWikiAsync(userId, wikiId, mode, ct);
        var run = new WikiRun { WikiId = wikiId, Mode = mode, RequestedById = userId, CreatedUtc = quotas?.UtcNow ?? DateTime.UtcNow };
        db.WikiRuns.Add(run);
        // The partial unique index settles a race between two requests.
        try { await db.SaveChangesAsync(ct); }
        catch (DbUpdateException) { throw new LibraryException(409, "This wiki is already being refreshed."); }
        queue.Signal();
        return WikiRunDto.From(run);
    }

    public async Task<IReadOnlyList<WikiRunDto>> ListAsync(string userId, int wikiId, CancellationToken ct, int limit = 20)
    {
        await wikiAccess.RequireAsync(userId, wikiId, ct);
        return (await db.WikiRuns.AsNoTracking().Where(r => r.WikiId == wikiId).OrderByDescending(r => r.Id).Take(limit).ToListAsync(ct))
            .Select(WikiRunDto.From).ToList();
    }

    /// <param name="checkAccess">False for a repeated read of a run whose access was just checked: only the run row is read.</param>
    public async Task<WikiRunDto> GetAsync(string userId, int wikiId, int runId, CancellationToken ct, bool checkAccess = true)
    {
        if (checkAccess) await wikiAccess.RequireAsync(userId, wikiId, ct);
        var run = await db.WikiRuns.AsNoTracking().SingleOrDefaultAsync(r => r.Id == runId && r.WikiId == wikiId, ct)
            ?? throw new LibraryException(404, "This run is unavailable.");
        return WikiRunDto.From(run);
    }

    public async Task<WikiRunDto> CancelAsync(string userId, int wikiId, int runId, CancellationToken ct)
    {
        await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        var run = await db.WikiRuns.SingleOrDefaultAsync(r => r.Id == runId && r.WikiId == wikiId, ct)
            ?? throw new LibraryException(404, "This run is unavailable.");
        // A running build stops at its next model call and records the cancellation itself.
        if (run.Status == WikiRunStatus.Running && queue.Cancel(runId)) return WikiRunDto.From(run);
        if (WikiRunStatus.IsActive(run.Status))
        {
            (run.Status, run.Stage, run.FinishedUtc) = (WikiRunStatus.Cancelled, "cancelled", DateTime.UtcNow);
            await db.SaveChangesAsync(ct);
        }
        return WikiRunDto.From(run);
    }
}
