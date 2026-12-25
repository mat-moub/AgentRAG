using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http.Timeouts;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

/// <param name="ExpectedFacts">What a right answer must state, taken from the documents.</param>
/// <param name="SourceDocumentId">Document the facts come from, which the answer should cite.</param>
public record AddBenchmarkQuestionRequest(string? Text, IReadOnlyList<string>? ExpectedFacts, int? SourceDocumentId = null);
/// <summary>What is left null does not change; a source document of 0 removes it.</summary>
public record UpdateBenchmarkQuestionRequest(string? Text = null, IReadOnlyList<string>? ExpectedFacts = null, int? SourceDocumentId = null, bool? Enabled = null);

/// <summary>Measures what a wiki brings to searches: the same questions are asked with and without it.</summary>
[ApiController, Authorize, Route("api/wikis/{id:int}/benchmark")]
public class WikiBenchmarkController(WikiBenchmarkQuestions questions, WikiBenchmarkProposer proposer, WikiBenchmarkService benchmarks) : UserControllerBase
{
    [HttpGet("questions")]
    public Task<IReadOnlyList<WikiBenchmarkQuestionDto>> Questions(int id, CancellationToken ct) => questions.ListAsync(UserId, id, ct);

    [HttpPost("questions")]
    public Task<WikiBenchmarkQuestionDto> AddQuestion(int id, AddBenchmarkQuestionRequest request, CancellationToken ct) =>
        questions.AddAsync(UserId, id, request.Text, request.ExpectedFacts, request.SourceDocumentId, ct);

    /// <summary>Adds questions the model writes from the wiki's documents. Counts against the caller's AI budget.</summary>
    [HttpPost("questions/propose"), DisableRequestTimeout]
    public Task<IReadOnlyList<WikiBenchmarkQuestionDto>> ProposeQuestions(int id, CancellationToken ct) => proposer.ProposeAsync(UserId, id, ct);

    [HttpPatch("questions/{questionId:int}")]
    public Task<WikiBenchmarkQuestionDto> UpdateQuestion(int id, int questionId, UpdateBenchmarkQuestionRequest request, CancellationToken ct) =>
        questions.UpdateAsync(UserId, id, questionId, request.Text, request.ExpectedFacts, request.SourceDocumentId, request.Enabled, ct);

    [HttpDelete("questions/{questionId:int}")]
    public async Task<IActionResult> DeleteQuestion(int id, int questionId, CancellationToken ct)
    {
        await questions.DeleteAsync(UserId, id, questionId, ct);
        return NoContent();
    }

    [HttpGet("settings")]
    public Task<WikiBenchmarkSettings> Settings(int id, CancellationToken ct) => benchmarks.SettingsAsync(UserId, id, ct);

    [HttpPut("settings")]
    public Task<WikiBenchmarkSettings> ChangeSettings(int id, WikiBenchmarkSettings settings, CancellationToken ct) => benchmarks.ChangeSettingsAsync(UserId, id, settings, ct);

    /// <summary>What a benchmark would cost now, and what the limits leave for it.</summary>
    [HttpGet("estimate")]
    public Task<WikiBenchmarkEstimateDto> Estimate(int id, CancellationToken ct) => benchmarks.EstimateAsync(UserId, id, ct);

    /// <summary>Queues a benchmark. It runs in the background and continues when the client disconnects.</summary>
    [HttpPost("runs")]
    public Task<WikiBenchmarkRunDto> Start(int id, CancellationToken ct) => benchmarks.StartAsync(UserId, id, ct);

    [HttpGet("runs")]
    public Task<IReadOnlyList<WikiBenchmarkRunDto>> Runs(int id, CancellationToken ct) => benchmarks.ListAsync(UserId, id, ct);

    [HttpGet("runs/{runId:int}")]
    public Task<WikiBenchmarkRunDetail> Run(int id, int runId, CancellationToken ct) => benchmarks.GetAsync(UserId, id, runId, ct);

    [HttpPost("runs/{runId:int}/cancel")]
    public Task<WikiBenchmarkRunDto> Cancel(int id, int runId, CancellationToken ct) => benchmarks.CancelAsync(UserId, id, runId, ct);
}
