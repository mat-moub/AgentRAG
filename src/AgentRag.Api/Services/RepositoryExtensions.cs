using System.Security.Cryptography.X509Certificates;
using AgentRag.Api.Data;
using Microsoft.AspNetCore.DataProtection;

namespace AgentRag.Api.Services;

public static class RepositoryExtensions
{
    /// <summary>
    /// Data Protection, which encrypts the repository tokens. Its keys live in the database so that tokens stay readable
    /// after a restart or a redeployment, which a host's local key folder does not guarantee.
    /// </summary>
    public static IServiceCollection AddPersistentDataProtection(this IServiceCollection services, IConfiguration config)
    {
        var dataProtection = services.AddDataProtection().SetApplicationName("AgentRag").PersistKeysToDbContext<AppDbContext>();
        // Where the OAuth encryption certificate is configured, it also wraps those keys: a copy of the database
        // alone then cannot decrypt the tokens.
        if (config["OAuth:EncryptionCertificatePath"] is { Length: > 0 } certificatePath)
        {
            dataProtection.ProtectKeysWithCertificate(X509CertificateLoader.LoadPkcs12FromFile(certificatePath,
                config["OAuth:EncryptionCertificatePassword"], X509KeyStorageFlags.MachineKeySet | X509KeyStorageFlags.EphemeralKeySet));
        }
        return services;
    }

    /// <summary>The Git hosts and the synchronisation of connected repositories. A new host is registered here.</summary>
    public static IServiceCollection AddRepositories(this IServiceCollection services)
    {
        services.AddSingleton<RepositoryTokenProtector>();
        services.AddHttpClient<GitHubClient>(client => client.Timeout = TimeSpan.FromMinutes(10));
        // Azure DevOps answers a refused token with a redirect to its sign-in page: following it would hide the failure.
        services.AddHttpClient<AzureDevOpsClient>(client => client.Timeout = TimeSpan.FromMinutes(10))
            .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
        services.AddTransient<IRepositoryHost>(provider => provider.GetRequiredService<GitHubClient>());
        services.AddTransient<IRepositoryHost>(provider => provider.GetRequiredService<AzureDevOpsClient>());
        services.AddTransient<RepositoryHosts>();
        services.AddScoped<RepositoryConnector>();
        services.AddScoped<RepositorySyncService>();
        return services;
    }
}
