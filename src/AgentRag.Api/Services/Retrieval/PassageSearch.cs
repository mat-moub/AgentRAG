using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Pgvector;
using Pgvector.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public record SearchResult(string DocumentTitle, string Content, double Score, int DocumentId, int PassageNumber);

/// <summary>Finds the passages closest in meaning to a query, among the documents the user can read.</summary>
public class PassageSearch(AppDbContext db, LibraryAccess access, EmbeddingService embeddings)
{
    // Iterative scans keep the HNSW index returning rows until the access filter is satisfied (pgvector 0.8+).
    internal const string IndexedScan = "SET LOCAL hnsw.iterative_scan = relaxed_order";
    internal const string ExactScan = "SET LOCAL enable_indexscan = off";

    /// <param name="exact">True compares the query with every passage instead of using the approximate HNSW index.</param>
    public async Task<IReadOnlyList<SearchResult>> SearchAsync(string userId, string query, int top = 4, CancellationToken ct = default,
        int? folderId = null, int? documentId = null, bool exact = false)
    {
        if (top <= 0) return [];

        var q = EmbeddingService.ToHalfVector((await embeddings.GenerateAsync([query], ct: ct))[0].Vector);
        var documents = await access.ReadableDocumentsAsync(userId, folderId, documentId, ct);
        // A plain ID list lets PostgreSQL walk the HNSW index and filter as it goes.
        // With the access rules as a subquery it sorts every accessible passage instead.
        var documentIds = await documents.Select(d => d.Id).ToArrayAsync(ct);
        var results = await db.WithLocalSettingAsync(exact ? ExactScan : IndexedScan,
            () => SearchChunks(documentIds, q, top, exact).ToListAsync(ct), ct);
        // A relaxed index scan may return rows slightly out of order.
        return results.OrderByDescending(r => r.Score).ToList();
    }

    internal IQueryable<SearchResult> SearchChunks(int[] documentIds, HalfVector query, int top, bool exact = false) =>
        Rank(db.Chunks.AsNoTracking().Where(c => documentIds.Contains(c.DocumentId)), query, top, exact);

    private static IQueryable<SearchResult> Rank(IQueryable<DocumentChunk> chunks, HalfVector query, int top, bool exact)
    {
        var ranked = chunks.Where(c => c.Embedding != null).OrderBy(c => c.Embedding!.CosineDistance(query));
        // A second sort key would stop PostgreSQL from reading rows straight from the HNSW index.
        if (exact) ranked = ranked.ThenBy(c => c.Id);
        return ranked.Take(top)
            .Select(c => new SearchResult(c.Document!.Title, c.Content, 1 - c.Embedding!.CosineDistance(query),
                c.DocumentId, c.Index + 1));
    }
}
