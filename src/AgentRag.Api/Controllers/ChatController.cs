using System.ClientModel;
using System.Diagnostics;
using System.Security.Claims;
using System.Text;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Controllers;

public record ChatHistoryMessage(string Role, string Content);
public record ChatRequest(string Message, IReadOnlyList<ChatHistoryMessage>? History = null, int? FolderId = null, string? LibraryRevision = null);
public record ChatResponse(string Answer);
/// <param name="Sources">With the type "sources": the passages the answer cites, sent once the answer is written.</param>
/// <param name="Citations">With the type "sources": each citation as written in the answer and the sources it names.</param>
/// <param name="Step">With the type "step": a tool call of the agent, sent when it starts and again with its outcome.</param>
/// <param name="Code">With the type "error": a stable identifier when the client must react, such as "ai_budget_exhausted".</param>
public record ChatEvent(string Type, string? Text = null, string? Error = null, bool AccessChanged = false,
    IReadOnlyList<CitedPassage>? Sources = null, IReadOnlyList<CitationMark>? Citations = null, ChatStep? Step = null, string? Code = null);

[ApiController, Authorize, Route("api/chat")]
public class ChatController(RagService rag, RagAgentFactory factory, ILogger<ChatController> logger, AppDbContext? db = null, WikiService? wikis = null,
    QuotaService? quotas = null) : ControllerBase
{
    [HttpPost]
    public async Task<ActionResult<ChatResponse>> Post(ChatRequest req, CancellationToken ct)
    {
        if (Validate(req) is { } error) return BadRequest(error);
        await ValidateSourcesAsync(req, ct);
        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        using var usage = AiUsageScope.Begin(new(userId, AiFeatures.Ask, Enforce: true));
        var agent = factory.Create(rag, userId, ct, req.FolderId, wikis, db);
        var result = await agent.RunAsync(ToMessages(req), cancellationToken: ct);
        return new ChatResponse(result.Text);
    }

    [HttpPost("stream")]
    public async Task Stream(ChatRequest req, CancellationToken ct)
    {
        if (Validate(req) is { } error)
        {
            Response.StatusCode = StatusCodes.Status400BadRequest;
            await Response.WriteAsJsonAsync(new ProblemDetails { Detail = error }, ct);
            return;
        }

        await ValidateSourcesAsync(req, ct);

        var userId = User.FindFirstValue(ClaimTypes.NameIdentifier)!;
        // Every model call of the answer, tool rounds included, is charged to the user's AI budget.
        using var usage = AiUsageScope.Begin(new(userId, AiFeatures.Ask, Enforce: true));
        using var scope = logger.BeginScope(new Dictionary<string, object> { ["RequestId"] = HttpContext.TraceIdentifier, ["UserId"] = userId });
        await JsonEventStream.WriteAsync<ChatEvent>(HttpContext, async (send, token) =>
        {
            var watch = Stopwatch.StartNew();
            var answer = new StringBuilder();
            logger.LogInformation("Starting RAG response stream");
            try
            {
                await send(new("started"));
                var ledger = new SourceLedger();
                var agent = factory.Create(rag, userId, token, req.FolderId, wikis, db, ledger);
                var calls = new Dictionary<string, ChatStep>();
                await foreach (var update in agent.RunStreamingAsync(ToMessages(req), cancellationToken: token))
                {
                    // Tool calls and their outcomes show the user what the agent does before the answer is written.
                    foreach (var content in update.Contents)
                    {
                        if (content is FunctionCallContent call && !calls.ContainsKey(call.CallId))
                            await send(new("step", Step: calls[call.CallId] = ChatSteps.FromCall(call)));
                        else if (content is FunctionResultContent result && calls.Remove(result.CallId, out var started))
                            await send(new("step", Step: ChatSteps.FromResult(started, result)));
                    }

                    // Tool results and reasoning are not part of the answer displayed to the user.
                    if (update.Role is { } role && role != ChatRole.Assistant) continue;
                    if (string.IsNullOrEmpty(update.Text)) continue;
                    if (answer.Length == 0) logger.LogInformation("First RAG text received after {ElapsedMs} ms", watch.ElapsedMilliseconds);
                    answer.Append(update.Text);
                    await send(new("delta", Text: update.Text));
                }
                if (answer.Length == 0) throw new InvalidOperationException("The agent returned no answer text.");
                // An answer without a citation has no passage to show.
                var text = answer.ToString();
                if (Citations.Parse(text).Count > 0 && await rag.CitedSourcesAsync(userId, text, ledger, token, req.FolderId) is { } cited)
                    await send(new("sources", Sources: cited.Passages, Citations: cited.Citations));
                await send(new("completed"));
                logger.LogInformation("RAG response streamed: {CharacterCount} characters in {ElapsedMs} ms", answer.Length, watch.ElapsedMilliseconds);
            }
            catch (OperationCanceledException) when (token.IsCancellationRequested)
            {
                logger.LogInformation("RAG response stream cancelled after {ElapsedMs} ms", watch.ElapsedMilliseconds);
            }
            catch (LibraryException ex) when (LibraryException.IsAiBudgetExhausted(ex))
            {
                logger.LogInformation("RAG response stopped after {ElapsedMs} ms: the AI budget is spent", watch.ElapsedMilliseconds);
                await send(new("error", Error: ServerMessages.Localize(ex.Message), Code: ex.Code));
            }
            catch (Exception ex)
            {
                logger.LogError(ex, "RAG response stream failed after {ElapsedMs} ms", watch.ElapsedMilliseconds);
                await send(new("error", Error: ServerMessages.Localize(ex is ClientResultException { Status: 429 }
                    ? "The AI service is rate-limited. Please wait a minute and try again."
                    : "The answer could not be completed. Please try again."), AccessChanged: ex is LibraryException));
            }
        }, new("heartbeat"), ct);
    }

    private async Task ValidateSourcesAsync(ChatRequest request, CancellationToken ct)
    {
        // Refused before the stream starts, so the client gets a plain 402 rather than an error event.
        if (quotas is not null) await quotas.EnsureAiBudgetAsync(User.FindFirstValue(ClaimTypes.NameIdentifier)!, ct);
        if (db is null) return;
        var access = new LibraryAccess(db);
        var snapshot = await access.LoadAsync(User.FindFirstValue(ClaimTypes.NameIdentifier)!, ct);
        if (request.FolderId is { } id) snapshot.Require(id);
        if (request.History is { Count: > 0 } && request.LibraryRevision != await access.RevisionAsync(snapshot, ct))
            throw new LibraryException(409, "Your sources or access changed. Start a new conversation.", LibraryException.SourcesChanged);
    }

    private static string? Validate(ChatRequest req)
    {
        if (string.IsNullOrWhiteSpace(req.Message)) return ServerMessages.Localize("Message is required.");
        if (req.History?.Any(message => message is null || message.Role is not ("user" or "assistant")
            || string.IsNullOrWhiteSpace(message.Content)) == true)
            return ServerMessages.Localize("History must contain non-empty user or assistant messages.");
        return null;
    }

    private static List<ChatMessage> ToMessages(ChatRequest req) =>
    [
        .. (req.History ?? []).Select(message => new ChatMessage(
            message.Role == "user" ? ChatRole.User : ChatRole.Assistant, message.Content)),
        new(ChatRole.User, req.Message)
    ];
}
