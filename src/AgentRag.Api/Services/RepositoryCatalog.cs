using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>A connected repository. The access token is never part of it.</summary>
/// <param name="Provider">Git host: "github" or "azuredevops".</param>
/// <param name="Repository">owner/name on GitHub, organization/project/name on Azure DevOps.</param>
public record RepositoryDto(int Id, int FolderId, string Repository, string Branch, string? LastSyncedCommit,
    DateTime? LastSyncedUtc, string? LastError, int Documents, bool CanSync, string Provider = RepositoryAddress.GitHub)
{
    public static RepositoryDto From(RepositoryConnection repository, int documents, bool canSync) =>
        new(repository.Id, repository.FolderId, RepositoryAddress.From(repository).DisplayName, repository.Branch,
            repository.LastSyncedCommit, repository.LastSyncedUtc, repository.LastError, documents, canSync, repository.Provider);
}

/// <summary>Lists the connected repositories, with the same access rules for the web app and the MCP tools.</summary>
public sealed class RepositoryCatalog(AppDbContext db, LibraryAccess access)
{
    /// <summary>Repositories whose folder the user can read.</summary>
    public async Task<IReadOnlyList<RepositoryDto>> ListAsync(string userId, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        var readable = snapshot.Folders.Keys.Where(id => snapshot.Role(id) is not null).ToArray();
        var rows = await db.Repositories.AsNoTracking().Where(r => readable.Contains(r.FolderId)).OrderBy(r => r.Id)
            .Select(r => new { Repository = r, Documents = db.Documents.Count(d => d.RepositoryId == r.Id) }).ToListAsync(ct);
        return rows.Select(r => RepositoryDto.From(r.Repository, r.Documents, snapshot.CanWrite(r.Repository.FolderId))).ToList();
    }
}
