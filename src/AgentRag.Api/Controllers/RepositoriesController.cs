using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

/// <param name="Repository">Address of the repository: a github.com or Azure DevOps (dev.azure.com) URL, or "owner/name" for GitHub.</param>
/// <param name="Branch">Branch to mirror; the repository's default branch when omitted.</param>
/// <param name="ParentFolderId">Folder that will contain the repository's folder; the library root when omitted.</param>
public record ConnectRepositoryRequest(string Repository, string Token, string? Branch = null, int? ParentFolderId = null);
public record RepositoryTokenRequest(string Token);
public record RepositorySyncEvent(string Type, SyncProgress? Progress = null, SyncSummary? Summary = null, string? Error = null);

[ApiController, Authorize, Route("api/repositories")]
public class RepositoriesController(RepositoryCatalog catalog, RepositoryConnector connector, RepositorySyncService sync,
    ILogger<RepositoriesController> logger, TimeProvider? timeProvider = null) : UserControllerBase
{
    [HttpGet]
    public async Task<IReadOnlyList<RepositoryDto>> List(CancellationToken ct) => await catalog.ListAsync(UserId, ct);

    [HttpPost]
    public async Task<ActionResult<RepositoryDto>> Connect(ConnectRepositoryRequest request, CancellationToken ct) =>
        await connector.ConnectAsync(UserId, request.Repository, request.Token, request.Branch, request.ParentFolderId, ct);

    [HttpPut("{id:int}/token")]
    public async Task<IActionResult> ReplaceToken(int id, RepositoryTokenRequest request, CancellationToken ct)
    {
        await connector.ReplaceTokenAsync(UserId, id, request.Token, ct);
        return NoContent();
    }

    /// <summary>Streams the synchronisation as NDJSON so a large repository shows progress instead of a silent wait.</summary>
    [HttpPost("{id:int}/sync"), DisableRequestTimeout]
    public async Task<IActionResult> Sync(int id, CancellationToken ct)
    {
        var repository = await connector.RequireAsync(UserId, id, ct);
        var userId = UserId;
        await JsonEventStream.WriteAsync<RepositorySyncEvent>(HttpContext, async (write, token) =>
        {
            try
            {
                // Progress comes from the synchronisation loop, one call per file: send at most a few per second
                // and never make the loop wait on a slow client.
                var lastSent = 0L;
                var summary = await sync.SyncAsync(userId, repository.Id, progress =>
                {
                    var now = Environment.TickCount64;
                    if (progress.Stage == "fetching" && now - lastSent < 250) return;
                    lastSent = now;
                    _ = write(new("progress", Progress: progress)).AsTask();
                }, token);
                await write(new("completed", Summary: summary));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                if (ex is not (RepositoryHostException or LibraryException)) logger.LogError(ex, "Repository synchronisation failed for repository {RepositoryId}", id);
                await write(new("error", Error: ServerMessages.Localize(ex is RepositoryHostException or LibraryException
                    ? ex.Message
                    : "The synchronisation failed. Files already saved are kept; try again to continue.")));
            }
        }, new RepositorySyncEvent("heartbeat"), ct, timeProvider);
        return new EmptyResult();
    }

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct)
    {
        await connector.DisconnectAsync(UserId, id, ct);
        return NoContent();
    }
}
