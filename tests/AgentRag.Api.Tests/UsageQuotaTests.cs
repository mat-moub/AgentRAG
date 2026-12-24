using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

public class UsageQuotaTests
{
    private static readonly DateTime Start = new(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc);

    private static UsageOptions Options() => new()
    {
        AdminEmails = ["boss@example.test"],
        Plans = new(StringComparer.OrdinalIgnoreCase)
        {
            ["free"] = new() { AiBudgetUsd = 5, MaxWikis = 5, WikiRefreshesPerWeek = 1 },
            ["pro"] = new() { AiBudgetUsd = 50, MaxWikis = 20, WikiRefreshesPerWeek = 7 },
        },
        Pricing = new(StringComparer.OrdinalIgnoreCase)
        {
            ["gpt-6-luna"] = new() { InputPerMillion = 0.10m, CachedInputPerMillion = 0.01m, OutputPerMillion = 0.50m },
            ["text-embedding-3-small"] = new() { InputPerMillion = 0.02m },
        },
    };

    /// <summary>An in-memory library with users, a clock and the usage services.</summary>
    private sealed class Usage : IDisposable
    {
        private readonly string name = Guid.NewGuid().ToString();
        private readonly ServiceProvider provider;

        public Usage(params (string Id, string Type)[] users)
        {
            Clock.SetUtcNow(Start);
            var services = new ServiceCollection();
            services.AddLogging();
            services.AddSingleton<IOptions<UsageOptions>>(Microsoft.Extensions.Options.Options.Create(UsageOptions));
            services.AddSingleton<TimeProvider>(Clock);
            services.AddScoped<AppDbContext>(_ => new WikiTestDb(name));
            services.AddScoped<QuotaService>();
            services.AddSingleton<AiUsageRecorder>();
            provider = services.BuildServiceProvider();
            using var db = Open();
            foreach (var (id, type) in users.Length > 0 ? users : [("alice", AccountTypes.Standard)])
                db.Users.Add(new ApplicationUser { Id = id, Email = $"{id}@example.test", NormalizedEmail = $"{id}@example.test".ToUpperInvariant(), AccountType = type });
            db.SaveChanges();
        }

        public FakeTimeProvider Clock { get; } = new();
        public UsageOptions UsageOptions { get; } = Options();
        public AiUsageRecorder Recorder => provider.GetRequiredService<AiUsageRecorder>();
        public WikiTestDb Open() => new(name);
        public QuotaService Quotas(AppDbContext db) => new(db, Microsoft.Extensions.Options.Options.Create(UsageOptions), Clock);

        public async Task SpendAsync(string user, decimal cost, string feature = AiFeatures.Ask, int daysAgo = 0)
        {
            await using var db = Open();
            db.AiUsage.Add(new AiUsageEntry { UserId = user, Feature = feature, Model = "gpt-6-luna", CostUsd = cost, CreatedUtc = Clock.GetUtcNow().UtcDateTime.AddDays(-daysAgo) });
            await db.SaveChangesAsync();
        }

        public void Dispose() => provider.Dispose();
    }

    [Fact]
    public void Cost_BillsCachedInputAtTheCachedPrice()
    {
        var luna = Options().Pricing["gpt-6-luna"];

        // 800k fresh input × 0.10 + 200k cached × 0.01 + 100k output × 0.50, per million.
        Assert.Equal(0.132m, AiPricing.Cost(luna, 1_000_000, 200_000, 100_000));
        Assert.Equal(0.02m, AiPricing.Cost(Options().Pricing["text-embedding-3-small"], 1_000_000, 0, 0));
    }

    [Fact]
    public void Find_MatchesADatedVersionOfAConfiguredModel()
    {
        var pricing = Options().Pricing;

        Assert.Same(pricing["gpt-6-luna"], AiPricing.Find(pricing, "GPT-6-LUNA-2026-11-01"));
        Assert.Null(AiPricing.Find(pricing, "gpt-7"));
    }

