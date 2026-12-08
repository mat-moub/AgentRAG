using System.Threading.RateLimiting;
using AgentRag.Api.Email;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace AgentRag.Api.Auth;

public static class EmailSignInExtensions
{
    /// <summary>Rate limit of the endpoints that send a sign-in link, per client address.</summary>
    public const string RateLimitPolicy = "email-link";

    /// <summary>Sign-in by e-mail link and the SMTP sender behind it. Tests register their own <see cref="IMailSender"/> first.</summary>
    public static IServiceCollection AddAgentRagEmailSignIn(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<SmtpOptions>()
            .Bind(config.GetSection(SmtpOptions.SectionName))
            .Validate(o => o.IsValid(), "Smtp:Host, Smtp:FromAddress and a port between 1 and 65535 are required when Smtp:Enabled is true.")
            .ValidateOnStart();
        services.TryAddSingleton<IMailSender, SmtpMailSender>();
        services.TryAddSingleton(TimeProvider.System);
        services.AddScoped<EmailSignInService>();
        services.AddRateLimiter(o => o.AddPolicy(RateLimitPolicy, context => RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions { PermitLimit = 10, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 })));
        return services;
    }
}
