using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AgentRag.Api.Controllers;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;

public class WikiEndpointsTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Theory]
    [InlineData("")]
    [InlineData("/status")]
    [InlineData("/runs")]
    [InlineData("/runs/1/events")]
    [InlineData("/pages")]
    [InlineData("/pages/order-checkout")]
    [InlineData("/search?q=order")]
    [InlineData("/graph")]
    [InlineData("/benchmark/questions")]
    [InlineData("/benchmark/runs")]
    [InlineData("/benchmark/estimate")]
    [InlineData("/benchmark/settings")]
    public async Task Get_IsOpenToReaders_AndNotFoundForOthers(string path)
    {
        await using var host = await Host.StartAsync(built: true);

        var allowed = await host.Client(WikiLibrary.Reader).GetAsync(host.Wiki + path);
        var refused = await host.Client(WikiLibrary.Stranger).GetAsync(host.Wiki + path);

        Assert.Equal(HttpStatusCode.OK, allowed.StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, refused.StatusCode);
        Assert.DoesNotContain("Shop", await refused.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Get_Anonymous_IsUnauthorized()
    {
        await using var host = await Host.StartAsync();

        Assert.Equal(HttpStatusCode.Unauthorized, (await host.AnonymousClient().GetAsync("/api/wikis")).StatusCode);
    }

    [Fact]
    public async Task List_ReturnsOnlyReadableWikis()
    {
        await using var host = await Host.StartAsync();

        var visible = await host.Client(WikiLibrary.Reader).GetFromJsonAsync<List<WikiDto>>("/api/wikis", Json);
        var hidden = await host.Client(WikiLibrary.Stranger).GetFromJsonAsync<List<WikiDto>>("/api/wikis", Json);

        Assert.Equal(host.Library.WikiId, Assert.Single(visible!).Id);
        Assert.Empty(hidden!);
    }

    [Fact]
    public async Task Create_ReturnsTheWiki_AndRefusesASecondOneForTheFolder()
    {
        await using var host = await Host.StartAsync();
        var owner = host.Client(WikiLibrary.Owner);
        var request = new CreateWikiRequest(host.Library.HiddenFolderId, "fr", "Use the glossary.");

        var created = await (await owner.PostAsJsonAsync("/api/wikis", request)).Content.ReadFromJsonAsync<WikiDto>(Json);
        var duplicate = await owner.PostAsJsonAsync("/api/wikis", request);

        Assert.Equal((host.Library.HiddenFolderId, "fr", "Use the glossary."), (created!.FolderId, created.Language, created.Guidelines));
        Assert.Equal(HttpStatusCode.Conflict, duplicate.StatusCode);
    }

    [Fact]
    public async Task Update_IsForWriters()
    {
        await using var host = await Host.StartAsync();
        var request = new UpdateWikiRequest("es", "Short pages.");

        var refused = await host.Client(WikiLibrary.Reader).PatchAsJsonAsync(host.Wiki, request);
        var updated = await (await host.Client(WikiLibrary.Writer).PatchAsJsonAsync(host.Wiki, request)).Content.ReadFromJsonAsync<WikiDto>(Json);

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(("es", "Short pages."), (updated!.Language, updated.Guidelines));
    }

    [Fact]
    public async Task Benchmark_WritersManageQuestionsAndRuns_ReadersOnlyRead()
    {
        await using var host = await Host.StartAsync(built: true);
        var (writer, reader) = (host.Client(WikiLibrary.Writer), host.Client(WikiLibrary.Reader));
        var questions = host.Wiki + "/benchmark/questions";
        var runs = host.Wiki + "/benchmark/runs";
        var request = new AddBenchmarkQuestionRequest("When is shipping free?", ["Above 100 euros"], host.Library.SpecId);

        var added = await (await writer.PostAsJsonAsync(questions, request)).Content.ReadFromJsonAsync<WikiBenchmarkQuestionDto>(Json);
        var changed = await (await writer.PatchAsJsonAsync($"{questions}/{added!.Id}", new UpdateBenchmarkQuestionRequest(Text: "Free from?", SourceDocumentId: 0)))
            .Content.ReadFromJsonAsync<WikiBenchmarkQuestionDto>(Json);
        var started = await (await writer.PostAsync(runs, null)).Content.ReadFromJsonAsync<WikiBenchmarkRunDto>(Json);

        Assert.Equal(host.Library.SpecId, added.SourceDocumentId);
        Assert.Equal(("Free from?", (int?)null, true), (changed!.Text, changed.SourceDocumentId, changed.Enabled));
        Assert.Equal("Free from?", Assert.Single((await reader.GetFromJsonAsync<List<WikiBenchmarkQuestionDto>>(questions, Json))!).Text);
        Assert.Equal((WikiRunStatus.Queued, 1), (started!.Status, started.Total));
        Assert.Equal(HttpStatusCode.OK, (await reader.GetAsync($"{runs}/{started.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client(WikiLibrary.Stranger).GetAsync($"{runs}/{started.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostAsJsonAsync(questions, request)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.DeleteAsync($"{questions}/{added.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostAsync(runs, null)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostAsync($"{runs}/{started.Id}/cancel", null)).StatusCode);

        var cancelled = await (await writer.PostAsync($"{runs}/{started.Id}/cancel", null)).Content.ReadFromJsonAsync<WikiBenchmarkRunDto>(Json);
        Assert.Equal(WikiRunStatus.Cancelled, cancelled!.Status);
        Assert.Equal(HttpStatusCode.NoContent, (await writer.DeleteAsync($"{questions}/{added.Id}")).StatusCode);
    }

    [Fact]
    public async Task BenchmarkSettings_AreChangedByWritersOnly()
    {
        await using var host = await Host.StartAsync();
        var (writer, reader) = (host.Client(WikiLibrary.Writer), host.Client(WikiLibrary.Reader));
        var settings = host.Wiki + "/benchmark/settings";

        Assert.False((await reader.GetFromJsonAsync<WikiBenchmarkSettings>(settings, Json))!.AfterRefresh);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PutAsJsonAsync(settings, new WikiBenchmarkSettings(true))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await writer.PutAsJsonAsync(settings, new WikiBenchmarkSettings(true))).StatusCode);
        Assert.True((await reader.GetFromJsonAsync<WikiBenchmarkSettings>(settings, Json))!.AfterRefresh);
        Assert.Equal(HttpStatusCode.Forbidden, (await reader.PostAsync(host.Wiki + "/benchmark/questions/propose", null)).StatusCode);
    }

    [Fact]
    public async Task Delete_IsForTheOwner()
    {
        await using var host = await Host.StartAsync();

        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client(WikiLibrary.Writer).DeleteAsync(host.Wiki)).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await host.Client(WikiLibrary.Owner).DeleteAsync(host.Wiki)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client(WikiLibrary.Owner).GetAsync(host.Wiki)).StatusCode);
    }

    [Fact]
    public async Task Runs_AreStartedOnceAndCancelledByWriters()
    {
        await using var host = await Host.StartAsync();
        var writer = host.Client(WikiLibrary.Writer);
        var runs = host.Wiki + "/runs";

        var refused = await host.Client(WikiLibrary.Reader).PostAsJsonAsync(runs, new StartWikiRunRequest());
        var unknown = await writer.PostAsJsonAsync(runs, new StartWikiRunRequest("everything"));
        var started = await (await writer.PostAsJsonAsync(runs, new StartWikiRunRequest("full"))).Content.ReadFromJsonAsync<WikiRunDto>(Json);
        var second = await writer.PostAsJsonAsync(runs, new StartWikiRunRequest());
        var cancelled = await (await writer.PostAsync($"{runs}/{started!.Id}/cancel", null)).Content.ReadFromJsonAsync<WikiRunDto>(Json);
        var listed = await writer.GetFromJsonAsync<List<WikiRunDto>>(runs, Json);

        Assert.Equal(HttpStatusCode.Forbidden, refused.StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, unknown.StatusCode);
        Assert.Equal((WikiRunModes.Full, WikiRunStatus.Queued), (started.Mode, started.Status));
        Assert.Equal(HttpStatusCode.Conflict, second.StatusCode);
        Assert.Equal(WikiRunStatus.Cancelled, cancelled!.Status);
        Assert.Equal((started.Id, WikiRunStatus.Cancelled), (Assert.Single(listed!).Id, listed![0].Status));
    }

    [Fact]
    public async Task Pages_AreListedReadAndLinked()
    {
        await using var host = await Host.StartAsync(built: true);
        var reader = host.Client(WikiLibrary.Reader);

        var rules = await reader.GetFromJsonAsync<List<WikiPageSummary>>(host.Wiki + "/pages?kind=rule", Json);
        var page = await reader.GetFromJsonAsync<WikiPageDetail>(host.Wiki + "/pages/order-checkout", Json);
        var graph = await reader.GetFromJsonAsync<WikiGraph>(host.Wiki + "/graph?kinds=feature,%20rule", Json);

        Assert.Equal("free-shipping", Assert.Single(rules!).Slug);
        Assert.Equal("Order checkout", page!.Title);
        Assert.Equal(["feature", "rule"], graph!.Nodes.Select(n => n.Kind).Distinct().Order());
        Assert.Equal(HttpStatusCode.NotFound, (await reader.GetAsync(host.Wiki + "/pages/ghost-page")).StatusCode);
    }

    [Fact]
    public async Task Search_ReturnsAtLeastOneHit_AndRefusesEmptyOrLongText()
    {
        await using var host = await Host.StartAsync(built: true);
        var reader = host.Client(WikiLibrary.Reader);

        var hits = await reader.GetFromJsonAsync<List<WikiPageHit>>(host.Wiki + "/search?q=order&top=0", Json);

        Assert.Single(hits!);
        Assert.Equal(HttpStatusCode.BadRequest, (await reader.GetAsync(host.Wiki + "/search?q=%20")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await reader.GetAsync(host.Wiki + "/search?q=" + new string('a', 2001))).StatusCode);
    }

    [Fact]
    public async Task File_ResolvesACitedRepositoryFile_ForReadersOnly()
    {
        await using var host = await Host.StartAsync();
        var url = $"/api/wikis/files?repositoryId={host.Library.RepositoryId}&path={Uri.EscapeDataString(WikiLibrary.OrderServicePath)}";

        var resolved = await host.Client(WikiLibrary.Reader).GetFromJsonAsync<ResolvedDocument>(url, Json);

        Assert.Equal(await host.Library.DocumentIdAsync(WikiLibrary.OrderServicePath), resolved!.DocumentId);
        Assert.Equal(HttpStatusCode.NotFound, (await host.Client(WikiLibrary.Stranger).GetAsync(url)).StatusCode);
    }

    [Fact]
    public async Task RunEvents_FinishedRun_SendsItsStateAndEnds()
    {
        await using var host = await Host.StartAsync(built: true);

        var response = await host.Client(WikiLibrary.Reader).GetAsync(host.Wiki + "/runs/1/events");
        var events = (await response.Content.ReadAsStringAsync()).Split('\n', StringSplitOptions.RemoveEmptyEntries).Select(Event).ToList();

        Assert.Equal("application/x-ndjson", response.Content.Headers.ContentType!.MediaType);
        Assert.Equal(["progress", "completed"], events.Select(e => e.Type));
        Assert.All(events, e => Assert.Equal(WikiRunStatus.Completed, e.Run!.Status));
    }

    [Fact]
    public async Task RunEvents_ActiveRun_SendsEachChangeUntilItEnds()
    {
        await using var host = await Host.StartAsync();
        var runId = await host.QueueRunAsync();
        using var events = await host.OpenEventsAsync(WikiLibrary.Reader, runId);

        var first = Event((await events.ReadLineAsync())!);
        await host.UpdateRunAsync(runId, run => (run.Status, run.Stage) = (WikiRunStatus.Running, "extracting"));
        var second = Event((await host.AdvanceUntilAsync(events.ReadLineAsync()))!);
        await host.UpdateRunAsync(runId, run => (run.Status, run.Stage) = (WikiRunStatus.Completed, "completed"));
        var rest = await host.AdvanceUntilAsync(events.ReadToEndAsync());
        var last = Event(rest.Split('\n', StringSplitOptions.RemoveEmptyEntries)[^1]);

        Assert.Equal(("progress", WikiRunStatus.Queued), (first.Type, first.Run!.Status));
        Assert.Equal(("progress", "extracting"), (second.Type, second.Run!.Stage));
        Assert.Equal(("completed", WikiRunStatus.Completed), (last.Type, last.Run!.Status));
    }

    [Fact]
    public async Task RunEvents_ReaderRemovedFromTheFolder_StopsReceivingProgress()
    {
        await using var host = await Host.StartAsync();
        var runId = await host.QueueRunAsync();
        using var events = await host.OpenEventsAsync(WikiLibrary.Reader, runId);
        await events.ReadLineAsync();

        await using (var db = host.Library.Open())
        {
            db.FolderMembers.Remove(await db.FolderMembers.SingleAsync(m => m.FolderId == host.Library.ParentId && m.UserId == WikiLibrary.Reader));
            await db.SaveChangesAsync();
        }

        // The response has started, so losing access breaks the stream instead of sending a status.
        await Assert.ThrowsAsync<IOException>(() => host.AdvanceUntilAsync(events.ReadToEndAsync()));
    }

    private static WikiRunEvent Event(string line) => JsonSerializer.Deserialize<WikiRunEvent>(line, Json)!;

    private sealed class Host(WebApplication app, WikiLibrary library, FakeTimeProvider clock) : IAsyncDisposable
    {
        public WikiLibrary Library { get; } = library;
        public string Wiki => $"/api/wikis/{Library.WikiId}";

        public HttpClient Client(string user) => app.SignedInClient(user);
        public HttpClient AnonymousClient() => app.GetTestClient();

        public async Task<int> QueueRunAsync()
        {
            await using var db = Library.Open();
            return (await Library.Services(db).Runs.StartAsync(WikiLibrary.Owner, Library.WikiId, null, default)).Id;
        }

        public async Task UpdateRunAsync(int id, Action<WikiRun> change)
        {
            await using var db = Library.Open();
            change(await db.WikiRuns.SingleAsync(r => r.Id == id));
            await db.SaveChangesAsync();
        }

        public async Task<StreamReader> OpenEventsAsync(string user, int runId)
        {
            var response = await Client(user).GetAsync($"{Wiki}/runs/{runId}/events", HttpCompletionOption.ResponseHeadersRead);
            return new(await response.Content.ReadAsStreamAsync());
        }

        /// <summary>Lets the server's one-second waits elapse until the read ends, whenever each wait starts.</summary>
        public async Task<T> AdvanceUntilAsync<T>(Task<T> read)
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            while (!read.IsCompleted)
            {
                limit.Token.ThrowIfCancellationRequested();
                clock.Advance(TimeSpan.FromSeconds(1));
                await Task.WhenAny(read, Task.Delay(5, limit.Token));
            }
            return await read;
        }

        public async ValueTask DisposeAsync()
        {
            await app.DisposeAsync();
            Library.Dispose();
        }

        public static async Task<Host> StartAsync(bool built = false)
        {
            var library = new WikiLibrary();
            if (built) await library.BuildAsync();
            await using (var db = library.Open())
            {
                foreach (var id in new[] { WikiLibrary.Reader, WikiLibrary.Writer, WikiLibrary.Owner }) db.Users.Add(new ApplicationUser { Id = id });
                await db.SaveChangesAsync();
            }
            var clock = new FakeTimeProvider();
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Services.AddAuthentication(IdentityConstants.BearerScheme).AddBearerToken(IdentityConstants.BearerScheme);
            builder.Services.AddAuthorization();
            builder.Services.AddSingleton<TimeProvider>(clock);
            builder.Services.AddScoped<AppDbContext>(_ => library.Open());
            builder.Services.AddLibrary().AddWikiQueries().AddWikiBenchmarks();
            builder.Services.AddSingleton(Microsoft.Extensions.Options.Options.Create(new UsageOptions { Plans = { ["free"] = new() { AiBudgetUsd = 5 } } }));
            builder.Services.AddScoped<QuotaService>();
            builder.Services.AddSingleton<IChatClient>(new BenchmarkChatClient(clock, library.SpecId));
            builder.Services.AddSingleton(library.Queue);
            builder.Services.AddSingleton(library.Embeddings);
            builder.Services.AddControllers(o => o.Filters.Add<LibraryExceptionFilter>()).AddApplicationPart(typeof(WikiController).Assembly);
            var app = builder.Build();
            app.UseAuthentication();
            app.UseAuthorization();
            app.MapControllers();
            await app.StartAsync();
            return new(app, library, clock);
        }
    }
}