    [Fact]
    public void Validate_RequiresAPriceForEveryConfiguredModelAndTheFreePlan()
    {
        var options = Options();
        Assert.Null(options.Validate(["gpt-6-luna", "text-embedding-3-small", null, ""]));
        Assert.Contains("gpt-7", options.Validate(["gpt-6-luna", "gpt-7"]));

        options.Plans.Remove("free");
        Assert.Contains("free", options.Validate([]));
    }

    [Fact]
    public async Task Budget_CountsAskAndWikiSpendingOfTheRollingWindowOnly()
    {
        using var usage = new Usage();
        await usage.SpendAsync("alice", 2.50m);
        await usage.SpendAsync("alice", 2.49m, AiFeatures.Wiki);
        await usage.SpendAsync("alice", 100m, AiFeatures.Indexing);
        await usage.SpendAsync("alice", 100m, AiFeatures.Search);
        await usage.SpendAsync("alice", 100m, daysAgo: 31);
        await using var db = usage.Open();
        var quotas = usage.Quotas(db);

        await quotas.EnsureAiBudgetAsync("alice", default);
        Assert.Equal(4.99m, await quotas.SpentAsync("alice", default));

        await usage.SpendAsync("alice", 0.01m);
        var error = await Assert.ThrowsAsync<LibraryException>(() => quotas.EnsureAiBudgetAsync("alice", default));
        Assert.Equal((402, LibraryException.AiBudgetExhausted), (error.Status, error.Code));

        // Spending frees up as it leaves the window.
        usage.Clock.Advance(TimeSpan.FromDays(31));
        await quotas.EnsureAiBudgetAsync("alice", default);
    }

    [Fact]
    public async Task Budget_FollowsTheAdminOverrideThenThePlan()
    {
        using var usage = new Usage();
        await usage.SpendAsync("alice", 6m);
        await using var db = usage.Open();
        var quotas = usage.Quotas(db);
        await Assert.ThrowsAsync<LibraryException>(() => quotas.EnsureAiBudgetAsync("alice", default));

        var alice = await db.Users.SingleAsync(u => u.Id == "alice");
        alice.Plan = "pro";
        await db.SaveChangesAsync();
        await quotas.EnsureAiBudgetAsync("alice", default);

        alice.AiBudgetUsdOverride = 1;
        await db.SaveChangesAsync();
        Assert.Equal(1m, (await quotas.GetEntitlementsAsync("alice", default)).AiBudgetUsd);
        await Assert.ThrowsAsync<LibraryException>(() => quotas.EnsureAiBudgetAsync("alice", default));
    }

    [Fact]
    public async Task TestAndAdminAccounts_HaveNoQuota()
    {
        using var usage = new Usage(("tester", AccountTypes.Test), ("admin", AccountTypes.Admin), ("boss", AccountTypes.Standard));
        foreach (var user in new[] { "tester", "admin", "boss" }) await usage.SpendAsync(user, 1000m);
        await using var db = usage.Open();
        var quotas = usage.Quotas(db);

        foreach (var user in new[] { "tester", "admin", "boss" })
        {
            await quotas.EnsureAiBudgetAsync(user, default);
            await quotas.EnsureCanCreateWikiAsync(user, default);
            Assert.True((await quotas.GetEntitlementsAsync(user, default)).Unlimited);
        }
        // An address of Usage:AdminEmails is an admin whatever its stored type.
        Assert.True((await quotas.GetEntitlementsAsync("boss", default)).IsAdmin);
        Assert.False((await quotas.GetEntitlementsAsync("tester", default)).IsAdmin);
        await Assert.ThrowsAsync<LibraryException>(() => quotas.RequireAdminAsync("tester", default));
    }

    [Fact]
    public async Task CreateWiki_RefusesTheSixthWikiUntilOneIsDeleted()
    {
        using var usage = new Usage();
        await using var db = usage.Open();
        var folders = Enumerable.Range(1, 6).Select(i => new KnowledgeFolder { Name = $"Folder {i}", OwnerId = "alice" }).ToList();
        db.Folders.AddRange(folders);
        await db.SaveChangesAsync();
        var wikis = new WikiServices(db, quotas: usage.Quotas(db));
        var created = new List<WikiDto>();
        foreach (var folder in folders.Take(5)) created.Add(await wikis.Wikis.CreateAsync("alice", folder.Id, null, null, default));
        Assert.All(created, w => Assert.Equal("alice", db.Wikis.Single(x => x.Id == w.Id).CreatedById));

        var error = await Assert.ThrowsAsync<LibraryException>(() => wikis.Wikis.CreateAsync("alice", folders[5].Id, null, null, default));
        Assert.Equal((403, LibraryException.WikiLimitReached), (error.Status, error.Code));

        await wikis.Wikis.DeleteAsync("alice", created[0].Id, default);
        await wikis.Wikis.CreateAsync("alice", folders[5].Id, null, null, default);
    }

