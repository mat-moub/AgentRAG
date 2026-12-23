namespace AgentRag.Api.Services;

public static class LibraryExtensions
{
    /// <summary>The shared library: who can access it, what it holds and the changes made to it.</summary>
    public static IServiceCollection AddLibrary(this IServiceCollection services)
    {
        services.AddScoped<LibraryAccess>();
        services.AddScoped<LibraryOverview>();
        services.AddScoped<LibraryFolders>();
        services.AddScoped<FolderSharing>();
        services.AddScoped<LibraryDocuments>();
        services.AddScoped<DocumentContent>();
        services.AddScoped<RepositoryCatalog>();
        return services;
    }
}
