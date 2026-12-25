using AgentRag.Api.Data;
namespace AgentRag.Api.Services;

public static class WikiExtensions
{
    /// <summary>The LLM wiki: pages compiled from a folder's documents and repositories by a background worker.</summary>
    public static IServiceCollection AddWiki(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<WikiOptions>()
            .Bind(config.GetSection("Wiki"))
            .Validate(o => o.MaxParallelism is >= 1 and <= 16, "Wiki:MaxParallelism must be between 1 and 16.")
            .Validate(o => o.ExtractWindowCharacters >= 2000 && o.ModuleCharacters >= 2000 && o.ModulePromptCharacters >= 2000,
                "Wiki:ExtractWindowCharacters, Wiki:ModuleCharacters and Wiki:ModulePromptCharacters must be at least 2000.")
            .Validate(o => o.MaxPages >= 1 && o.MaxLinkedPages >= 0, "Wiki:MaxPages must be at least 1 and Wiki:MaxLinkedPages must not be negative.")
            .ValidateOnStart();
        services.AddWikiQueries();
        services.AddScoped<WikiModel>();
        services.AddWikiBuilder();
        services.AddHostedService<WikiRunWorker>();
        services.AddWikiBenchmarks();
        services.AddHostedService<WikiBenchmarkWorker>();
        return services;
    }

    /// <summary>What reads and administers wikis, without the background build.</summary>
    public static IServiceCollection AddWikiQueries(this IServiceCollection services)
    {
        services.AddSingleton<WikiRunQueue>();
        services.AddScoped<WikiAccess>();
        services.AddScoped<WikiCitations>();
        services.AddScoped<WikiService>();
        services.AddScoped<WikiRunService>();
        services.AddScoped<WikiPageReader>();
        services.AddScoped<WikiSearch>();
        services.AddScoped<WikiGraphReader>();
        return services;
    }

    /// <summary>What measures the searches with and without a wiki, except the worker that executes the benchmarks.</summary>
    internal static IServiceCollection AddWikiBenchmarks(this IServiceCollection services)
    {
        services.AddSingleton<WikiBenchmarkQueue>();
        services.AddScoped<WikiBenchmarkQuestions>();
        services.AddScoped<WikiBenchmarkService>();
        services.AddScoped<WikiBenchmarkEstimate>();
        services.AddScoped(BenchmarkAgent);
        services.AddScoped<WikiBenchmarkJudge>();
        services.AddScoped<WikiBenchmarkRunner>();
        services.AddScoped<WikiBenchmarkExcerpts>();
        services.AddScoped<WikiBenchmarkWriter>();
        services.AddScoped<WikiBenchmarkProposer>();
        services.AddScoped<WikiBenchmarkAutomation>();
        return services;
    }

    /// <summary>
    /// The benchmark's agent searches only the documents the wiki may be built from, on both sides. Otherwise the side
    /// without the wiki could answer from documents the wiki never saw.
    /// </summary>
    private static WikiBenchmarkAgent BenchmarkAgent(IServiceProvider provider)
    {
        var db = provider.GetRequiredService<AppDbContext>();
        var access = new LibraryAccess(db, sameAudience: true);
        return new(ActivatorUtilities.CreateInstance<RagAgentFactory>(provider, new PassageGrep(db, access),
            new PassageSearch(db, access, provider.GetRequiredService<EmbeddingService>()), new DocumentReader(db, access)), provider.GetService<TimeProvider>());
    }

    /// <summary>The stages of a build and what runs them in order.</summary>
    internal static IServiceCollection AddWikiBuilder(this IServiceCollection services)
    {
        services.AddScoped<WikiRunTracker>();
        services.AddScoped<WikiListing>();
        services.AddScoped<WikiExtraction>();
        services.AddScoped<WikiResolution>();
        services.AddScoped<WikiCodeAnalysis>();
        services.AddScoped<WikiWriting>();
        services.AddScoped<WikiStructure>();
        services.AddScoped<WikiImplementation>();
        services.AddScoped<WikiOverviewWriter>();
        services.AddScoped<WikiIndexing>();
        services.AddScoped<WikiBuilder>();
        return services;
    }
}
