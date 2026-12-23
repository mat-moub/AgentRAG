using System.ClientModel;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

/// <param name="Index">False stores the document for reading only, without vector passages.</param>
public record CreateDocumentRequest(string Title, string Content, int? FolderId = null, bool Index = true);
public record DocumentContentEvent(string Type, int? Id = null, string? Title = null, int? Chunks = null,
    bool? Indexed = null, string? Text = null, string? Error = null, bool AccessChanged = false, bool? Lines = null);
public record IngestionEvent(string Type, IngestionProgress? Progress = null, DocumentDto? Document = null, string? Error = null, bool AccessChanged = false);

[ApiController, Authorize, Route("api/documents")]
public class DocumentsController(LibraryDocuments documents, DocumentContent reader, DocumentIngestion ingestion, LibraryAccess access,
    ILogger<DocumentsController> logger, TimeProvider? timeProvider = null) : UserControllerBase
{
    [HttpGet]
    public async Task<IEnumerable<DocumentDto>> List(CancellationToken ct) => await documents.ListAsync(UserId, ct);

    /// <summary>
    /// Streams a document's text as NDJSON so large documents render progressively.
    /// The started event sets Lines for repository files, whose passages are cited by line, so the reader numbers them.
    /// </summary>
    [HttpGet("{id:int}/content"), DisableRequestTimeout]
    public async Task<IActionResult> Content(int id, CancellationToken ct)
    {
        var document = await reader.FindAsync(UserId, id, ct);
        if (document is null) return NotFound(new ProblemDetails { Status = 404, Detail = ServerMessages.Localize("This document is unavailable.") });

        await JsonEventStream.WriteAsync<DocumentContentEvent>(HttpContext, async (write, token) =>
        {
            await write(new("started", Id: document.Id, Title: document.Title, Chunks: document.Chunks, Indexed: document.Indexed, Lines: document.Lines));
            try
            {
                await reader.WriteAsync(document, segment => write(new("text", Text: segment)), token);
                await write(new("completed"));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                logger.LogError(ex, "Document content stream failed for document {DocumentId}", id);
                await write(new("error", Error: ServerMessages.Localize("Unable to load this document. Please try again.")));
            }
        }, new DocumentContentEvent("heartbeat"), ct, timeProvider);
        return new EmptyResult();
    }

    [HttpPost, DisableRequestTimeout]
    public async Task<ActionResult<DocumentDto>> Create(CreateDocumentRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Title) || string.IsNullOrWhiteSpace(req.Content))
            return BadRequest(ServerMessages.Localize("Title and content are required."));
        try
        {
            var (doc, passages) = await ingestion.IngestAsync(UserId, LibraryName.Require(req.Title), req.Content, null, ct, req.FolderId, req.Index);
            return DocumentDto.From(doc, passages, true);
        }
        catch (ClientResultException ex) when (ex.Status == 429)
        {
            logger.LogWarning("Document ingestion stopped after embedding quota errors (HTTP 429)");
            return Problem(statusCode: 429, detail: ServerMessages.Localize(RateLimitMessage));
        }
    }

    private const string RateLimitMessage = "The embedding service is still rate-limited after automatic retries. Your document was not added. Wait a few minutes and try again, or ask your administrator to increase the model quota.";

    [HttpPost("upload"), DisableRequestTimeout]
    [RequestSizeLimit(DocumentTextExtractor.MaxFileBytes + (64 * 1024))]
    [RequestFormLimits(MultipartBodyLengthLimit = DocumentTextExtractor.MaxFileBytes)]
    public async Task Upload([FromForm] IFormFile file, [FromForm] string? title,
        [FromServices] DocumentTextExtractor extractor, CancellationToken ct, [FromForm] int? folderId = null, [FromForm] bool index = true,
        [FromForm] bool ocr = true, [FromServices] ScannedDocuments? scans = null)
    {
        if (folderId is { } id) (await access.LoadAsync(UserId, ct)).Require(id, write: true);
        string content;
        ScannedFile? scan;
        try
        {
            (content, scan) = await extractor.ReadAsync(file, ocr && scans?.Available == true, ct);
        }
        catch (InvalidDataException ex)
        {
            Response.StatusCode = StatusCodes.Status400BadRequest;
            await Response.WriteAsJsonAsync(new ProblemDetails { Detail = ServerMessages.Localize(ex.Message) }, ct);
            return;
        }

        var name = string.IsNullOrWhiteSpace(title) ? Path.GetFileNameWithoutExtension(file.FileName) : title;
        if (scan is not null)
        {
            // The pages are read by DocumentOcrWorker: the upload ends as soon as the file is saved.
            var document = await scans!.AddAsync(UserId, LibraryName.Require(name), scan, folderId, index, ct);
            await JsonEventStream.WriteAsync<IngestionEvent>(HttpContext,
                (write, _) => write(new("completed", Document: DocumentDto.From(document, 0, true))).AsTask(), new("heartbeat"), ct, timeProvider);
            return;
        }

        // Reuse the authenticated ingestion pipeline and its progress stream.
        await Ingest(new(name, content, folderId, index), ct);
    }

    [HttpPost("ingest"), DisableRequestTimeout]
    public async Task Ingest(CreateDocumentRequest req, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(req.Title) || string.IsNullOrWhiteSpace(req.Content))
        {
            Response.StatusCode = StatusCodes.Status400BadRequest;
            await Response.WriteAsJsonAsync(new ProblemDetails { Detail = ServerMessages.Localize("Title and content are required.") }, ct);
            return;
        }

        LibraryName.Require(req.Title);
        if (req.FolderId is { } folderId) (await access.LoadAsync(UserId, ct)).Require(folderId, write: true);

        var userId = UserId;
        using var scope = logger.BeginScope(new Dictionary<string, object> { ["RequestId"] = HttpContext.TraceIdentifier, ["UserId"] = userId });
        await JsonEventStream.WriteAsync<IngestionEvent>(HttpContext, async (write, token) =>
        {
            try
            {
                // Only the passages are saved here: embedding runs in DocumentIndexWorker, so the upload ends in seconds.
                var (doc, passages) = await ingestion.IngestAsync(userId, req.Title.Trim(), req.Content,
                    progress => _ = write(new("progress", Progress: progress)).AsTask(), token, req.FolderId, req.Index, background: true);
                await write(new("completed", Document: DocumentDto.From(doc, passages, true)));
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested)
            {
                logger.LogInformation("Document ingestion cancelled after client disconnected");
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "Document ingestion failed");
                await write(new("error", Error: ServerMessages.Localize(IngestionError(ex)), AccessChanged: ex is LibraryException));
            }
        }, new IngestionEvent("heartbeat"), ct, timeProvider);
    }

    /// <summary>What the user may read about a failed ingestion; other details stay in the log.</summary>
    private static string IngestionError(Exception ex) => ex switch
    {
        LibraryException => ex.Message,
        ClientResultException { Status: 429 } => RateLimitMessage,
        _ => "Unable to add your document. Please try again. If the problem continues, contact your administrator.",
    };

    [HttpDelete("{id:int}")]
    public async Task<IActionResult> Delete(int id, CancellationToken ct) => await documents.DeleteAsync(UserId, id, ct) ? NoContent() : NotFound();

    [HttpPost("{id:int}/index")]
    public async Task<ActionResult<DocumentDto>> RetryIndexing(int id, CancellationToken ct) => await documents.RetryIndexingAsync(UserId, id, ct);

    [HttpPatch("{id:int}")]
    public async Task<IActionResult> Rename(int id, RenameRequest request, CancellationToken ct)
    {
        await documents.RenameAsync(UserId, id, request.Name, ct);
        return NoContent();
    }

    [HttpPost("{id:int}/move")]
    public async Task<IActionResult> Move(int id, MoveRequest request, CancellationToken ct)
    {
        await documents.MoveAsync(UserId, id, request.FolderId, request.ConfirmAccessChange, ct);
        return NoContent();
    }
}
