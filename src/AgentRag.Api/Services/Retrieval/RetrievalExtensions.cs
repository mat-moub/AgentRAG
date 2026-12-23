namespace AgentRag.Api.Services;

public static class RetrievalExtensions
{
    /// <summary>What finds and reads passages: grep, semantic search, reading, and the passages cited by an answer.</summary>
    public static IServiceCollection AddRetrieval(this IServiceCollection services)
    {
        services.AddScoped<PassageGrep>();
        services.AddScoped<PassageSearch>();
        services.AddScoped<DocumentReader>();
        services.AddScoped<CitedSourceReader>();
        return services;
    }
}
