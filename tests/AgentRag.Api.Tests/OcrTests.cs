using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;
using AgentRag.Api.Controllers;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;
using UglyToad.PdfPig.Core;
using UglyToad.PdfPig.Fonts.Standard14Fonts;
using UglyToad.PdfPig.Writer;

public class OcrTests
{
    private const string Owner = "owner";
    private static readonly byte[] Png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==");

    [Fact]
    public async Task ReadAsync_MixedPdf_LeavesOnlyPagesWithPictureAndNoTextToOcr()
    {
        using var builder = new PdfDocumentBuilder();
        var font = builder.AddStandard14Font(Standard14Font.Helvetica);
        builder.AddPage(595, 842).AddText("Typed page", 12, new PdfPoint(30, 700), font);
        builder.AddPage(595, 842).AddPng(Png, new PdfRectangle(0, 0, 500, 800));
        builder.AddPage(595, 842);

        var (_, scan) = await new DocumentTextExtractor().ReadAsync(File("mixed.pdf", builder.Build()), ocr: true);

        // The third page is blank: reading it would cost for nothing.
        Assert.Equal([false, true, false], scan!.Pages.Select(p => p is null));
        Assert.Contains("Typed page", scan.Pages[0]);
    }

    [Fact]
    public async Task ReadAsync_TypedPdf_NeedsNoOcr()
    {
        using var builder = new PdfDocumentBuilder();
        builder.AddPage(595, 842).AddText("Typed page", 12, new PdfPoint(30, 700), builder.AddStandard14Font(Standard14Font.Helvetica));

        var (text, scan) = await new DocumentTextExtractor().ReadAsync(File("typed.pdf", builder.Build()), ocr: true);

        Assert.Null(scan);
        Assert.Contains("Typed page", text);
    }

    [Fact]
    public async Task ReadAsync_Image_IsCheckedByContentAndNeedsOcr()
    {
        var extractor = new DocumentTextExtractor();

        Assert.Equal("image/png", (await extractor.ReadAsync(File("photo.jpg", Png), ocr: true)).Scan!.MediaType);
        var fake = await Assert.ThrowsAsync<InvalidDataException>(() => extractor.ReadAsync(File("photo.png", "text"u8.ToArray()), ocr: true));
        Assert.Contains("Unable to read this image", fake.Message);
        var refused = await Assert.ThrowsAsync<InvalidDataException>(() => extractor.ReadAsync(File("photo.png", Png), ocr: false));
        Assert.Contains("OCR", refused.Message);
    }

    [Fact]
    public async Task Client_Pdf_SendsZeroBasedPagesAndReturnsCleanTextInOrder()
    {
        using var handler = new Handler(HttpStatusCode.OK,
            """{"pages":[{"index":4,"markdown":"Fourth","confidence_scores":{"word_confidence_scores":[],"average_page_confidence_score":0.91}},{"index":2,"markdown":"# Second\n![img-0.jpeg](img-0.jpeg)"}],"usage_info":{"pages_processed":2}}""");

        var texts = await Client(handler).ReadAsync([1, 2, 3], ScannedFile.Pdf, [2, 4], default);

        Assert.Equal([new("# Second"), new("Fourth", 0.91)], texts);
        Assert.Equal("Bearer secret", handler.Authorization);
        // Azure answers HTTP 400 to a request without a length.
        Assert.Equal(Encoding.UTF8.GetByteCount(handler.Body!), handler.ContentLength);
        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal("mistral-ocr-4-0", body.RootElement.GetProperty("model").GetString());
        Assert.Equal("page", body.RootElement.GetProperty("confidence_scores_granularity").GetString());
        Assert.Equal([1, 3], body.RootElement.GetProperty("pages").EnumerateArray().Select(p => p.GetInt32()));
        Assert.Equal("data:application/pdf;base64,AQID", body.RootElement.GetProperty("document").GetProperty("document_url").GetString());
    }

    [Fact]
    public async Task Client_Image_SendsImageUrlWithoutPages()
    {
        using var handler = new Handler(HttpStatusCode.OK, """{"pages":[{"index":0,"markdown":"Text"}]}""");

        await Client(handler).ReadAsync([1], "image/png", [1], default);

        using var body = JsonDocument.Parse(handler.Body!);
        Assert.False(body.RootElement.TryGetProperty("pages", out _));
        Assert.Equal("data:image/png;base64,AQ==", body.RootElement.GetProperty("document").GetProperty("image_url").GetString());
    }

