using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="Folder">Path of the folder the wiki covers, as the user sees it.</param>
/// <param name="RefreshedUtc">End of the last completed run; null when the wiki was never built.</param>
/// <param name="NextRefreshUtc">When the caller's plan allows the next refresh; null when a refresh is possible now.</param>
public record WikiDto(int Id, int FolderId, string Folder, string Language, string? Guidelines, int Pages, bool CanRefresh,
    bool CanDelete, WikiRunDto? LastRun, DateTime? RefreshedUtc, DateTime? NextRefreshUtc = null);
/// <summary>What an agent needs to choose a wiki and judge how far to trust it, without the run details.</summary>
/// <param name="RefreshedUtc">End of the last completed run, lint runs included.</param>
/// <param name="ContentUpdatedUtc">Last time a page was written.</param>
/// <param name="StalePages">Pages whose sources changed since they were written.</param>
/// <param name="PendingSources">Documents and repository files added, changed or removed since the wiki last processed its sources.</param>
public record WikiOverviewDto(int Id, int FolderId, string Folder, string Language, int Pages, int StalePages, int PendingSources,
    DateTime? RefreshedUtc, DateTime? ContentUpdatedUtc, string? LastRunStatus);
/// <param name="PendingSources">Documents added, changed or removed since the wiki last processed its sources.</param>
/// <param name="ExcludedSources">Documents in subfolders shared with a different audience, which the wiki leaves out.</param>
public record WikiStatus(int Pages, int StalePages, int Sources, int PendingSources, int ExcludedSources);

/// <summary>The wikis themselves: list, settings, freshness.</summary>
public class WikiService(AppDbContext db, LibraryAccess access, WikiAccess wikiAccess, WikiRunQueue queue, QuotaService? quotas = null)
{
    public async Task<IReadOnlyList<WikiDto>> ListAsync(string userId, CancellationToken ct)
    {
        var (wikis, snapshot) = await wikiAccess.ReadableAsync(userId, ct);
        var result = new List<WikiDto>();
        foreach (var wiki in wikis) result.Add(await DescribeAsync(wiki, snapshot, ct));
        return result;
    }

