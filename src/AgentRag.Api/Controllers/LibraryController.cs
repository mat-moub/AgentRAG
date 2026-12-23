using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

public record FolderRequest(string Name, int? ParentId = null);
public record MoveRequest(int? FolderId, bool ConfirmAccessChange = false);
public record RenameRequest(string Name);
public record MemberRequest(string Email, string Role);
public record MemberRoleRequest(string Role);

[ApiController, Authorize, Route("api/library")]
public class LibraryController(LibraryOverview library, LibraryFolders folders, FolderSharing sharing) : UserControllerBase
{
    [HttpGet]
    public async Task<LibraryDto> Get(CancellationToken ct)
    {
        var overview = await library.LoadAsync(UserId, ct);
        Response.Headers.CacheControl = "no-store";
        return overview;
    }

    [HttpPost("folders")]
    public async Task<IActionResult> Create(FolderRequest request, CancellationToken ct) =>
        Ok(new { Id = await folders.CreateAsync(UserId, request.Name, request.ParentId, ct) });

    [HttpPatch("folders/{id:int}")]
    public async Task<IActionResult> Rename(int id, RenameRequest request, CancellationToken ct)
    {
        await folders.RenameAsync(UserId, id, request.Name, ct);
        return NoContent();
    }

    [HttpPost("folders/{id:int}/move")]
    public async Task<IActionResult> Move(int id, MoveRequest request, CancellationToken ct)
    {
        await folders.MoveAsync(UserId, id, request.FolderId, request.ConfirmAccessChange, ct);
        return NoContent();
    }

    [HttpDelete("folders/{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await folders.DeleteAsync(UserId, id, ct);
        return NoContent();
    }

    [HttpGet("folders/{id:int}/members")]
    public async Task<IReadOnlyList<MemberDto>> Members(int id, CancellationToken ct) => await sharing.MembersAsync(UserId, id, ct);

    [HttpPost("folders/{id:int}/members")]
    public async Task<IActionResult> AddMember(int id, MemberRequest request, CancellationToken ct)
    {
        await sharing.AddAsync(UserId, id, request.Email, request.Role, ct);
        return NoContent();
    }

    [HttpPatch("folders/{id:int}/members/{userId}")]
    public async Task<IActionResult> ChangeMember(int id, string userId, MemberRoleRequest request, CancellationToken ct)
    {
        await sharing.ChangeRoleAsync(UserId, id, userId, request.Role, ct);
        return NoContent();
    }

    [HttpDelete("folders/{id:int}/members/{userId}")]
    public async Task<IActionResult> RemoveMember(int id, string userId, CancellationToken ct) =>
        await sharing.RemoveAsync(UserId, id, userId, ct) ? NoContent() : NotFound();

    [HttpDelete("folders/{id:int}/sharing")]
    public async Task<IActionResult> StopSharing(int id, CancellationToken ct)
    {
        await sharing.StopAsync(UserId, id, ct);
        return NoContent();
    }

    [HttpDelete("folders/{id:int}/membership")]
    public async Task<IActionResult> Leave(int id, CancellationToken ct) =>
        await sharing.LeaveAsync(UserId, id, ct) ? NoContent() : NotFound();
}