    [Fact]
    public async Task Client_Failures_AreTyped()
    {
        using var busy = new Handler(HttpStatusCode.TooManyRequests, "", retryAfter: "90");
        Assert.Equal(TimeSpan.FromSeconds(90), (await Assert.ThrowsAsync<OcrBusyException>(() => Client(busy).ReadAsync([1], "image/png", [1], default))).RetryAfter);
        using var refused = new Handler(HttpStatusCode.UnprocessableEntity, "the document");
        Assert.DoesNotContain("the document", (await Assert.ThrowsAsync<OcrException>(() => Client(refused).ReadAsync([1], "image/png", [1], default))).Message);
        using var partial = new Handler(HttpStatusCode.OK, """{"pages":[]}""");
        await Assert.ThrowsAsync<OcrException>(() => Client(partial).ReadAsync([1], "image/png", [1], default));
    }

    [Fact]
    public async Task Worker_ReadsMissingPagesInBatches_ThenDeletesFileAndQueuesIndexing()
    {
        using var library = new Library();
        var id = await library.AddAsync([null, "Typed page", null, null]);

        await library.Worker.ReadAsync(id, default);

        Assert.Equal(["1,3", "4"], library.Ocr.Calls);
        await using var db = library.Open();
        var document = await db.Documents.Include(d => d.Text).Include(d => d.Chunks).SingleAsync();
        Assert.Equal((DocumentIndexing.Pending, 3, (string?)null), (document.IndexingStatus, document.OcrPagesRead, document.IndexingError));
        Assert.Equal("page 1\n\nTyped page\n\npage 3\n\npage 4", document.Text!.Content);
        Assert.Equal(1, Assert.Single(document.Chunks).Page);
        Assert.False(await db.DocumentScans.AnyAsync());
        Assert.False(await db.DocumentScanPages.AnyAsync());
        // Three pages at 4 dollars a thousand, charged to the person who added the file.
        Assert.Equal(0.012m, await db.AiUsage.Where(u => u.UserId == Owner && u.Feature == AiFeatures.Ocr).SumAsync(u => u.CostUsd));
    }

    [Fact]
    public async Task Worker_FailureThenRetry_ReadsOnlyTheRemainingPages()
    {
        using var library = new Library();
        var id = await library.AddAsync([null, null, null]);
        library.Ocr.FailFrom = 3;
        await library.Worker.ReadAsync(id, default);
        Assert.Equal((DocumentIndexing.Failed, 2), await library.StateAsync());

        library.Ocr.FailFrom = null;
        await using (var db = library.Open()) await Controller(db, library).RetryIndexing(id, default);
        await library.Worker.ReadAsync(id, default);

        Assert.Equal(["1,2", "3", "3"], library.Ocr.Calls);
        Assert.Equal((DocumentIndexing.Pending, 3), await library.StateAsync());
    }

    [Fact]
    public async Task Worker_BusyService_WaitsAndLetsOtherDocumentsPass()
    {
        using var library = new Library();
        var first = await library.AddAsync([null]);
        var second = await library.AddAsync([null]);
        library.Ocr.Busy = true;

        await library.Worker.ReadAsync(first, default);

        Assert.Equal(second, await library.Worker.NextAsync(default));
        library.Clock.Advance(TimeSpan.FromMinutes(2));
        Assert.Equal(first, await library.Worker.NextAsync(default));
    }

    [Fact]
    public async Task Worker_SpentBudget_PausesWithoutCallingTheModel()
    {
        using var library = new Library(budget: 0);
        var id = await library.AddAsync([null]);

        await library.Worker.ReadAsync(id, default);

        Assert.Empty(library.Ocr.Calls);
        await using var db = library.Open();
        var document = await db.Documents.AsNoTracking().SingleAsync();
        Assert.Equal((DocumentIndexing.Reading, DocumentOcrWorker.BudgetMessage), (document.IndexingStatus, document.IndexingError));
        Assert.Null(await library.Worker.NextAsync(default));
        library.Clock.Advance(DocumentOcrWorker.BudgetPause);
        Assert.Equal(id, await library.Worker.NextAsync(default));
    }

    [Fact]
    public async Task Worker_PagesWithoutText_AreListedAndAnEmptyScanFails()
    {
        using var library = new Library();
        var id = await library.AddAsync([null, null]);
        library.Ocr.Blank = [1, 2];

        await library.Worker.ReadAsync(id, default);

        await using var db = library.Open();
        var document = await db.Documents.AsNoTracking().SingleAsync();
        Assert.Equal((DocumentIndexing.Failed, DocumentOcrWorker.EmptyMessage), (document.IndexingStatus, document.IndexingError));
        Assert.Equal([1, 2], document.UnreadablePages!);
        Assert.Equal(409, (await Assert.ThrowsAsync<LibraryException>(() => Controller(db, library).RetryIndexing(id, default))).Status);
    }

