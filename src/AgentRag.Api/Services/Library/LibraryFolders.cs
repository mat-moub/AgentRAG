using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Changes to the folders of the library.</summary>
public sealed class LibraryFolders(AppDbContext db, LibraryAccess access)
{
    /// <summary>Creates a folder and returns its id. A folder created in a shared one belongs to the owner of that one.</summary>
    public async Task<int> CreateAsync(string userId, string? newName, int? parentId, CancellationToken ct)
    {
        var name = LibraryName.Require(newName);
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var owner = parentId is { } id ? snapshot.Require(id, write: true).OwnerId : userId;
        var folder = new KnowledgeFolder { Name = name, OwnerId = owner, ParentId = parentId };
        db.Folders.Add(folder);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return folder.Id;
    }

    public async Task RenameAsync(string userId, int id, string? newName, CancellationToken ct)
    {
        var name = LibraryName.Require(newName);
        await using var mutation = await access.BeginMutationAsync(ct);
        (await access.LoadAsync(userId, ct)).Require(id, edit: true);
        var folder = await db.Folders.SingleAsync(f => f.Id == id, ct);
        folder.Name = name;
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <param name="parentId">New parent folder; null moves the folder to the root of the library.</param>
    /// <param name="confirmed">True when the user accepted that other people will see, or stop seeing, the content.</param>
    public async Task MoveAsync(string userId, int id, int? parentId, bool confirmed, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var source = snapshot.Require(id, edit: true);
        var descendants = snapshot.Descendants(id);
        snapshot.RequireMove(source.OwnerId, parentId);
        if (parentId is { } target && descendants.Contains(target)) throw new LibraryException(400, "A folder cannot be moved into itself or its descendants.");

        var sourceRoot = snapshot.ShareRoot(id);
        var targetRoot = parentId is { } targetFolder ? snapshot.ShareRoot(targetFolder) : null;
        // A directly shared subtree may move within private space, keeping its existing grants.
        var resultingRoot = sourceRoot == id ? id : targetRoot;
        if (targetRoot is not null && snapshot.Members.Any(m => descendants.Contains(m.FolderId)))
            throw new LibraryException(409, "Stop sharing the nested folders before moving them into a shared folder.");
        snapshot.RequirePerimeterChange(source.OwnerId, sourceRoot, resultingRoot, confirmed);
        var folder = await db.Folders.SingleAsync(f => f.Id == id, ct);
        folder.ParentId = parentId;
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <summary>Deletes a folder with its subfolders, documents and members.</summary>
    public async Task DeleteAsync(string userId, int id, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        snapshot.Require(id, edit: true);
        var ids = snapshot.Descendants(id);
        // A writer cannot delete an ancestor containing an independently shared boundary.
        if (snapshot.Role(id) != FolderRoles.Owner && snapshot.Members.Any(m => ids.Contains(m.FolderId)))
            throw new LibraryException(403, "Only the owner can delete a shared folder.");
        var documents = await db.Documents.Where(d => d.FolderId != null && ids.Contains(d.FolderId.Value)).ToListAsync(ct);
        db.Documents.RemoveRange(documents);
        db.FolderMembers.RemoveRange(await db.FolderMembers.Where(m => ids.Contains(m.FolderId)).ToListAsync(ct));
        await db.SaveChangesAsync(ct);
        // Restrict parent deletion; remove leaves first rather than relying on recursive cascades.
        while (ids.Count > 0)
        {
            var leaves = ids.Where(key => !snapshot.Folders.Values.Any(f => f.ParentId == key && ids.Contains(f.Id))).ToArray();
            if (leaves.Length == 0) throw new LibraryException(409, "The folder hierarchy contains a cycle.");
            db.Folders.RemoveRange(await db.Folders.Where(f => leaves.Contains(f.Id)).ToListAsync(ct));
            await db.SaveChangesAsync(ct);
            ids.ExceptWith(leaves);
        }
        await mutation.CommitAsync(ct);
    }
}
