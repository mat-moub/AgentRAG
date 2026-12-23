using System.ClientModel;
using System.ClientModel.Primitives;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using AgentRag.Api.Controllers;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using OpenAI;

public class DocumentIndexWorkerTests
{
    private const string Owner = "owner";

    [Fact]
    public async Task IndexAsync_PendingDocument_EmbedsEveryBatchAndBecomesReady()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 5);

        Assert.Equal(DocumentIndexOutcome.Done, await library.Worker.IndexAsync(id, default));

        Assert.Equal([2, 2, 1], library.Generator.BatchSizes);
        var document = await library.DocumentAsync(id);
        Assert.Equal((DocumentIndexing.Ready, 5, (string?)null), (document.IndexingStatus, document.IndexedChunks, document.IndexingError));
    }

    [Fact]
    public async Task IndexAsync_LargeDocument_KeepsOnlyTheCurrentBatchInMemory()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 9);
        var held = new List<int>();
        library.Generator.OnCall = _ =>
        {
            var tracker = library.WorkerDb!.ChangeTracker;
            held.Add(Math.Max(tracker.Entries<KnowledgeDocument>().Single().Entity.Chunks.Count, tracker.Entries<DocumentChunk>().Count()));
            return Task.CompletedTask;
        };

        await library.Worker.IndexAsync(id, default);

        Assert.Equal([2, 2, 2, 2, 1], held);
        Assert.Equal((DocumentIndexing.Ready, 9), ((await library.DocumentAsync(id)).IndexingStatus, (await library.DocumentAsync(id)).IndexedChunks));
    }

    [Fact]
    public async Task IndexAsync_AfterRestart_ResumesFromPassagesAlreadyEmbedded()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 5, indexed: 3);

        await library.Worker.IndexAsync(id, default);

        Assert.Equal([2], library.Generator.BatchSizes);
        Assert.Equal(["passage 3", "passage 4"], library.Generator.Inputs);
        Assert.Equal(DocumentIndexing.Ready, (await library.DocumentAsync(id)).IndexingStatus);
    }

    [Fact]
    public async Task IndexAsync_DocumentNotPending_DoesNothing()
    {
        using var library = new Library();
        var id = await library.AddPendingAsync(passages: 2, status: DocumentIndexing.Failed);

        Assert.Equal(DocumentIndexOutcome.Done, await library.Worker.IndexAsync(id, default));

        Assert.Empty(library.Generator.BatchSizes);
        Assert.Equal(DocumentIndexing.Failed, (await library.DocumentAsync(id)).IndexingStatus);
    }

    [Fact]
    public async Task IndexAsync_FailureAfterFirstBatch_KeepsProgressAndMarksFailed()
    {
        using var library = new Library(batchSize: 2);
        library.Generator.FailAtCall = 2;
        var id = await library.AddPendingAsync(passages: 5);

        Assert.Equal(DocumentIndexOutcome.Failed, await library.Worker.IndexAsync(id, default));

        var document = await library.DocumentAsync(id);
        Assert.Equal((DocumentIndexing.Failed, 2), (document.IndexingStatus, document.IndexedChunks));
        Assert.Equal(DocumentIndexWorker.FailedMessage, document.IndexingError);
    }

    [Fact]
    public async Task IndexAsync_ExhaustedRateLimit_StaysPendingWithWaitingMessage()
    {
        using var handler = new RateLimitedHandler();
        using var library = new Library(generator: RateLimitedGenerator(handler));
        var id = await library.AddPendingAsync(passages: 2);

        Assert.Equal(DocumentIndexOutcome.RateLimited, await library.Worker.IndexAsync(id, default));

        var document = await library.DocumentAsync(id);
        Assert.Equal((DocumentIndexing.Pending, 0), (document.IndexingStatus, document.IndexedChunks));
        Assert.Equal(DocumentIndexWorker.WaitingMessage, document.IndexingError);
        Assert.Equal(1, handler.Calls);
    }

    [Fact]
    public async Task IndexAsync_DocumentDeletedDuringIndexing_StopsQuietly()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 5);
        library.Generator.OnCall = async call =>
        {
            if (call != 1) return;
            await using var db = library.Open();
            db.Documents.Remove(await db.Documents.SingleAsync(d => d.Id == id));
            await db.SaveChangesAsync();
        };

        Assert.Equal(DocumentIndexOutcome.Done, await library.Worker.IndexAsync(id, default));

        Assert.Single(library.Generator.BatchSizes);
        await using var check = library.Open();
        Assert.False(await check.Documents.AnyAsync(d => d.Id == id));
    }

    [Fact]
    public async Task IndexAsync_CancelledByDeletion_StopsWithoutMarkingFailed()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 5);
        library.Generator.OnCall = _ => { library.Queue.Cancel(id); return Task.CompletedTask; };

        Assert.Equal(DocumentIndexOutcome.Done, await library.Worker.IndexAsync(id, default));

        Assert.Equal(DocumentIndexing.Pending, (await library.DocumentAsync(id)).IndexingStatus);
    }

    [Fact]
    public async Task IndexAsync_ApplicationStopping_LeavesDocumentPending()
    {
        using var library = new Library(batchSize: 2);
        var id = await library.AddPendingAsync(passages: 5);
        using var stopping = new CancellationTokenSource();
        library.Generator.OnCall = _ => stopping.CancelAsync();

        Assert.Equal(DocumentIndexOutcome.Stopped, await library.Worker.IndexAsync(id, stopping.Token));

        var document = await library.DocumentAsync(id);
        Assert.Equal((DocumentIndexing.Pending, (string?)null), (document.IndexingStatus, document.IndexingError));
    }

    [Fact]
    public async Task RetryIndexing_FailedDocument_RequeuesAndResumes()
    {
        using var library = new Library(batchSize: 2);
        library.Generator.FailAtCall = 2;
        var id = await library.AddPendingAsync(passages: 5);
        await library.Worker.IndexAsync(id, default);
        library.Generator.FailAtCall = -1;

        await using (var db = library.Open())
        {
            var result = await Controller(db, Owner, library.Queue).RetryIndexing(id, default);
            Assert.Equal((DocumentIndexing.Pending, 2, (string?)null), (result.Value!.IndexingStatus, result.Value.IndexedChunks, result.Value.IndexingError));
        }
        await library.Worker.IndexAsync(id, default);

        Assert.Equal([2, 2, 2, 1], library.Generator.BatchSizes);
        Assert.Equal(DocumentIndexing.Ready, (await library.DocumentAsync(id)).IndexingStatus);
    }

    [Fact]
    public async Task RetryIndexing_DocumentNotFailed_IsRefused()
    {
        using var library = new Library();
        var id = await library.AddPendingAsync(passages: 2);
        await using var db = library.Open();

        var error = await Assert.ThrowsAsync<LibraryException>(() => Controller(db, Owner, library.Queue).RetryIndexing(id, default));

        Assert.Equal(409, error.Status);
    }

    [Fact]
    public async Task RetryIndexing_SomeoneElsesDocument_IsUnavailable()
    {
        using var library = new Library();
        var id = await library.AddPendingAsync(passages: 2, status: DocumentIndexing.Failed);
        await using var db = library.Open();

        var error = await Assert.ThrowsAsync<LibraryException>(() => Controller(db, "stranger", library.Queue).RetryIndexing(id, default));

        Assert.Equal(404, error.Status);
        Assert.Equal(DocumentIndexing.Failed, (await library.DocumentAsync(id)).IndexingStatus);
    }

    [Theory]
    [InlineData(DocumentIndexing.Pending, true, 3, 3)]
    [InlineData(DocumentIndexing.Failed, true, 9, 5)]
    [InlineData(DocumentIndexing.Ready, true, 0, 5)]
    [InlineData(DocumentIndexing.Ready, false, 0, 0)]
    public void DocumentDto_ReportsPassagesSearchableByMeaning(string status, bool indexed, int stored, int expected)
    {
        var document = new KnowledgeDocument { Title = "Guide", OwnerId = Owner, Indexed = indexed, IndexingStatus = status, IndexedChunks = stored };

        var dto = DocumentDto.From(document, chunks: 5, canWrite: true);

        Assert.Equal((status, expected), (dto.IndexingStatus, dto.IndexedChunks));
    }

    private static DocumentsController Controller(AppDbContext db, string user, DocumentIndexQueue queue) => TestServices.Documents(
        new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, user)], "test")) },
        db, indexQueue: queue);

    private static IEmbeddingGenerator<string, Embedding<float>> RateLimitedGenerator(HttpMessageHandler handler) =>
        new OpenAIClient(new ApiKeyCredential("unit-test"), new OpenAIClientOptions
        {
            Endpoint = new Uri("https://test.invalid/v1"),
            Transport = new HttpClientPipelineTransport(new HttpClient(handler)),
            RetryPolicy = new ClientRetryPolicy(0)
        }).GetEmbeddingClient("text-embedding-3-small").AsIEmbeddingGenerator();

    private sealed class RateLimitedHandler : HttpMessageHandler
    {
        public int Calls { get; private set; }
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            var error = JsonSerializer.Serialize(new { error = new { message = "RateLimitReached", code = "RateLimitReached", type = "RateLimitReached" } });
            var response = new HttpResponseMessage(HttpStatusCode.TooManyRequests) { Content = new StringContent(error, Encoding.UTF8, "application/json") };
            response.Headers.TryAddWithoutValidation("retry-after-ms", "1");
            return Task.FromResult(response);
        }
    }

    private sealed class Generator : IEmbeddingGenerator<string, Embedding<float>>
    {
        public List<int> BatchSizes { get; } = [];
        public List<string> Inputs { get; } = [];
        public int FailAtCall { get; set; } = -1;
        public Func<int, Task>? OnCall { get; set; }

        public async Task<GeneratedEmbeddings<Embedding<float>>> GenerateAsync(IEnumerable<string> values, EmbeddingGenerationOptions? options = null, CancellationToken cancellationToken = default)
        {
            var inputs = values.ToArray();
            BatchSizes.Add(inputs.Length);
            Inputs.AddRange(inputs);
            if (OnCall is { } onCall) await onCall(BatchSizes.Count);
            cancellationToken.ThrowIfCancellationRequested();
            if (BatchSizes.Count == FailAtCall) throw new InvalidOperationException("Simulated provider failure");
            return new(inputs.Select(_ => new Embedding<float>(new float[] { 1, 0, 0 })));
        }

        public object? GetService(Type serviceType, object? serviceKey = null) => null;
        public void Dispose() { }
    }

    private sealed class Library : IDisposable
    {
        private readonly string name = Guid.NewGuid().ToString();
        private readonly ServiceProvider provider;
        private readonly IEmbeddingGenerator<string, Embedding<float>> generator;

        public Library(int batchSize = 16, IEmbeddingGenerator<string, Embedding<float>>? generator = null)
        {
            this.generator = generator ?? Generator;
            var services = new ServiceCollection();
            services.AddSingleton(new EmbeddingService(this.generator,
                Options.Create(new EmbeddingOptions { BatchSize = batchSize, MaxRetries = 0 }), NullLogger<EmbeddingService>.Instance));
            services.AddScoped<AppDbContext>(_ => WorkerDb = Open());
            provider = services.BuildServiceProvider();
        }

        public Generator Generator { get; } = new();
        /// <summary>The last context the worker opened.</summary>
        public WikiTestDb? WorkerDb { get; private set; }
        public DocumentIndexQueue Queue { get; } = new();
        public DocumentIndexWorker Worker => new(provider.GetRequiredService<IServiceScopeFactory>(), Queue, NullLogger<DocumentIndexWorker>.Instance);

        public WikiTestDb Open() => new(name);

        public async Task<int> AddPendingAsync(int passages, int indexed = 0, string status = DocumentIndexing.Pending)
        {
            await using var db = Open();
            var document = new KnowledgeDocument
            {
                OwnerId = Owner, Title = "Guide", IndexingStatus = status, IndexedChunks = indexed,
                Chunks = [.. Enumerable.Range(0, passages).Select(i => new DocumentChunk { Index = i, Content = $"passage {i}" })],
            };
            db.Documents.Add(document);
            await db.SaveChangesAsync();
            return document.Id;
        }

        public async Task<KnowledgeDocument> DocumentAsync(int id)
        {
            await using var db = Open();
            return await db.Documents.AsNoTracking().SingleAsync(d => d.Id == id);
        }

        public void Dispose()
        {
            provider.Dispose();
            generator.Dispose();
        }
    }
}
