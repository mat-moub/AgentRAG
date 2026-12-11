using System.ClientModel;
using System.Collections.Concurrent;
using System.Threading.Channels;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Wakes the indexing worker when a document is waiting for vectors, and lets a deletion stop its indexing.</summary>
public sealed class DocumentIndexQueue
{
    private readonly Channel<bool> wake = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
    private readonly ConcurrentDictionary<int, CancellationTokenSource> running = new();

    public void Signal() => wake.Writer.TryWrite(true);

    /// <summary>Returns when a document was queued, or after the delay: the table is the queue, the signal only avoids waiting.</summary>
    public async Task WaitAsync(TimeSpan delay, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(delay);
        try { await wake.Reader.ReadAsync(timeout.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
    }

    public CancellationTokenSource Begin(int documentId, CancellationToken stopping)
    {
        var source = CancellationTokenSource.CreateLinkedTokenSource(stopping);
        running[documentId] = source;
        return source;
    }

    public void End(int documentId) => running.TryRemove(documentId, out _);

    public bool Cancel(int documentId)
    {
        if (!running.TryGetValue(documentId, out var source)) return false;
        try { source.Cancel(); }
        catch (ObjectDisposedException) { return false; }
        return true;
    }
}

/// <summary>How one pass of the worker over a document ended.</summary>
public enum DocumentIndexOutcome
{
    /// <summary>Every passage has its vector, or there was nothing left to do.</summary>
    Done,
    /// <summary>The embedding service still refused after its retries: the document stays pending and the worker pauses.</summary>
    RateLimited,
    /// <summary>Indexing gave up; the document is marked failed until someone retries it.</summary>
    Failed,
    /// <summary>The application is stopping: the document stays pending and resumes at the next start.</summary>
    Stopped,
}

/// <summary>
/// Embeds the passages of uploaded documents outside HTTP requests, one document at a time. A large document can take
/// longer than any request and must survive a closed browser tab; it also survives a restart, because every batch of
/// vectors is saved with the count of passages done.
/// </summary>
public sealed class DocumentIndexWorker(IServiceScopeFactory scopes, DocumentIndexQueue queue, ILogger<DocumentIndexWorker> logger,
    TimeProvider? timeProvider = null) : BackgroundService
{
    internal const string WaitingMessage = "The embedding service is busy. Indexing will resume automatically in a few minutes.";
    internal const string FailedMessage = "Indexing failed. The document can be read and searched by its words; retry to make it searchable by meaning.";

    /// <summary>Pause after the embedding service kept refusing, so a saturated deployment is not called again at once.</summary>
    internal static readonly TimeSpan RateLimitPause = TimeSpan.FromMinutes(5);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await NextAsync(stoppingToken) is not { } documentId)
                {
                    await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
                    continue;
                }
                if (await IndexAsync(documentId, stoppingToken) == DocumentIndexOutcome.RateLimited)
                    await Task.Delay(RateLimitPause, timeProvider ?? TimeProvider.System, stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
            catch (Exception ex)
            {
                logger.LogError(ex, "The document indexing worker could not read its queue");
                await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
            }
        }
    }

    private async Task<int?> NextAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        return await db.Documents.Where(d => d.IndexingStatus == DocumentIndexing.Pending).OrderBy(d => d.Id)
            .Select(d => (int?)d.Id).FirstOrDefaultAsync(ct);
    }

    /// <summary>Embeds the passages of a pending document that have no vector yet, saving after every batch.</summary>
    internal async Task<DocumentIndexOutcome> IndexAsync(int documentId, CancellationToken stopping)
    {
        using var cancellation = queue.Begin(documentId, stopping);
        var ct = cancellation.Token;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var embeddings = scope.ServiceProvider.GetRequiredService<EmbeddingService>();
            var document = await db.Documents.SingleOrDefaultAsync(d => d.Id == documentId && d.IndexingStatus == DocumentIndexing.Pending, ct);
            if (document is null) return DocumentIndexOutcome.Done;
            using var usage = AiUsageScope.Begin(new(document.AddedById ?? document.OwnerId, AiFeatures.Indexing));
            var total = await db.Chunks.CountAsync(c => c.DocumentId == documentId, ct);
            logger.LogInformation("Indexing document {DocumentId}: {Done}/{Total} passages already embedded", documentId, document.IndexedChunks, total);
            while (document.IndexedChunks < total)
            {
                var from = document.IndexedChunks;
                var batch = await db.Chunks.Where(c => c.DocumentId == documentId && c.Index >= from).OrderBy(c => c.Index)
                    .Take(embeddings.BatchSize).ToListAsync(ct);
                if (batch.Count == 0) break;
                var vectors = await embeddings.GenerateAsync([.. batch.Select(c => c.Content)], ct: ct);
                for (var i = 0; i < batch.Count; i++) batch[i].Embedding = EmbeddingService.ToHalfVector(vectors[i].Vector);
                (document.IndexedChunks, document.IndexingError) = (batch[^1].Index + 1, null);
                await db.SaveChangesAsync(ct);
                // Saved passages are not needed again: keep memory flat on documents with thousands of them.
                foreach (var chunk in batch) db.Entry(chunk).State = EntityState.Detached;
            }
            (document.IndexingStatus, document.IndexedChunks, document.IndexingError) = (DocumentIndexing.Ready, total, null);
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Document {DocumentId} indexed: {Total} passages", documentId, total);
            return DocumentIndexOutcome.Done;
        }
        catch (OperationCanceledException) when (stopping.IsCancellationRequested)
        {
            return DocumentIndexOutcome.Stopped;
        }
        catch (OperationCanceledException)
        {
            // The document was deleted while it was being indexed.
            return DocumentIndexOutcome.Done;
        }
        catch (DbUpdateConcurrencyException)
        {
            // The document was deleted between two batches.
            return DocumentIndexOutcome.Done;
        }
        catch (ClientResultException ex) when (ex.Status == 429 && EmbeddingService.IsRateLimit(ex))
        {
            logger.LogWarning("Indexing of document {DocumentId} paused: the embedding service is still rate-limited", documentId);
            await RecordAsync(documentId, DocumentIndexing.Pending, WaitingMessage);
            return DocumentIndexOutcome.RateLimited;
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "Indexing of document {DocumentId} failed", documentId);
            await RecordAsync(documentId, DocumentIndexing.Failed, FailedMessage);
            return DocumentIndexOutcome.Failed;
        }
        finally { queue.End(documentId); }
    }

    private async Task RecordAsync(int documentId, string status, string error)
    {
        // A fresh context: the indexing one may hold the changes that failed to save.
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (await db.Documents.SingleOrDefaultAsync(d => d.Id == documentId, CancellationToken.None) is not { } document) return;
        (document.IndexingStatus, document.IndexingError) = (status, error);
        await db.SaveChangesAsync(CancellationToken.None);
    }
}
