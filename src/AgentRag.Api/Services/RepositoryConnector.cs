using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Connects Git repositories to the library, renews their token and disconnects them.</summary>
public sealed class RepositoryConnector(AppDbContext db, LibraryAccess access, RepositoryHosts hosts, RepositoryTokenProtector tokens)
{
    /// <summary>Checks the address, the token and the branch with the host, then creates the repository's folder.</summary>
    /// <param name="repositoryUrl">Address of the repository, or "owner/name" for GitHub.</param>
    /// <param name="branchName">Branch to mirror; the repository's default branch when empty.</param>
    /// <param name="parentFolderId">Folder that will contain the repository's folder; the library root when omitted.</param>
    public async Task<RepositoryDto> ConnectAsync(string userId, string repositoryUrl, string accessToken, string? branchName, int? parentFolderId, CancellationToken ct)
    {
        if (!RepositoryAddress.TryParse(repositoryUrl, out var address))
            throw new LibraryException(400, "Enter the address of a GitHub repository (github.com/owner/name) or an Azure DevOps repository (dev.azure.com/organization/project/_git/name).");
        var token = Token(accessToken);
        var branch = branchName?.Trim();
        if (branch is { Length: > 255 }) throw new LibraryException(400, "Enter a branch name of at most 255 characters.");
        if (parentFolderId is { } parent) (await access.LoadAsync(userId, ct)).Require(parent, write: true);

        // Validates the token against the repository before anything is stored.
        string defaultBranch;
        try
        {
            var host = hosts.For(address.Provider);
            defaultBranch = await host.GetDefaultBranchAsync(address, token, ct);
            if (!string.IsNullOrEmpty(branch)) await host.GetTreeAsync(address, branch, token, ct);
        }
        catch (RepositoryHostException ex) { throw new LibraryException(ex.Status, ex.Message); }

        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var folderOwner = parentFolderId is { } id ? snapshot.Require(id, write: true).OwnerId : userId;
        var folder = new KnowledgeFolder { Name = address.DisplayName, OwnerId = folderOwner, ParentId = parentFolderId };
        var repository = new RepositoryConnection
        {
            Folder = folder, Provider = address.Provider, RepositoryOwner = address.Owner, Project = address.Project, RepositoryName = address.Name,
            Branch = string.IsNullOrEmpty(branch) ? defaultBranch : branch, ProtectedToken = tokens.Protect(token)
        };
        db.Repositories.Add(repository);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return RepositoryDto.From(repository, 0, true);
    }

    /// <summary>Replaces the stored token, for example after it expired.</summary>
    public async Task ReplaceTokenAsync(string userId, int id, string accessToken, CancellationToken ct)
    {
        var token = Token(accessToken);
        var repository = await RequireAsync(userId, id, ct);
        try { await hosts.For(repository.Provider).GetTreeAsync(RepositoryAddress.From(repository), repository.Branch, token, ct); }
        catch (RepositoryHostException ex) { throw new LibraryException(ex.Status, ex.Message); }
        repository.ProtectedToken = tokens.Protect(token);
        repository.LastError = null;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>Disconnects the repository and removes its synchronised files. The folder itself is kept.</summary>
    public async Task DisconnectAsync(string userId, int id, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var repository = await RequireAsync(userId, id, ct);
        db.Documents.RemoveRange(await db.Documents.Where(d => d.RepositoryId == id).ToListAsync(ct));
        db.Repositories.Remove(repository);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <summary>The repository, when the user may change it.</summary>
    public async Task<RepositoryConnection> RequireAsync(string userId, int id, CancellationToken ct)
    {
        var repository = await db.Repositories.SingleOrDefaultAsync(r => r.Id == id, ct)
            ?? throw new LibraryException(404, "This item is unavailable or you no longer have access.");
        (await access.LoadAsync(userId, ct)).Require(repository.FolderId, write: true);
        return repository;
    }

    private static string Token(string? value)
    {
        var token = value?.Trim();
        if (string.IsNullOrEmpty(token) || token.Length > 500 || token.Any(char.IsWhiteSpace) || token.Any(char.IsControl))
            throw new LibraryException(400, "Enter an access token.");
        return token;
    }
}
