using System.Diagnostics;
using AgentRag.Api.Data;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

public record IngestionProgress(string Stage, int CompletedChunks, int TotalChunks, DateTimeOffset? RetryAt = null, int RetryAttempt = 0);

/// <summary>Adds a text to the library: splits it into passages, embeds them now or in the background, and saves the document.</summary>
public class DocumentIngestion(AppDbContext db, LibraryAccess access, EmbeddingService embeddings, IOptions<EmbeddingOptions> options,
    DocumentIndexQueue queue, ILogger<DocumentIngestion> log)
{
    /// <summary>Passages saved at once. Entity Framework keeps several copies of what it saves, so a large document goes in parts.</summary>
    internal const int SaveBatch = 500;

    /// <param name="background">
    /// True saves the passages without vectors and leaves the embedding to <see cref="DocumentIndexWorker"/>, so a large
    /// document is added in seconds and indexed even after the browser is closed.
    /// </param>
    /// <returns>The document, with at most its first passages loaded, and how many passages it has.</returns>
    public async Task<(KnowledgeDocument Document, int Passages)> IngestAsync(string userId, string title, string text,
        Action<IngestionProgress>? report = null, CancellationToken ct = default, int? folderId = null, bool index = true, bool background = false)
    {
        if (folderId is { } folder) (await access.LoadAsync(userId, ct)).Require(folder, write: true);
        var watch = Stopwatch.StartNew();
        using var scope = log.BeginScope(new Dictionary<string, object> { ["IngestionId"] = Guid.NewGuid(), ["UserId"] = userId });
        using var usage = AiUsageScope.Begin(new(userId, AiFeatures.Indexing));
        log.LogInformation("Starting document ingestion ({CharacterCount} characters, indexed: {Indexed})", text.Length, index);
        if (string.IsNullOrWhiteSpace(text)) throw new ArgumentException("Document content must not be empty.", nameof(text));
        // The full text is always stored so the document can be read without rebuilding it from passages.
        var doc = new KnowledgeDocument
        {
            OwnerId = userId, AddedById = userId, Title = title, FolderId = folderId, Indexed = index,
            Text = new DocumentText { Content = text.Trim() }
        };
        report?.Invoke(new("chunking", 0, 0));
        // Every document gets passages so it can be grepped and read by passage; only indexed ones are embedded.
        var total = PassageText.Count(text);
        log.LogInformation("Document split into {ChunkCount} chunks; embedding batch size {BatchSize}", total, embeddings.BatchSize);
        var deferred = index && background;
        IEnumerable<DocumentChunk> passages;
        if (index && !deferred)
        {
            passages = await EmbedAsync(text, total, report, ct);
            doc.IndexedChunks = total;
        }
        else
        {
            passages = PassageText.Split(text).Select((content, i) => new DocumentChunk { Index = i, Content = content });
            if (deferred) doc.IndexingStatus = DocumentIndexing.Pending;
        }

        report?.Invoke(new("saving", total, total));
        log.LogInformation("Saving document and {ChunkCount} passages to PostgreSQL", total);
        await SaveAsync(userId, doc, passages, total, ct);
        log.LogInformation("Document {DocumentId} ingested: {ChunkCount} chunks in {ElapsedMs} ms", doc.Id, total, watch.ElapsedMilliseconds);
        if (deferred) queue.Signal();
        return (doc, total);
    }

    private async Task<List<DocumentChunk>> EmbedAsync(string text, int total, Action<IngestionProgress>? report, CancellationToken ct)
    {
        var chunks = new List<DocumentChunk>(total);
        foreach (var batch in PassageText.Split(text).Chunk(embeddings.BatchSize))
        {
            var start = chunks.Count;
            report?.Invoke(new("embedding", start, total));
            var vectors = await embeddings.GenerateAsync(batch,
                retry => report?.Invoke(new("rateLimited", start, total, retry.RetryAt, retry.Attempt)), ct);
            for (var i = 0; i < batch.Length; i++)
                chunks.Add(new DocumentChunk { Index = start + i, Content = batch[i], Embedding = EmbeddingService.ToHalfVector(vectors[i].Vector) });
            log.LogInformation("Embedding progress: {CompletedChunks}/{TotalChunks} chunks", chunks.Count, total);
            report?.Invoke(new("embedding", chunks.Count, total));
        }
        return chunks;
    }

    private async Task SaveAsync(string userId, KnowledgeDocument doc, IEnumerable<DocumentChunk> passages, int total, CancellationToken ct)
    {
        // Embedding work happens outside the transaction. Re-check permissions at commit time,
        // so a revoked writer cannot publish the result of a long-running import. A document saved in several
        // parts needs the transaction too: nobody, the indexing worker included, may see it without all its passages.
        await using var mutation = doc.FolderId is not null || total > SaveBatch ? await access.BeginMutationAsync(ct) : LibraryMutation.None;
        if (doc.FolderId is { } folder) doc.OwnerId = (await access.LoadAsync(userId, ct)).Require(folder, write: true).OwnerId;
        var first = true;
        foreach (var batch in passages.Chunk(SaveBatch))
        {
            if (first)
            {
                doc.Chunks.AddRange(batch);
                db.Documents.Add(doc);
                first = false;
            }
            else
            {
                // The passages already saved are forgotten before the next ones are cut.
                db.ChangeTracker.Clear();
                foreach (var chunk in batch) chunk.DocumentId = doc.Id;
                db.Chunks.AddRange(batch);
            }
            await db.SaveWithTimeoutAsync(options.Value.SaveCommandTimeoutSeconds, ct);
        }
        await mutation.CommitAsync(ct);
    }
}
