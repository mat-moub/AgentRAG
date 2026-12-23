namespace AgentRag.Api.Services;

public static class LibraryExtensions
{
    /// <summary>Access to the shared library, which every read and write goes through.</summary>
    public static IServiceCollection AddLibrary(this IServiceCollection services)
    {
        services.AddScoped<LibraryAccess>();
        return services;
    }
}
