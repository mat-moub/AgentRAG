using System.Runtime.CompilerServices;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.Extensions.Time.Testing;

/// <summary>
/// Plays the model of a benchmark: it reads one passage of a document, answers with a citation, then checks answers.
/// Each answer costs $0.01 and takes 4 seconds with the wiki, 10 without.
/// </summary>
internal sealed class BenchmarkChatClient(FakeTimeProvider clock, int documentId) : IChatClient
{
    public const string WikiMarker = "wiki_search";

    /// <summary>For each answer: the question, and whether the wiki tools were offered.</summary>
    public List<(string Question, bool WithGraph)> Asked { get; } = [];
    public List<string> Instructions { get; } = [];
    public List<string> Checks { get; } = [];
    /// <summary>Documents the agent tries to read, one call each.</summary>
    public int[] Reads { get; set; } = [documentId];
    public List<string> ToolResults { get; } = [];
    public string Answer { get; set; } = "Shipping is free above 100 euros [Order spec · passage 2].";
    /// <summary>What the model proposes as questions, and what it was given to write them.</summary>
    public string Proposal { get; set; } = """
        {"questions":[
            {"excerpt":1,"question":"When is shipping free?","facts":["Above 100 euros"]},
            {"excerpt":1,"question":"When does a customer pay?","facts":["With the order"]},
            {"excerpt":1,"question":"Who pays for shipping?","facts":["The shop"]},
            {"excerpt":1,"question":"What does the shop sell?","facts":["Goods"]}]}
        """;
    public List<string> Proposals { get; } = [];
    public string Verdict { get; set; } = """{"found":[1]}""";
    /// <summary>Output tokens of an answer; 20 000 cost $0.01.</summary>
    public int AnswerTokens { get; set; } = 20_000;
    /// <summary>True for a model that never stops calling its tools while it has some.</summary>
    public bool Endless { get; set; }
    public int Rounds { get; private set; }
    /// <summary>Runs before each answer; it may throw or cancel.</summary>
    public Action<string>? OnAsk { get; set; }

    public async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        await Task.Yield();
        cancellationToken.ThrowIfCancellationRequested();
        var all = messages.ToList();
        var results = all.SelectMany(m => m.Contents).OfType<FunctionResultContent>().ToList();
        var question = all.Last(m => m.Role == ChatRole.User).Text;
        var tools = options?.Tools?.OfType<AIFunction>().Select(t => t.Name).ToList() ?? [];
        var withGraph = tools.Contains(WikiMarker);
        Rounds++;
        if (results.Count == 0)
        {
            OnAsk?.Invoke(question);
            Asked.Add((question, withGraph));
            Instructions.Add(options?.Instructions ?? string.Concat(all.Where(m => m.Role == ChatRole.System).Select(m => m.Text)));
            clock.Advance(TimeSpan.FromSeconds(withGraph ? 4 : 10));
        }
        if (results.Count == 0 || (Endless && tools.Count > 0))
        {
            yield return new(ChatRole.Assistant, [.. Reads.Select((id, i) => (AIContent)new FunctionCallContent($"call-{results.Count}-{i}", "read_passages",
                new Dictionary<string, object?> { ["documentId"] = id, ["from"] = 1 }))])
            { MessageId = "call" };
            yield break;
        }
        ToolResults.AddRange(results.Select(r => r.Result?.ToString() ?? ""));
        yield return new(ChatRole.Assistant, Answer) { MessageId = "answer", ModelId = "gpt-6-luna" };
        yield return new(ChatRole.Assistant, [new UsageContent(new UsageDetails { InputTokenCount = 0, OutputTokenCount = AnswerTokens })]) { MessageId = "answer" };
    }

    public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default)
    {
        cancellationToken.ThrowIfCancellationRequested();
        var text = string.Concat(messages.Select(m => m.Text));
        var proposing = text.StartsWith("You write questions", StringComparison.Ordinal);
        (proposing ? Proposals : Checks).Add(text);
        return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, proposing ? Proposal : Verdict)) { ModelId = "gpt-6-luna", Usage = new() { OutputTokenCount = 2_000 } });
    }

    public object? GetService(Type serviceType, object? serviceKey = null) => null;
    public void Dispose() { }
}

/// <summary>The seeded library with its wiki built, and everything a benchmark of it needs except a real model.</summary>
internal sealed class WikiBenchmarkLab : IDisposable
{
    private readonly ServiceProvider provider;

    private WikiBenchmarkLab(WikiLibrary library)
    {
        Library = library;
        Clock.SetUtcNow(new DateTime(2026, 12, 1, 12, 0, 0, DateTimeKind.Utc));
        Chat = new(Clock, library.SpecId);
        var services = new ServiceCollection();
        services.AddLogging();
        services.AddSingleton<TimeProvider>(Clock);
        services.AddSingleton<IOptions<UsageOptions>>(Options.Create(Usage));
        services.AddScoped<AppDbContext>(_ => library.Open());
        services.AddSingleton(library.Embeddings);
        services.AddSingleton<AiUsageRecorder>();
        services.AddScoped<QuotaService>();
        services.AddScoped<RagAgentFactory>();
        services.AddSingleton<IChatClient>(p => new MeteredChatClient(Chat, p.GetRequiredService<AiUsageRecorder>()));
        services.AddLibrary().AddRetrieval().AddWikiQueries().AddWikiBuilder().AddWikiBenchmarks();
        services.AddSingleton<WikiModel>(library.Model);
        services.AddSingleton<IOptions<WikiOptions>>(Options.Create(library.Options));
        provider = services.BuildServiceProvider();
    }

