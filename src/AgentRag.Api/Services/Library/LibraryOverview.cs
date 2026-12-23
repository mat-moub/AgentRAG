using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

public record FolderDto(int Id, string Name, int? ParentId, string Path, string Role, int? ShareRootId,
    string? ShareRootName, bool CanWrite, bool CanEdit, bool CanManage, int DocumentCount, int FolderCount);
/// <param name="Repositories">Connected repositories whose folder is visible; lets the library show synchronisation state.</param>
/// <param name="Ocr">True when scanned pages and images can be read.</param>
public record LibraryDto(IReadOnlyList<FolderDto> Folders, IReadOnlyList<DocumentDto> Documents, string Revision,
    IReadOnlyList<RepositoryDto>? Repositories = null, bool Ocr = false);

/// <summary>Everything one user sees of the library: folders, documents and connected repositories.</summary>
public sealed class LibraryOverview(AppDbContext db, LibraryAccess access, RepositoryCatalog repositories, IOptions<OcrOptions> ocr)
{
    public async Task<LibraryDto> LoadAsync(string userId, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        var docs = await snapshot.Documents(db).OrderBy(d => d.Id)
            .Select(d => new { Document = d, Chunks = d.Chunks.Count,
                AddedBy = db.Users.Where(u => u.Id == d.AddedById).Select(u => u.DisplayName ?? "Contributor").FirstOrDefault() }).ToListAsync(ct);
        var documents = docs.Select(d => DocumentDto.From(d.Document, d.Chunks, snapshot.CanWriteDocument(d.Document), d.AddedBy)).ToArray();
        var visible = snapshot.Folders.Values.Where(f => snapshot.Role(f.Id) is not null).OrderBy(f => f.Name).ThenBy(f => f.Id);
        var folders = visible.Select(f =>
        {
            var root = snapshot.ShareRoot(f.Id);
            var descendants = snapshot.Descendants(f.Id);
            return new FolderDto(f.Id, f.Name, f.ParentId is { } p && snapshot.Role(p) is not null ? p : null,
                snapshot.Path(f.Id), snapshot.Role(f.Id)!, root, root is { } r ? snapshot.Folders[r].Name : null,
                snapshot.CanWrite(f.Id), snapshot.CanEditFolder(f.Id), f.OwnerId == userId,
                documents.Count(d => d.FolderId is { } id && descendants.Contains(id)), descendants.Count - 1);
        }).ToArray();
        // A change to the accessible corpus/permissions invalidates client-held answers and passages.
        var revision = await access.RevisionAsync(snapshot, ct);
        return new(folders, documents, revision, await repositories.ListAsync(userId, ct), ocr.Value.Available);
    }
}
