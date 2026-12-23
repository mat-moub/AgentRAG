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
        services.AddSingleton<WikiRunQueue>();
        services.AddScoped<WikiModel>();
        services.AddScoped<WikiService>();
        services.AddScoped<WikiBuilder>();
        services.AddHostedService<WikiRunWorker>();
        return services;
    }
}
