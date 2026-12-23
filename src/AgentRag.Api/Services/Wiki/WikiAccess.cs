using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Which wikis and pages a user may read or change. Every wiki query goes through it.</summary>
public sealed class WikiAccess(AppDbContext db, LibraryAccess access)
{
    private const string Unavailable = "This wiki is unavailable or you no longer have access.";

    /// <summary>
    /// Documents a wiki is built from: those of its folder and of the subfolders shared with the same people.
    /// A subfolder with its own members has another audience, so its documents must not flow into this wiki.
    /// </summary>
    public static IQueryable<KnowledgeDocument> ScopeDocuments(AppDbContext db, LibrarySnapshot snapshot, int folderId)
    {
        var root = snapshot.ShareRoot(folderId);
        var folders = snapshot.Descendants(folderId).Where(id => snapshot.ShareRoot(id) == root).ToArray();
        return db.Documents.AsNoTracking().Where(d => d.FolderId != null && folders.Contains(d.FolderId.Value));
    }

    /// <summary>
    /// Pages the user may read: sharing can change after a build, so a page is hidden as soon as one of the
    /// documents it was written from is no longer readable. The overview lists every page, so it is hidden with them.
    /// </summary>
    public IQueryable<WikiPage> VisiblePages(LibrarySnapshot snapshot, int wikiId)
    {
        var readable = snapshot.Documents(db).Select(d => d.Id);
        var pages = db.WikiPages.AsNoTracking().Where(p => p.WikiId == wikiId &&
            !db.WikiPageSources.Any(s => s.PageId == p.Id && s.DocumentId != null && !readable.Contains(s.DocumentId.Value)));
        return pages.Where(p => p.Kind != WikiPageKinds.Overview || pages.Count() == db.WikiPages.Count(o => o.WikiId == wikiId));
    }

    public async Task<(Wiki Wiki, LibrarySnapshot Snapshot)> RequireAsync(string userId, int wikiId, CancellationToken ct, bool write = false, bool owner = false)
    {
        var wiki = await db.Wikis.SingleOrDefaultAsync(w => w.Id == wikiId, ct) ?? throw new LibraryException(404, Unavailable);
        var snapshot = await access.LoadAsync(userId, ct);
        if (snapshot.Role(wiki.FolderId) is null) throw new LibraryException(404, Unavailable);
        snapshot.Require(wiki.FolderId, write, owner);
        return (wiki, snapshot);
    }

    /// <summary>The wikis of the folders the user can read, oldest first.</summary>
    public async Task<(IReadOnlyList<Wiki> Wikis, LibrarySnapshot Snapshot)> ReadableAsync(string userId, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        var readable = snapshot.Folders.Keys.Where(id => snapshot.Role(id) is not null).ToArray();
        var wikis = await db.Wikis.AsNoTracking().Where(w => readable.Contains(w.FolderId)).OrderBy(w => w.Id).ToListAsync(ct);
        return (wikis, snapshot);
    }
}
