using System.Text;
using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>Second stage: the model reads each new or changed source once, and what it extracts is kept in the manifest.</summary>
internal sealed class WikiExtraction(AppDbContext db, WikiModel model, WikiRunTracker tracker, IOptions<WikiOptions> options, ILogger<WikiExtraction> logger)
{
    /// <summary>A source to extract, with its text already read.</summary>
    private sealed record Job(WikiSource Source, Func<Task<SourceExtraction>> Extract);

    public async Task RunAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        var pending = await db.WikiSources.Where(s => s.WikiId == run.Wiki.Id && s.Extraction == null && s.Type != WikiDelta.Code)
            .OrderBy(s => s.Id).Select(s => s.Id).ToListAsync(ct);
        var parallelism = options.Value.Parallelism;
        var done = 0;
        Exception? failure = null;
        foreach (var ids in pending.Chunk(parallelism))
        {
            await tracker.EnterAsync(run, WikiStages.Extracting, done, pending.Count, ct);
            // Inputs are read one after the other: the context is not safe for concurrent use. Only model calls run in parallel.
            var jobs = new List<Job>();
            foreach (var source in await db.WikiSources.Where(s => ids.Contains(s.Id)).OrderBy(s => s.Id).ToListAsync(ct))
                if (await PrepareAsync(run.Wiki, scope, source, ct) is { } job) jobs.Add(job);
            await foreach (var (job, extraction, error) in ModelCalls.InParallelAsync(jobs, j => j.Extract(), ct))
            {
                done++;
                if (extraction is null)
                {
                    // The source stays pending and is tried again at the next refresh.
                    run.Stats.SourcesFailed++;
                    failure ??= error;
                    logger.LogWarning(error, "Wiki {WikiId}: extraction failed for {Source}", run.Wiki.Id, job.Source.SourceKey);
                }
                else
                {
                    (job.Source.Extraction, job.Source.ProcessedUtc) = (JsonSerializer.Serialize(extraction, JsonSerializerOptions.Web), DateTime.UtcNow);
                    run.Stats.SourcesExtracted++;
                }
                await tracker.ProgressAsync(run, WikiStages.Extracting, done, pending.Count, ct);
            }
            // Nothing works at all: the model is unreachable or misconfigured, so stop instead of failing every source.
            if (failure is not null && run.Stats.SourcesExtracted == 0 && done >= Math.Min(pending.Count, parallelism * 2))
                throw new InvalidOperationException("The model could not extract any source.", failure);
            // The extractions are saved; the next stage reads them back one at a time.
            tracker.Forget(run);
        }
        await tracker.EnterAsync(run, WikiStages.Extracting, pending.Count, pending.Count, ct);
    }

    /// <summary>Reads the text of a source; null when the source is no longer in the scope.</summary>
    private async Task<Job?> PrepareAsync(Wiki wiki, WikiScope scope, WikiSource source, CancellationToken ct)
    {
        if (source.Type == WikiDelta.Module)
        {
            if (!scope.Modules.TryGetValue(source.SourceKey, out var module)) return null;
            var ids = module.Files.Select(f => f.DocumentId).ToArray();
            var texts = await db.DocumentTexts.AsNoTracking().Where(t => ids.Contains(t.DocumentId))
                .ToDictionaryAsync(t => t.DocumentId, t => t.Content, ct);
            var digest = CodeMap.Digest(module, texts, options.Value.ModulePromptCharacters);
            var repository = scope.RepositoryName(WikiScope.RepositoryOf(source.SourceKey));
            return new(source, () => model.ExtractModuleAsync(repository, module.Name, digest, wiki.Language, wiki.Guidelines, ct));
        }
        if (source.DocumentId is not { } id || !scope.Documents.TryGetValue(id, out var document)) return null;
        var windows = await WindowsAsync(id, ct);
        return new(source, () => ExtractDocumentAsync(wiki, document.Title, windows, ct));
    }

    private async Task<SourceExtraction> ExtractDocumentAsync(Wiki wiki, string title, IReadOnlyList<string> windows, CancellationToken ct)
    {
        var parts = new List<SourceExtraction>();
        foreach (var window in windows) parts.Add(await model.ExtractDocumentAsync(title, window, wiki.Language, wiki.Guidelines, ct));
        if (parts.Count == 1) return parts[0];
        var summary = string.Join(' ', parts.Select(p => p.Summary).Where(s => !string.IsNullOrWhiteSpace(s)).Take(3));
        return new(null, summary, null, null, parts.SelectMany(p => p.Items ?? []).ToArray());
    }

    /// <summary>The document as numbered passages, cut into windows the model reads one at a time.</summary>
    private async Task<IReadOnlyList<string>> WindowsAsync(int documentId, CancellationToken ct)
    {
        var overlap = await db.Documents.Where(d => d.Id == documentId).Select(d => d.PassageOverlap).SingleAsync(ct);
        var passages = db.Chunks.AsNoTracking().Where(c => c.DocumentId == documentId).OrderBy(c => c.Index).Select(c => c.Content).AsAsyncEnumerable();
        var windows = new List<string>();
        var window = new StringBuilder();
        var number = 0;
        await foreach (var passage in passages.WithCancellation(ct))
        {
            var text = passage.AsMemory(number == 0 ? 0 : Math.Min(overlap, passage.Length));
            window.Append("[passage ").Append(++number).AppendLine("]").Append(text).AppendLine().AppendLine();
            if (window.Length < options.Value.ExtractWindowCharacters) continue;
            windows.Add(window.ToString());
            window.Clear();
        }
        if (window.Length > 0) windows.Add(window.ToString());
        return windows;
    }
}