    private static async Task<(WikiServices Wikis, int WikiId)> WikiAsync(Usage usage, AppDbContext db)
    {
        var folder = new KnowledgeFolder { Name = "Shop", OwnerId = "alice" };
        db.Folders.Add(folder);
        await db.SaveChangesAsync();
        var wikis = new WikiServices(db, quotas: usage.Quotas(db));
        return (wikis, (await wikis.Wikis.CreateAsync("alice", folder.Id, null, null, default)).Id);
    }

    private static async Task FinishAsync(AppDbContext db, int runId, string status = WikiRunStatus.Completed)
    {
        var run = await db.WikiRuns.SingleAsync(r => r.Id == runId);
        run.Status = status;
        await db.SaveChangesAsync();
    }

    [Fact]
    public async Task Refresh_FirstBuildIsFreeThenOncePerWeek()
    {
        using var usage = new Usage();
        await using var db = usage.Open();
        var (wikis, wikiId) = await WikiAsync(usage, db);

        // The first build and its retries after a failure do not count.
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, null, default)).Id, WikiRunStatus.Failed);
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, "full", default)).Id);
        Assert.Null((await wikis.Wikis.GetAsync("alice", wikiId, default)).NextRefreshUtc);

        usage.Clock.Advance(TimeSpan.FromHours(1));
        var refreshed = usage.Clock.GetUtcNow().UtcDateTime;
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, null, default)).Id);

        var error = await Assert.ThrowsAsync<LibraryException>(() => wikis.Runs.StartAsync("alice", wikiId, null, default));
        Assert.Equal((429, LibraryException.WikiRefreshLimit, refreshed.AddDays(7)), (error.Status, error.Code, error.RetryAfterUtc));
        Assert.Equal(refreshed.AddDays(7), (await wikis.Wikis.GetAsync("alice", wikiId, default)).NextRefreshUtc);
        // A lint run calls no model and is always allowed.
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, "lint", default)).Id);

        usage.Clock.Advance(TimeSpan.FromDays(7));
        await wikis.Runs.StartAsync("alice", wikiId, null, default);
    }

    [Fact]
    public async Task Refresh_FailedRefreshDoesNotCountAndAdminsAreNotLimited()
    {
        using var usage = new Usage(("alice", AccountTypes.Standard), ("admin", AccountTypes.Admin));
        await using var db = usage.Open();
        var (wikis, wikiId) = await WikiAsync(usage, db);
        db.FolderMembers.Add(new FolderMember { FolderId = db.Wikis.Single().FolderId, UserId = "admin", Role = "write" });
        await db.SaveChangesAsync();
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, null, default)).Id);

        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, null, default)).Id, WikiRunStatus.Failed);
        await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, null, default)).Id);
        await Assert.ThrowsAsync<LibraryException>(() => wikis.Runs.StartAsync("alice", wikiId, null, default));

        await FinishAsync(db, (await wikis.Runs.StartAsync("admin", wikiId, null, default)).Id);
    }

    [Fact]
    public async Task Refresh_AdminAddressFromTheEnvironment_RebuildsAsOftenAsNeeded()
    {
        // Usage__AdminEmails__0=Alice@Example.test, as the environment gives it to the configuration.
        var configuration = new ConfigurationBuilder().AddInMemoryCollection([new("Usage:AdminEmails:0", "Alice@Example.test")]).Build();
        using var usage = new Usage();
        usage.UsageOptions.AdminEmails = configuration.GetSection("Usage").Get<UsageOptions>()!.AdminEmails;
        await usage.SpendAsync("alice", 1000m);
        await using var db = usage.Open();
        var (wikis, wikiId) = await WikiAsync(usage, db);

        for (var i = 0; i < 4; i++) await FinishAsync(db, (await wikis.Runs.StartAsync("alice", wikiId, "full", default)).Id);

        Assert.Null((await wikis.Wikis.GetAsync("alice", wikiId, default)).NextRefreshUtc);
    }

    [Fact]
    public async Task Refresh_IsRefusedWhenTheBudgetIsSpent()
    {
        using var usage = new Usage();
        await using var db = usage.Open();
        var (wikis, wikiId) = await WikiAsync(usage, db);
        await usage.SpendAsync("alice", 5m, AiFeatures.Wiki);

        var error = await Assert.ThrowsAsync<LibraryException>(() => wikis.Runs.StartAsync("alice", wikiId, null, default));
        Assert.Equal(LibraryException.AiBudgetExhausted, error.Code);
        Assert.Empty(db.WikiRuns);
    }

    [Fact]
    public async Task Summary_ReportsSpendingByFeatureAndWikis()
    {
        using var usage = new Usage();
        await usage.SpendAsync("alice", 1m);
        await usage.SpendAsync("alice", 0.5m, AiFeatures.Wiki);
        await usage.SpendAsync("alice", 0.25m, AiFeatures.Indexing);
        await using var db = usage.Open();
        await WikiAsync(usage, db);

        var summary = await usage.Quotas(db).SummaryAsync("alice", default);

        Assert.Equal((AccountTypes.Standard, "free", false), (summary.AccountType, summary.Plan, summary.Unlimited));
        Assert.Equal((5m, 1.5m, 3.5m, 30), (summary.Ai.BudgetUsd, summary.Ai.SpentUsd, summary.Ai.RemainingUsd, summary.Ai.WindowDays));
        Assert.Equal([AiFeatures.Ask, AiFeatures.Wiki, AiFeatures.Indexing], summary.Ai.ByFeature.Select(f => f.Feature));
        Assert.Equal((1, 5), (summary.Wikis.Used, summary.Wikis.Max));
    }

    private sealed class UsageChatClient(UsageDetails usage) : IChatClient
    {
        public int Calls { get; private set; }

        public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default)
        {
            Calls++;
            return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, "ok")) { Usage = usage, ModelId = "gpt-6-luna-2026-11-01" });
        }

        public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
            [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken cancellationToken = default)
        {
            Calls++;
            await Task.Yield();
            yield return new ChatResponseUpdate(ChatRole.Assistant, "o");
            yield return new ChatResponseUpdate(ChatRole.Assistant, [new UsageContent(usage)]);
        }

        public object? GetService(Type serviceType, object? serviceKey = null) =>
            serviceType == typeof(ChatClientMetadata) ? new ChatClientMetadata("test", null, "gpt-6-luna") : null;

        public void Dispose() { }
    }

    [Fact]
    public async Task MeteredChatClient_LogsEveryCallForTheCurrentScope()
    {
        using var usage = new Usage();
        var inner = new UsageChatClient(new UsageDetails { InputTokenCount = 1_000_000, CachedInputTokenCount = 200_000, OutputTokenCount = 100_000 });
        using var client = new MeteredChatClient(inner, usage.Recorder);

        using (AiUsageScope.Begin(new("alice", AiFeatures.Wiki, WikiRunId: 7, Enforce: true)))
            await client.GetResponseAsync("question");
        using (AiUsageScope.Begin(new("alice", AiFeatures.Ask, Enforce: true)))
            await foreach (var _ in client.GetStreamingResponseAsync("question")) { }
        // A call outside any scope is still logged, for no one.
        await client.GetResponseAsync("question");

        await using var db = usage.Open();
        var entries = await db.AiUsage.OrderBy(e => e.Id).ToListAsync();
        Assert.Equal(3, entries.Count);
        Assert.Equal(("alice", AiFeatures.Wiki, 7, "gpt-6-luna-2026-11-01", 0.132m), (entries[0].UserId, entries[0].Feature, entries[0].WikiRunId, entries[0].Model, entries[0].CostUsd));
        Assert.Equal((200_000L, 100_000L), (entries[0].CachedInputTokens, entries[0].OutputTokens));
        Assert.Equal(("alice", AiFeatures.Ask, "gpt-6-luna", 0.132m), (entries[1].UserId, entries[1].Feature, entries[1].Model, entries[1].CostUsd));
        Assert.Equal(((string?)null, AiFeatures.Search), (entries[2].UserId, entries[2].Feature));
        Assert.Equal(Start, entries[0].CreatedUtc);
    }

    [Fact]
    public async Task MeteredChatClient_RefusesTheCallOnceTheBudgetIsSpent()
    {
        using var usage = new Usage();
        await usage.SpendAsync("alice", 5m);
        var inner = new UsageChatClient(new UsageDetails { InputTokenCount = 10 });
        using var client = new MeteredChatClient(inner, usage.Recorder);

        using (AiUsageScope.Begin(new("alice", AiFeatures.Ask, Enforce: true)))
        {
            var error = await Assert.ThrowsAsync<LibraryException>(() => client.GetResponseAsync("question"));
            Assert.Equal(LibraryException.AiBudgetExhausted, error.Code);
            await Assert.ThrowsAsync<LibraryException>(async () => { await foreach (var _ in client.GetStreamingResponseAsync("question")) { } });
        }
        // Indexing is logged but never refused.
        using (AiUsageScope.Begin(new("alice", AiFeatures.Indexing)))
            await client.GetResponseAsync("question");

        Assert.Equal(1, inner.Calls);
    }

    [Fact]
    public async Task MeteredEmbeddingGenerator_LogsTheTokensOfEachBatch()
    {
        using var usage = new Usage();
        using var generator = new MeteredEmbeddingGenerator(new UsageEmbeddingGenerator(), usage.Recorder);

        using (AiUsageScope.Begin(new("alice", AiFeatures.Indexing)))
            await generator.GenerateAsync(["one", "two"]);

        await using var db = usage.Open();
        var entry = await db.AiUsage.SingleAsync();
        Assert.Equal(("alice", AiFeatures.Indexing, "text-embedding-3-small", 500_000L, 0.01m),
            (entry.UserId, entry.Feature, entry.Model, entry.InputTokens, entry.CostUsd));
    }

    private sealed class UsageEmbeddingGenerator : IEmbeddingGenerator<string, Embedding<float>>
    {
        public Task<GeneratedEmbeddings<Embedding<float>>> GenerateAsync(IEnumerable<string> values, EmbeddingGenerationOptions? options = null, CancellationToken cancellationToken = default) =>
            Task.FromResult(new GeneratedEmbeddings<Embedding<float>>(values.Select(_ => new Embedding<float>(new float[] { 1, 0 }) { ModelId = "text-embedding-3-small" }))
            {
                Usage = new UsageDetails { InputTokenCount = 500_000 },
            });

        public object? GetService(Type serviceType, object? serviceKey = null) => null;
        public void Dispose() { }
    }

    [Fact]
    public async Task WikiRun_ChargesItsRequesterAndFailsWhenTheBudgetRunsOut()
    {
        using var library = new WikiLibrary();
        AiUsageScope? seen = null;
        library.Model.OnExtract = _ =>
        {
            seen = AiUsageScope.Current;
            throw new LibraryException(402, "Your AI budget is used up for now. It frees up as older spending leaves the rolling window; an administrator can also add credit.",
                LibraryException.AiBudgetExhausted);
        };
        int runId;
        await using (var db = library.Open()) runId = (await library.Services(db).Runs.StartAsync(WikiLibrary.Writer, library.WikiId, null, default)).Id;

        await library.Worker.RunAsync(runId, default);

        Assert.Equal(new AiUsageScope(WikiLibrary.Writer, AiFeatures.Wiki, runId, Enforce: true), seen);
        await using var check = library.Open();
        var run = await check.WikiRuns.SingleAsync(r => r.Id == runId);
        Assert.Equal(WikiRunStatus.Failed, run.Status);
        Assert.StartsWith("Your AI budget is used up", run.Error);
        Assert.Null(AiUsageScope.Current);
    }
}