    [Theory]
    [InlineData("", "https://ocr.test/openai/v1", "shared")]
    [InlineData("own", "https://ocr.test/openai/v1", "own")]
    [InlineData("", "https://api.openai.com/v1", "")]
    [InlineData("", "http://ocr.test/openai/v1", "")]
    public void ShareKey_UsesTheModelKeyOnTheSameResourceOnly(string own, string modelEndpoint, string expected)
    {
        var options = Settings();
        options.ApiKey = own;

        options.ShareKey(new Uri(modelEndpoint), "shared");

        Assert.Equal((expected, expected.Length > 0), (options.ApiKey, options.Available));
    }

    [Fact]
    public void Assemble_LongPages_GivesEachPassageThePageItStartsOn()
    {
        var (text, passages) = ScannedDocuments.Assemble([(1, new string('a', 1000), false), (2, " ", true), (3, new string('b', 1000), true)]);

        Assert.Equal(2002, text.Length);
        // Passages start at 0, 700 and 1400; the third page starts at 1002.
        Assert.Equal([1, 1, 3], passages.Select(p => p.Page!.Value));
        // The second passage starts on the good first page and runs into the doubtful third one.
        Assert.Equal([false, true, true], passages.Select(p => p.Doubtful));
    }

    [Theory]
    [InlineData("Montant total 450 euros", 0.99, PageQuality.Good)]
    [InlineData("Montant total 450 euros", null, PageQuality.Good)]
    [InlineData("Montant total 450 euros", 0.90, PageQuality.Doubtful)]
    [InlineData("Montant total 450 euros", 0.70, PageQuality.Unreadable)]
    [InlineData(" ", 0.99, PageQuality.Unreadable)]
    public void Judge_FollowsTheScore(string text, double? confidence, PageQuality expected) =>
        Assert.Equal(expected, ScanQuality.Judge(new(text, confidence), Settings()));

    [Fact]
    public void Judge_RepeatedText_IsRejectedOnlyWhenTheScoreIsUnsureToo()
    {
        // The model wrote this kind of text, with a score of 0.96, for a page it could not read.
        var invented = string.Concat(Enumerable.Repeat("1. ", 500));

        Assert.Equal(PageQuality.Doubtful, ScanQuality.Judge(new(invented, 0.96), Settings()));
        Assert.Equal(PageQuality.Unreadable, ScanQuality.Judge(new(invented, 0.92), Settings()));
        var table = string.Join('\n', Enumerable.Range(0, 40).Select(i => $"| {(i * 7919) % 10007} | {(i * 104729) % 9973},{(i * 31) % 100:00} |"));
        Assert.Equal(PageQuality.Good, ScanQuality.Judge(new(table, 0.98), Settings()));
    }

    [Fact]
    public async Task Worker_PoorPages_AreLeftOutOrMarked()
    {
        using var library = new Library();
        var id = await library.AddAsync([null, null, null]);
        library.Ocr.Confidence = new() { [1] = 0.99, [2] = 0.5, [3] = 0.9 };

        await library.Worker.ReadAsync(id, default);

        await using var db = library.Open();
        var document = await db.Documents.Include(d => d.Text).Include(d => d.Chunks).AsNoTracking().SingleAsync();
        Assert.Equal("page 1\n\npage 3", document.Text!.Content);
        Assert.Equal([2], document.UnreadablePages!);
        Assert.Equal([3], document.DoubtfulPages!);
        Assert.True(Assert.Single(document.Chunks).Doubtful);
    }

    [Fact]
    public async Task Upload_Scan_SavesFileForReading_AndRefusesFoldersWithoutWriteAccess()
    {
        using var library = new Library();
        await using var db = library.Open();
        db.Folders.Add(new KnowledgeFolder { Id = 9, Name = "Private", OwnerId = "someone-else" });
        await db.SaveChangesAsync();
        var controller = Controller(db, library);

        await controller.Upload(File("photo.png", Png), null, new DocumentTextExtractor(), default, scans: library.Scans(db));

        controller.Response.Body.Position = 0;
        var answer = await new StreamReader(controller.Response.Body).ReadToEndAsync();
        Assert.Contains("\"indexingStatus\":\"reading\"", answer);
        Assert.Equal(("photo", Owner, 1), await db.Documents.Select(d => new ValueTuple<string, string, int>(d.Title, d.OwnerId, d.OcrPages)).SingleAsync());
        await Assert.ThrowsAsync<LibraryException>(() =>
            Controller(db, library).Upload(File("photo.png", Png), null, new DocumentTextExtractor(), default, folderId: 9, scans: library.Scans(db)));
        Assert.Equal(1, await db.Documents.CountAsync());
    }

    private static FormFile File(string name, byte[] content) => new(new MemoryStream(content), 0, content.Length, "file", name);

