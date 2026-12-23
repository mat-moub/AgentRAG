using AgentRag.Api.Data;

namespace AgentRag.Api.Services;

/// <summary>Saves how far a run is, together with what its stages changed.</summary>
internal sealed class WikiRunTracker(AppDbContext db, LibraryAccess access)
{
    /// <summary>
    /// Saves at the start of a stage or of a batch. Model calls happen outside any transaction, so write access is checked
    /// again here: a writer whose access was revoked cannot keep publishing pages from a long run.
    /// </summary>
    public async Task EnterAsync(WikiBuild run, string stage, int completed, int total, CancellationToken ct)
    {
        (await access.LoadAsync(run.Row.RequestedById, ct)).Require(run.Wiki.FolderId, write: true);
        await ProgressAsync(run, stage, completed, total, ct);
    }

    /// <summary>Saves progress inside a batch; the access check is left to <see cref="EnterAsync"/>.</summary>
    public async Task ProgressAsync(WikiBuild run, string stage, int completed, int total, CancellationToken ct)
    {
        Record(run.Row, run.Stats, stage, completed, total);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>
    /// Forgets every entity loaded so far except the run and its wiki. A stage saves what it did, and what it read (extractions,
    /// page contents) would otherwise stay in memory until the end of the run. Call it only once everything is saved.
    /// </summary>
    public void Forget(WikiBuild run)
    {
        db.ChangeTracker.Clear();
        db.Attach(run.Wiki);
        db.Attach(run.Row);
    }

    /// <summary>
    /// Moves the run to a stage and count. Entering a stage notes when and from which count it started, so readers can
    /// estimate the time left from the pace of this stage only, and adds the time spent in the previous one to the stats.
    /// </summary>
    internal static void Record(WikiRun row, WikiRunStats stats, string stage, int completed, int total, DateTime? now = null)
    {
        var at = now ?? DateTime.UtcNow;
        if (row.Stage != stage || row.StageStartedUtc is null)
        {
            if (row.StageStartedUtc is { } started && row.Stage is not (WikiStages.Queued or WikiStages.Completed))
                stats.StageSeconds[row.Stage] = Math.Round(stats.StageSeconds.GetValueOrDefault(row.Stage) + (at - started).TotalSeconds, 1);
            (row.StageStartedUtc, row.StageStartCompleted) = (at, completed);
        }
        (row.Stage, row.Completed, row.Total) = (stage, completed, total);
    }
}