    public WikiLibrary Library { get; }
    public FakeTimeProvider Clock { get; } = new WaitingClock();
    public BenchmarkChatClient Chat { get; }
    public UsageOptions Usage { get; } = new()
    {
        Plans = new(StringComparer.OrdinalIgnoreCase) { ["free"] = new() { AiBudgetUsd = 5, MaxWikis = 5, WikiRefreshesPerWeek = 1 } },
        Pricing = new(StringComparer.OrdinalIgnoreCase) { ["gpt-6-luna"] = new() { OutputPerMillion = 0.50m } }
    };
    public WikiBenchmarkQueue Queue => provider.GetRequiredService<WikiBenchmarkQueue>();
    public WikiBenchmarkWorker Worker => new(provider.GetRequiredService<IServiceScopeFactory>(), Queue, NullLogger<WikiBenchmarkWorker>.Instance);

    public static async Task<WikiBenchmarkLab> StartAsync(int questions = 0, bool built = true)
    {
        var library = new WikiLibrary();
        await using (var db = library.Open())
        {
            foreach (var id in new[] { WikiLibrary.Owner, WikiLibrary.Writer, WikiLibrary.Reader })
                db.Users.Add(new ApplicationUser { Id = id, Email = $"{id}@example.test", NormalizedEmail = $"{id}@example.test".ToUpperInvariant() });
            await db.SaveChangesAsync();
        }
        if (built) await library.BuildAsync();
        var lab = new WikiBenchmarkLab(library);
        for (var i = 1; i <= questions; i++) await lab.AddAsync($"Question {i}?");
        return lab;
    }

    /// <summary>Uses one service of the benchmark in a scope of its own, as a request does.</summary>
    public async Task<T> UseAsync<TService, T>(Func<TService, Task<T>> use)
        where TService : notnull
    {
        await using var scope = provider.CreateAsyncScope();
        return await use(scope.ServiceProvider.GetRequiredService<TService>());
    }

    public Task<WikiBenchmarkQuestionDto> AddAsync(string text, int? source = null, string user = WikiLibrary.Owner) =>
        UseAsync((WikiBenchmarkQuestions q) => q.AddAsync(user, Library.WikiId, text, ["Free above 100 euros", "Paid by the shop"], source, default));

    public Task<WikiBenchmarkRunDto> QueueAsync(string user = WikiLibrary.Owner) =>
        UseAsync((WikiBenchmarkService s) => s.StartAsync(user, Library.WikiId, default));

    /// <summary>Queues a benchmark, executes it and returns it as the owner sees it.</summary>
    public async Task<WikiBenchmarkRunDetail> RunAsync(string user = WikiLibrary.Owner)
    {
        var id = (await QueueAsync(user)).Id;
        await Worker.RunAsync(id, default);
        return await GetAsync(id);
    }

    /// <summary>Builds the wiki with the build's worker.</summary>
    /// <returns>True when a benchmark is queued after it.</returns>
    public async Task<bool> BuildAsync(string mode = WikiRunModes.Incremental)
    {
        await using var db = Library.Open();
        var build = new WikiRun { WikiId = Library.WikiId, Mode = mode, RequestedById = WikiLibrary.Owner };
        db.WikiRuns.Add(build);
        await db.SaveChangesAsync();
        await new WikiRunWorker(provider.GetRequiredService<IServiceScopeFactory>(), provider.GetRequiredService<WikiRunQueue>(), NullLogger<WikiRunWorker>.Instance)
            .RunAsync(build.Id, default);
        Assert.Equal(WikiRunStatus.Completed, (await db.WikiRuns.AsNoTracking().SingleAsync(r => r.Id == build.Id)).Status);
        return await db.WikiBenchmarkRuns.AnyAsync(r => r.WikiId == Library.WikiId && r.Status == WikiRunStatus.Queued);
    }

    public Task<IReadOnlyList<WikiBenchmarkQuestionDto>> QuestionsAsync(string user = WikiLibrary.Owner) =>
        UseAsync((WikiBenchmarkQuestions q) => q.ListAsync(user, Library.WikiId, default));

    public Task<IReadOnlyList<WikiBenchmarkQuestionDto>> ProposeAsync(string user = WikiLibrary.Owner) =>
        UseAsync((WikiBenchmarkProposer p) => p.ProposeAsync(user, Library.WikiId, default));

    /// <summary>Executes the queued benchmark and returns it.</summary>
    public async Task<WikiBenchmarkRunDetail> RunQueuedAsync()
    {
        var id = (await Worker.NextAsync(default))!.Value;
        await Worker.RunAsync(id, default);
        return await GetAsync(id);
    }

    public Task<WikiBenchmarkRunDetail> GetAsync(int runId, string user = WikiLibrary.Owner) =>
        UseAsync((WikiBenchmarkService s) => s.GetAsync(user, Library.WikiId, runId, default));

    public async Task SpendAsync(decimal cost, string feature, int daysAgo = 0, string user = WikiLibrary.Owner)
    {
        await using var db = Library.Open();
        db.AiUsage.Add(new AiUsageEntry { UserId = user, Feature = feature, Model = "gpt-6-luna", CostUsd = cost, CreatedUtc = Clock.GetUtcNow().UtcDateTime.AddDays(-daysAgo) });
        await db.SaveChangesAsync();
    }

    public void Dispose()
    {
        provider.Dispose();
        Library.Dispose();
    }
}

/// <summary>A clock that jumps to the end of every wait, so that a wait takes no real time and lasts exactly as long as asked.</summary>
internal sealed class WaitingClock : FakeTimeProvider
{
    public override ITimer CreateTimer(TimerCallback callback, object? state, TimeSpan dueTime, TimeSpan period)
    {
        var timer = base.CreateTimer(callback, state, dueTime, period);
        if (dueTime > TimeSpan.Zero) _ = Task.Run(() => Advance(dueTime));
        return timer;
    }
}
