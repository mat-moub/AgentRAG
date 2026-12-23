using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public record MemberDto(string UserId, string Email, string Role);

/// <summary>Who else can read or write a folder. Only the owner of a shared folder manages its members.</summary>
public sealed class FolderSharing(AppDbContext db, LibraryAccess access)
{
    public async Task<IReadOnlyList<MemberDto>> MembersAsync(string userId, int folderId, CancellationToken ct)
    {
        RequireShareOwner(await access.LoadAsync(userId, ct), folderId);
        return await db.FolderMembers.Where(m => m.FolderId == folderId).OrderBy(m => m.User.Email)
            .Select(m => new MemberDto(m.UserId, m.User.Email!, m.Role)).ToListAsync(ct);
    }

    public async Task AddAsync(string userId, int folderId, string? memberEmail, string role, CancellationToken ct)
    {
        ValidateRole(role);
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        RequireShareOwner(snapshot, folderId);
        var descendants = snapshot.Descendants(folderId);
        if (snapshot.Members.Any(m => m.FolderId != folderId && descendants.Contains(m.FolderId)))
            throw new LibraryException(409, "Stop sharing the nested folders before sharing their parent.");
        var email = memberEmail?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(email) || email.Length > 256) throw new LibraryException(400, "Enter a registered user's email address.");
        var user = await db.Users.SingleOrDefaultAsync(u => u.NormalizedEmail == email, ct);
        if (user is null) throw new LibraryException(400, "No registered account matches this email address.");
        if (user.Id == userId) throw new LibraryException(400, "The owner already has full access.");
        var member = await db.FolderMembers.FindAsync([folderId, user.Id], ct);
        if (member is not null) throw new LibraryException(409, "This person already has access. Change their role below.");
        db.FolderMembers.Add(new FolderMember { FolderId = folderId, UserId = user.Id, Role = role });
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    public async Task ChangeRoleAsync(string userId, int folderId, string memberId, string role, CancellationToken ct)
    {
        ValidateRole(role);
        await using var mutation = await access.BeginMutationAsync(ct);
        RequireShareOwner(await access.LoadAsync(userId, ct), folderId);
        var member = await db.FolderMembers.FindAsync([folderId, memberId], ct) ?? throw new LibraryException(404, "Member not found.");
        member.Role = role;
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <summary>Returns false when that person was not a member.</summary>
    public async Task<bool> RemoveAsync(string userId, int folderId, string memberId, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        RequireShareOwner(await access.LoadAsync(userId, ct), folderId);
        var member = await db.FolderMembers.FindAsync([folderId, memberId], ct);
        if (member is null) return false;
        db.FolderMembers.Remove(member);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return true;
    }

    /// <summary>Makes the folder private again.</summary>
    public async Task StopAsync(string userId, int folderId, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        RequireShareOwner(await access.LoadAsync(userId, ct), folderId);
        db.FolderMembers.RemoveRange(await db.FolderMembers.Where(m => m.FolderId == folderId).ToListAsync(ct));
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <summary>Gives up the caller's own access; returns false when the caller was not a member.</summary>
    public async Task<bool> LeaveAsync(string userId, int folderId, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        snapshot.Require(folderId);
        if (snapshot.Role(folderId) == FolderRoles.Owner || snapshot.ShareRoot(folderId) != folderId)
            throw new LibraryException(400, "Leave the shared root folder instead.");
        var member = await db.FolderMembers.FindAsync([folderId, userId], ct);
        if (member is null) return false;
        db.FolderMembers.Remove(member);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return true;
    }

    private static void RequireShareOwner(LibrarySnapshot snapshot, int id)
    {
        snapshot.Require(id, owner: true);
        if (snapshot.ShareRoot(id) is { } root && root != id)
            throw new LibraryException(409, "Access is inherited. Manage sharing on the shared parent folder.");
    }

    private static void ValidateRole(string role)
    {
        if (role is not (FolderRoles.Read or FolderRoles.Write)) throw new LibraryException(400, "Choose read or write access.");
    }
}
