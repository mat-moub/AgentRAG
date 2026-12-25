using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;

namespace AgentRag.Api.Services;

/// <param name="message">English message for people; the HTTP boundary translates it (see <see cref="ServerMessages"/>).</param>
/// <param name="code">Stable identifier for clients that must react to this error, whatever the language of the message.</param>
public sealed class LibraryException(int status, string message, string? code = null) : Exception(message)
{
    /// <summary>The conversation's sources or access changed since it started (409).</summary>
    public const string SourcesChanged = "sources_changed";

    /// <summary>The AI budget of the user is spent (402).</summary>
    public const string AiBudgetExhausted = "ai_budget_exhausted";
    /// <summary>The user has as many wikis as the plan allows (403).</summary>
    public const string WikiLimitReached = "wiki_limit_reached";
    /// <summary>The wiki was refreshed as often as the plan allows this week (429, with <see cref="RetryAfterUtc"/>).</summary>
    public const string WikiRefreshLimit = "wiki_refresh_limit";
    /// <summary>The user's benchmarks have spent what they may over the window (429).</summary>
    public const string BenchmarkLimitReached = "benchmark_limit_reached";

    public int Status { get; } = status;
    public string? Code { get; } = code;
    /// <summary>When the refused action becomes possible again, for errors that only wait for time.</summary>
    public DateTime? RetryAfterUtc { get; init; }

    public static bool IsAiBudgetExhausted(Exception ex) => ex is LibraryException { Code: AiBudgetExhausted };
}

public sealed class LibraryExceptionFilter : IExceptionFilter
{
    public void OnException(ExceptionContext context)
    {
        if (context.Exception is not LibraryException error) return;
        var problem = new ProblemDetails { Status = error.Status, Detail = ServerMessages.Localize(error.Message) };
        if (error.Code is not null) problem.Extensions["code"] = error.Code;
        if (error.RetryAfterUtc is { } retry) problem.Extensions["retryAfterUtc"] = DateTime.SpecifyKind(retry, DateTimeKind.Utc);
        context.Result = new ObjectResult(problem) { StatusCode = error.Status };
        context.ExceptionHandled = true;
    }
}

/// <summary>One authorization policy for HTTP, ingestion, retrieval and MCP. Snapshots are never cached across requests.</summary>
/// <param name="db">The database.</param>
/// <param name="sameAudience">Leaves out the subfolders shared with other people than the folder searched, as the wiki of that folder does.</param>
public sealed class LibraryAccess(AppDbContext db, bool sameAudience = false)
{
    public async Task<LibrarySnapshot> LoadAsync(string userId, CancellationToken ct = default)
    {
        // Only owners relevant to this user are loaded. Private ancestors are used internally,
        // but are never included in the visible tree or its breadcrumbs.
        var sharedOwners = db.FolderMembers.Where(m => m.UserId == userId).Select(m => m.Folder.OwnerId);
        var folders = await db.Folders.AsNoTracking().Where(f => f.OwnerId == userId || sharedOwners.Contains(f.OwnerId)).ToListAsync(ct);
        var ids = folders.Select(f => f.Id).ToArray();
        var members = await db.FolderMembers.AsNoTracking().Where(m => ids.Contains(m.FolderId)).ToListAsync(ct);
        return new(userId, folders, members);
    }

    public async Task<IQueryable<KnowledgeDocument>> ReadableDocumentsAsync(string userId, int? folderId = null, CancellationToken ct = default)
    {
        var snapshot = await LoadAsync(userId, ct);
        var documents = snapshot.Documents(db, folderId);
        if (!sameAudience || folderId is not { } id) return documents;
        var scope = WikiAccess.ScopeDocuments(db, snapshot, id).Select(d => d.Id);
        return documents.Where(d => scope.Contains(d.Id));
    }

    /// <param name="documentId">Keeps this document only; the query is empty when the user cannot read it.</param>
    public async Task<IQueryable<KnowledgeDocument>> ReadableDocumentsAsync(string userId, int? folderId, int? documentId, CancellationToken ct)
    {
        var documents = await ReadableDocumentsAsync(userId, folderId, ct);
        return documentId is { } id ? documents.Where(d => d.Id == id) : documents;
    }

    public async Task<string> RevisionAsync(LibrarySnapshot snapshot, CancellationToken ct)
    {
        var documents = await snapshot.Documents(db).OrderBy(d => d.Id).Select(d => new { d.Id, d.FolderId }).ToListAsync(ct);
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(new
        {
            folders = snapshot.Folders.Values.Where(f => snapshot.Role(f.Id) is not null).OrderBy(f => f.Id)
                .Select(f => new { f.Id, f.ParentId, Role = snapshot.Role(f.Id), ShareRootId = snapshot.ShareRoot(f.Id) }),
            documents
        }))));
    }

    /// <summary>
    /// Starts a change of several steps to the library, undone unless it is committed. Serializable, so the access checked
    /// inside still holds when it is saved.
    /// </summary>
    public async Task<LibraryMutation> BeginMutationAsync(CancellationToken ct) =>
        new(db.Database.IsRelational() ? await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct) : null);
}

