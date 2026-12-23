using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

/// <summary>Builds the services that search, read and add documents, on the database of a test.</summary>
internal static class TestServices
{
    public static LibraryAccess Access(AppDbContext db) => new(db);
    public static PassageGrep Grep(AppDbContext db) => new(db, new(db));
    public static PassageSearch Search(AppDbContext db, EmbeddingService? embeddings = null) => new(db, new(db), embeddings!);
    public static DocumentReader Reader(AppDbContext db) => new(db, new(db));
    public static CitedSourceReader CitedSources(AppDbContext db) => new(db, new(db));

    public static DocumentIngestion Ingestion(AppDbContext db, EmbeddingService embeddings, EmbeddingOptions? options = null, DocumentIndexQueue? queue = null) =>
        new(db, new(db), embeddings, Options.Create(options ?? new()), queue ?? new(), NullLogger<DocumentIngestion>.Instance);

    public static RagAgentFactory Agents(IChatClient client, AppDbContext db, WikiService? wikis = null) =>
        new(client, Grep(db), Search(db), Reader(db), Access(db), wikis);
}