    public async Task<WikiDto> GetAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        return await DescribeAsync(wiki, snapshot, ct);
    }

    public async Task<WikiDto> CreateAsync(string userId, int folderId, string? language, string? guidelines, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        snapshot.Require(folderId, write: true);
        if (await db.Wikis.AnyAsync(w => w.FolderId == folderId, ct)) throw new LibraryException(409, "This folder already has a wiki.");
        if (quotas is not null) await quotas.EnsureCanCreateWikiAsync(userId, ct);
        var wiki = new Wiki { FolderId = folderId, Language = Language(language), Guidelines = Guidelines(guidelines), CreatedById = userId };
        db.Wikis.Add(wiki);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return await DescribeAsync(wiki, snapshot, ct);
    }

    public async Task<WikiDto> UpdateAsync(string userId, int wikiId, string? language, string? guidelines, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        var (nextLanguage, nextGuidelines) = (Language(language), Guidelines(guidelines));
        if ((wiki.Language, wiki.Guidelines) != (nextLanguage, nextGuidelines))
        {
            (wiki.Language, wiki.Guidelines) = (nextLanguage, nextGuidelines);
            // Pages are made of the extracted text: the next refresh reads the sources again under the new settings.
            foreach (var id in await db.WikiSources.Where(s => s.WikiId == wikiId && s.Extraction != null).Select(s => s.Id).ToListAsync(ct))
                db.ForgetExtraction(new WikiSource { Id = id });
        }
        await db.SaveChangesAsync(ct);
        return await DescribeAsync(wiki, snapshot, ct);
    }

    public async Task DeleteAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (wiki, _) = await wikiAccess.RequireAsync(userId, wikiId, ct, owner: true);
        foreach (var run in await db.WikiRuns.Where(r => r.WikiId == wikiId && r.Status == WikiRunStatus.Running).Select(r => r.Id).ToListAsync(ct))
            queue.Cancel(run);
        db.Wikis.Remove(wiki);
        await db.SaveChangesAsync(ct);
    }

    /// <summary>The wikis the user can read, with their freshness, for agents choosing where to look.</summary>
    public async Task<IReadOnlyList<WikiOverviewDto>> OverviewAsync(string userId, CancellationToken ct)
    {
        var (wikis, snapshot) = await wikiAccess.ReadableAsync(userId, ct);
        var result = new List<WikiOverviewDto>();
        foreach (var wiki in wikis)
        {
            var status = await StatusAsync(wiki, snapshot, ct);
            var runs = db.WikiRuns.AsNoTracking().Where(r => r.WikiId == wiki.Id);
            var refreshed = await runs.Where(r => r.Status == WikiRunStatus.Completed).OrderByDescending(r => r.Id).Select(r => r.FinishedUtc).FirstOrDefaultAsync(ct);
            var lastRun = await runs.OrderByDescending(r => r.Id).Select(r => r.Status).FirstOrDefaultAsync(ct);
            var written = await wikiAccess.VisiblePages(snapshot, wiki.Id).MaxAsync(p => (DateTime?)p.UpdatedUtc, ct);
            result.Add(new(wiki.Id, wiki.FolderId, snapshot.Path(wiki.FolderId), wiki.Language, status.Pages, status.StalePages,
                status.PendingSources, refreshed, written, lastRun));
        }
        return result;
    }

    public async Task<WikiStatus> StatusAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        return await StatusAsync(wiki, snapshot, ct);
    }

    private async Task<WikiStatus> StatusAsync(Wiki wiki, LibrarySnapshot snapshot, CancellationToken ct)
    {
        var wikiId = wiki.Id;
        var scope = await WikiAccess.ScopeDocuments(db, snapshot, wiki.FolderId)
            .Select(d => new ScopeDocument(d.Id, d.Title, d.RepositoryId, d.SourcePath, d.SourceSha)).ToListAsync(ct);
        var folders = snapshot.Descendants(wiki.FolderId).ToArray();
        var inFolders = await db.Documents.CountAsync(d => d.FolderId != null && folders.Contains(d.FolderId.Value), ct);
        var manifest = await db.WikiSources.AsNoTracking().Where(s => s.WikiId == wikiId && s.Type != WikiDelta.Module).ToListAsync(ct);
        var delta = WikiDelta.Compute(scope, manifest);
        var pages = wikiAccess.VisiblePages(snapshot, wikiId);
        return new(await pages.CountAsync(ct), await pages.CountAsync(p => p.Stale, ct), scope.Count,
            delta.Added.Count + delta.Changed.Count + delta.Removed.Count, inFolders - scope.Count);
    }

    private async Task<WikiDto> DescribeAsync(Wiki wiki, LibrarySnapshot snapshot, CancellationToken ct)
    {
        var last = await db.WikiRuns.AsNoTracking().Where(r => r.WikiId == wiki.Id).OrderByDescending(r => r.Id).FirstOrDefaultAsync(ct);
        var refreshed = await db.WikiRuns.AsNoTracking().Where(r => r.WikiId == wiki.Id && r.Status == WikiRunStatus.Completed)
            .OrderByDescending(r => r.Id).Select(r => r.FinishedUtc).FirstOrDefaultAsync(ct);
        return new(wiki.Id, wiki.FolderId, snapshot.Path(wiki.FolderId), wiki.Language, wiki.Guidelines,
            await wikiAccess.VisiblePages(snapshot, wiki.Id).CountAsync(ct), snapshot.CanWrite(wiki.FolderId),
            snapshot.Role(wiki.FolderId) == FolderRoles.Owner, last is null ? null : WikiRunDto.From(last), refreshed,
            quotas is not null && snapshot.CanWrite(wiki.FolderId) ? await quotas.NextRefreshAsync(snapshot.UserId, wiki.Id, ct) : null);
    }

    private static string Language(string? language) =>
        string.IsNullOrWhiteSpace(language) ? "auto" : language.Trim().Length <= 20 ? language.Trim() : throw new LibraryException(400, "Enter a language of at most 20 characters.");

    private static string? Guidelines(string? guidelines) =>
        string.IsNullOrWhiteSpace(guidelines) ? null : guidelines.Trim().Length <= 8000 ? guidelines.Trim() : throw new LibraryException(400, "Enter guidelines of at most 8,000 characters.");
}
