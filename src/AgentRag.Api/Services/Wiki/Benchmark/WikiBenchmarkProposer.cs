using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Adds questions written by the model from the wiki's documents, for its writers to keep, change or remove.</summary>
public sealed class WikiBenchmarkProposer(AppDbContext db, WikiAccess wikiAccess, QuotaService quotas, WikiBenchmarkEstimate estimate,
    WikiBenchmarkExcerpts excerpts, WikiBenchmarkWriter writer, ILogger<WikiBenchmarkProposer> logger)
{
    public const int Count = 8;
    /// <summary>English message, localized when shown.</summary>
    internal const string NothingProposed = "No question could be written from these documents. Write your own.";

    /// <summary>Proposes questions at a user's request, who pays for them.</summary>
    public async Task<IReadOnlyList<WikiBenchmarkQuestionDto>> ProposeAsync(string userId, int wikiId, CancellationToken ct)
    {
        await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        await quotas.EnsureCanRunBenchmarkAsync(userId, await estimate.PerQuestionAsync(wikiId, ct), ct);
        var added = await AddAsync(userId, wikiId, null, ct);
        return added.Count > 0 ? added.Select(WikiBenchmarkQuestionDto.From).ToList() : throw new LibraryException(409, NothingProposed);
    }

    /// <param name="runId">Benchmark the questions are written for, which bears their cost.</param>
    internal async Task<IReadOnlyList<WikiBenchmarkQuestion>> AddAsync(string userId, int wikiId, int? runId, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        var existing = await db.WikiBenchmarkQuestions.Where(q => q.WikiId == wikiId).Select(q => new { q.Text, q.Enabled }).ToListAsync(ct);
        var count = Math.Min(Count, WikiBenchmarkQuestions.MaxQuestions - existing.Count);
        if (count <= 0) throw new LibraryException(400, WikiBenchmarkQuestions.TooMany);
        var drawn = await excerpts.DrawAsync(snapshot, wiki, count, ct);
        if (drawn.Count == 0) return [];

        IReadOnlyList<ProposedQuestion> proposed;
        using (AiUsageScope.Begin(new(userId, AiFeatures.Benchmark, Enforce: true, BenchmarkRunId: runId)))
        {
            try { proposed = await writer.WriteAsync(drawn, count, wiki.Language, ct); }
            catch (Exception ex) when (ModelFailures.IsRateLimit(ex)) { throw new LibraryException(503, ModelFailures.RateLimitMessage); }
            catch (JsonException ex)
            {
                logger.LogWarning(ex, "No benchmark question could be proposed for wiki {WikiId}", wikiId);
                return [];
            }
        }
        var known = existing.Select(q => q.Text).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var enabled = existing.Count(q => q.Enabled);
        var added = new List<WikiBenchmarkQuestion>();
        foreach (var question in proposed)
        {
            // What breaks the rules of a question is left out rather than cut: half a fact cannot be checked.
            if (WikiBenchmarkQuestions.Text(question.Question) is not { } text || WikiBenchmarkQuestions.Facts(question.Facts) is not { } facts || !known.Add(text)) continue;
            added.Add(new()
            {
                WikiId = wikiId, Text = text, ExpectedFacts = facts, SourceDocumentId = drawn[question.Excerpt - 1].DocumentId,
                Enabled = enabled++ < WikiBenchmarkQuestions.MaxEnabled
            });
        }
        db.WikiBenchmarkQuestions.AddRange(added);
        await db.SaveChangesAsync(ct);
        return added;
    }
}