/// <summary>The transaction of a library change; without a transaction on databases that have none, such as the in-memory one.</summary>
public sealed class LibraryMutation(IDbContextTransaction? transaction) : IAsyncDisposable
{
    /// <summary>For a single save that needs no transaction of its own.</summary>
    public static readonly LibraryMutation None = new(null);

    public Task CommitAsync(CancellationToken ct) => transaction?.CommitAsync(ct) ?? Task.CompletedTask;

    public ValueTask DisposeAsync() => transaction?.DisposeAsync() ?? ValueTask.CompletedTask;
}

public sealed class LibrarySnapshot(string userId, IReadOnlyList<KnowledgeFolder> folders, IReadOnlyList<FolderMember> members)
{
    public string UserId { get; } = userId;
    public IReadOnlyDictionary<int, KnowledgeFolder> Folders { get; } = folders.ToDictionary(f => f.Id);
    public IReadOnlyList<FolderMember> Members { get; } = members;

    public int? ShareRoot(int id)
    {
        var visited = new HashSet<int>();
        while (Folders.TryGetValue(id, out var folder) && visited.Add(id))
        {
            if (Members.Any(m => m.FolderId == id)) return id;
            if (folder.ParentId is not { } parent) return null;
            id = parent;
        }
        return null;
    }

    public string? Role(int id)
    {
        if (!Folders.TryGetValue(id, out var folder)) return null;
        if (folder.OwnerId == UserId) return FolderRoles.Owner;
        return ShareRoot(id) is { } root ? Members.FirstOrDefault(m => m.FolderId == root && m.UserId == UserId)?.Role : null;
    }

    public bool CanWrite(int id) => Role(id) is FolderRoles.Owner or FolderRoles.Write;
    public bool CanEditFolder(int id) => Role(id) == FolderRoles.Owner || (Role(id) == FolderRoles.Write && ShareRoot(id) != id);

    public KnowledgeFolder Require(int id, bool write = false, bool owner = false, bool edit = false)
    {
        if (Role(id) is null) throw new LibraryException(404, "This item is unavailable or you no longer have access.");
        if ((owner && Role(id) != FolderRoles.Owner) || (write && !CanWrite(id)) || (edit && !CanEditFolder(id)))
            throw new LibraryException(403, "Your access does not allow this action.");
        return Folders[id];
    }

    /// <summary>Checks that content of this owner may be moved to a folder, or to the root when the target is null.</summary>
    public void RequireMove(string ownerId, int? targetFolderId)
    {
        if (targetFolderId is { } target)
        {
            if (Require(target, write: true).OwnerId != ownerId) throw new LibraryException(400, "Moving between different owners is not supported.");
        }
        else if (ownerId != UserId)
        {
            throw new LibraryException(403, "Only the owner can move content outside a shared folder.");
        }
    }

    /// <summary>
    /// Checks a move that changes who can read the content: only its owner may do it, after confirming.
    /// </summary>
    /// <param name="fromRoot">Shared folder the content is read through before the move; null when it is private.</param>
    /// <param name="toRoot">Shared folder the content will be read through.</param>
    public void RequirePerimeterChange(string ownerId, int? fromRoot, int? toRoot, bool confirmed)
    {
        if (fromRoot == toRoot) return;
        if (ownerId != UserId) throw new LibraryException(403, "Only the owner can change the sharing perimeter.");
        if (!confirmed) throw new LibraryException(409, "Confirm the change to who can access this content.");
    }

    public HashSet<int> Descendants(int id)
    {
        var result = new HashSet<int> { id };
        var queue = new Queue<int>();
        queue.Enqueue(id);
        while (queue.TryDequeue(out var parent))
        {
            foreach (var child in Folders.Values.Where(f => f.ParentId == parent))
                if (result.Add(child.Id)) queue.Enqueue(child.Id);
        }

        return result;
    }

    public IQueryable<KnowledgeDocument> Documents(AppDbContext db, int? folderId = null)
    {
        var readable = Folders.Keys.Where(id => Role(id) is not null).ToArray();
        var query = db.Documents.AsNoTracking().Where(d => d.FolderId == null ? d.OwnerId == UserId : readable.Contains(d.FolderId.Value));
        if (folderId is { } id)
        {
            Require(id);
            var descendants = Descendants(id).ToArray();
            query = query.Where(d => d.FolderId != null && descendants.Contains(d.FolderId.Value));
        }
        return query;
    }

    public bool CanWriteDocument(KnowledgeDocument document) => document.FolderId is { } id ? CanWrite(id) : document.OwnerId == UserId;

    public string Path(int id)
    {
        var parts = new List<string>();
        var visited = new HashSet<int>();
        while (Folders.TryGetValue(id, out var folder) && Role(id) is not null && visited.Add(id))
        {
            parts.Add(folder.Name);
            if (folder.ParentId is not { } parent) break;
            id = parent;
        }
        parts.Reverse();
        return string.Join(" / ", parts);
    }
}
