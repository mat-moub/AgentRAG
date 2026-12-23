using System.Diagnostics;
using AgentRag.Api.Data;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

public record IngestionProgress(string Stage, int CompletedChunks, int TotalChunks, DateTimeOffset? RetryAt = null, int RetryAttempt = 0);

/// <summary>Adds a text to the library: splits it into passages, embeds them now or in the background, and saves the document.</summary>
public class DocumentIngestion(AppDbContext db, LibraryAccess access, EmbeddingService embeddings, IOptions<EmbeddingOptions> options,
    DocumentIndexQueue queue, ILogger<DocumentIngestion> log)
{
    /// <param name="background">
    /// True saves the passages without vectors and leaves the embedding to <see cref="DocumentIndexWorker"/>, so a large
    /// document is added in seconds and indexed even after the browser is closed.
    /// </param>
    public async Task<KnowledgeDocument> IngestAsync(string userId, string title, string text,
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
        var parts = PassageText.Chunk(text);
        log.LogInformation("Document split into {ChunkCount} chunks; embedding batch size {BatchSize}", parts.Count, embeddings.BatchSize);
        var deferred = index && background;
        if (index && !deferred)
        {
            await EmbedAsync(doc, parts, report, ct);
            doc.IndexedChunks = parts.Count;
        }
        else
        {
            for (var i = 0; i < parts.Count; i++) doc.Chunks.Add(new DocumentChunk { Index = i, Content = parts[i] });
            if (deferred) doc.IndexingStatus = DocumentIndexing.Pending;
        }

        report?.Invoke(new("saving", parts.Count, parts.Count));
        log.LogInformation("Saving document and {ChunkCount} passages to PostgreSQL", parts.Count);
        await SaveAsync(userId, doc, ct);
        log.LogInformation("Document {DocumentId} ingested: {ChunkCount} chunks in {ElapsedMs} ms", doc.Id, parts.Count, watch.ElapsedMilliseconds);
        if (deferred) queue.Signal();
        return doc;
    }

    private async Task EmbedAsync(KnowledgeDocument doc, IReadOnlyList<string> parts, Action<IngestionProgress>? report, CancellationToken ct)
    {
        for (var start = 0; start < parts.Count; start += embeddings.BatchSize)
        {
            var batch = parts.Skip(start).Take(embeddings.BatchSize).ToArray();
            report?.Invoke(new("embedding", start, parts.Count));
            var vectors = await embeddings.GenerateAsync(batch,
                retry => report?.Invoke(new("rateLimited", start, parts.Count, retry.RetryAt, retry.Attempt)), ct);
            for (var i = 0; i < batch.Length; i++)
                doc.Chunks.Add(new DocumentChunk { Index = start + i, Content = batch[i], Embedding = EmbeddingService.ToHalfVector(vectors[i].Vector) });
            log.LogInformation("Embedding progress: {CompletedChunks}/{TotalChunks} chunks", doc.Chunks.Count, parts.Count);
            report?.Invoke(new("embedding", doc.Chunks.Count, parts.Count));
        }
    }

    private async Task SaveAsync(string userId, KnowledgeDocument doc, CancellationToken ct)
    {
        // Embedding work happens outside the transaction. Re-check permissions at commit time,
        // so a revoked writer cannot publish the result of a long-running import.
        await using var mutation = doc.FolderId is not null ? await access.BeginMutationAsync(ct) : LibraryMutation.None;
        if (doc.FolderId is { } folder) doc.OwnerId = (await access.LoadAsync(userId, ct)).Require(folder, write: true).OwnerId;
        db.Documents.Add(doc);
        await db.SaveWithTimeoutAsync(options.Value.SaveCommandTimeoutSeconds, ct);
        await mutation.CommitAsync(ct);
    }
}