    private static MistralOcrClient Client(Handler handler) => new(new HttpClient(handler), Options.Create(Settings()));

    private static OcrOptions Settings() => new() { Endpoint = "https://ocr.test/ocr?api-version=1", ApiKey = "secret", Model = "mistral-ocr-4-0", PagesPerRequest = 2 };

    private static DocumentsController Controller(AppDbContext db, Library library) =>
        new(db, TestServices.Access(db), null!, NullLogger<DocumentsController>.Instance, ocrQueue: library.Queue)
        {
            ControllerContext = new ControllerContext
            {
                HttpContext = new DefaultHttpContext
                {
                    User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, Owner)], "test")),
                    Response = { Body = new MemoryStream() },
                },
            },
        };

    private sealed class Handler(HttpStatusCode status, string answer, string? retryAfter = null) : HttpMessageHandler
    {
        public string? Body { get; private set; }
        public string? Authorization { get; private set; }
        public long? ContentLength { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            // Taken before the body is read, which would compute it.
            ContentLength = request.Content!.Headers.ContentLength;
            Body = await request.Content.ReadAsStringAsync(cancellationToken);
            Authorization = request.Headers.Authorization?.ToString();
            var response = new HttpResponseMessage(status) { Content = new StringContent(answer, Encoding.UTF8, "application/json") };
            if (retryAfter is not null) response.Headers.TryAddWithoutValidation("Retry-After", retryAfter);
            return response;
        }
    }

    private sealed class FakeOcr : IOcrClient
    {
        public List<string> Calls { get; } = [];
        public int? FailFrom { get; set; }
        public bool Busy { get; set; }
        public int[] Blank { get; set; } = [];
        public Dictionary<int, double> Confidence { get; set; } = [];

        public Task<IReadOnlyList<RecognisedPage>> ReadAsync(byte[] content, string mediaType, IReadOnlyList<int> pages, CancellationToken ct)
        {
            Calls.Add(string.Join(',', pages));
            if (Busy) throw new OcrBusyException(TimeSpan.FromMinutes(1));
            if (pages.Any(p => p >= FailFrom)) throw new OcrException("Refused");
            return Task.FromResult<IReadOnlyList<RecognisedPage>>(
                [.. pages.Select(p => new RecognisedPage(Blank.Contains(p) ? "" : $"page {p}", Confidence.TryGetValue(p, out var c) ? c : null))]);
        }
    }

    private sealed class Library : IDisposable
    {
        private readonly string name = Guid.NewGuid().ToString();
        private readonly ServiceProvider provider;
        private readonly IOptions<OcrOptions> settings = Options.Create(Settings());

        public Library(decimal budget = 5)
        {
            var usage = Options.Create(new UsageOptions
            {
                Plans = { ["free"] = new UsagePlan { AiBudgetUsd = budget } },
                Pricing = { ["mistral-ocr-4-0"] = new ModelPrice { PerThousandPages = 4 } },
            });
            var services = new ServiceCollection();
            services.AddScoped<AppDbContext>(_ => Open());
            services.AddScoped(s => new QuotaService(s.GetRequiredService<AppDbContext>(), usage, Clock));
            provider = services.BuildServiceProvider();
            var scopes = provider.GetRequiredService<IServiceScopeFactory>();
            Worker = new(scopes, Queue, new DocumentIndexQueue(), Ocr,
                new AiUsageRecorder(scopes, usage, NullLogger<AiUsageRecorder>.Instance, Clock), settings, NullLogger<DocumentOcrWorker>.Instance, Clock);
            using var db = Open();
            db.Users.Add(new ApplicationUser { Id = Owner, Email = "owner@example.test" });
            db.SaveChanges();
        }

        public FakeTimeProvider Clock { get; } = new(new DateTimeOffset(2026, 12, 21, 12, 0, 0, TimeSpan.Zero));
        public FakeOcr Ocr { get; } = new();
        public DocumentOcrQueue Queue { get; } = new();
        public DocumentOcrWorker Worker { get; }

        public WikiTestDb Open() => new(name);
        public ScannedDocuments Scans(AppDbContext db) => new(db, new LibraryAccess(db), Queue, settings);

        public async Task<int> AddAsync(string?[] pages)
        {
            await using var db = Open();
            return (await Scans(db).AddAsync(Owner, "Scan", new ScannedFile([1], ScannedFile.Pdf, pages), null, true, default)).Id;
        }

        public async Task<(string Status, int Read)> StateAsync()
        {
            await using var db = Open();
            var document = await db.Documents.AsNoTracking().SingleAsync();
            return (document.IndexingStatus, document.OcrPagesRead);
        }

        public void Dispose()
        {
            Worker.Dispose();
            provider.Dispose();
        }
    }
}
