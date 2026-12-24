using AgentRag.Api.Controllers;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;

/// <summary>Builds the services that search, read, add and change documents, on the database of a test.</summary>
internal static class TestServices
{
    public static LibraryAccess Access(AppDbContext db) => new(db);
    public static PassageGrep Grep(AppDbContext db) => new(db, new(db));
    public static PassageSearch Search(AppDbContext db, EmbeddingService? embeddings = null) => new(db, new(db), embeddings!);
    public static DocumentReader Reader(AppDbContext db) => new(db, new(db));
    public static CitedSourceReader CitedSources(AppDbContext db) => new(db, new(db));

    public static DocumentIngestion Ingestion(AppDbContext db, EmbeddingService embeddings, EmbeddingOptions? options = null, DocumentIndexQueue? queue = null) =>
        new(db, new(db), embeddings, Options.Create(options ?? new()), queue ?? new(), NullLogger<DocumentIngestion>.Instance);

    public static DocumentsController Documents(HttpContext context, AppDbContext db, EmbeddingService? embeddings = null, TimeProvider? clock = null,
        DocumentIndexQueue? indexQueue = null, DocumentOcrQueue? ocrQueue = null) =>
        new(new LibraryDocuments(db, new(db), indexQueue ?? new(), ocrQueue ?? new()), new DocumentContent(db, new(db)), Ingestion(db, embeddings!),
            Access(db), NullLogger<DocumentsController>.Instance, clock)
        {
            ControllerContext = new ControllerContext { HttpContext = context }
        };

    public static RagAgentFactory Agents(IChatClient client, AppDbContext db)
    {
        var wikis = new WikiServices(db);
        return new(client, Grep(db), Search(db), Reader(db), Access(db), wikis.Wikis, wikis.Search, wikis.Pages, wikis.Graphs);
    }
}
