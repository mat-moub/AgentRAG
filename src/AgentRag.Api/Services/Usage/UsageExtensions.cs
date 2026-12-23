using System.Security.Claims;
using AgentRag.Api.Data;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace AgentRag.Api.Services;

public static class UsageExtensions
{
    /// <summary>Usage quotas and the journal of AI costs. Every model a deployment calls must have a price, checked at startup.</summary>
    public static IServiceCollection AddUsageQuotas(this IServiceCollection services, IConfiguration config)
    {
        var models = ModelSettings.From(config);
        services.AddOptions<UsageOptions>()
            .Bind(config.GetSection("Usage"))
            .Validate(o => o.Validate([models.ChatModel, models.EmbeddingModel, config["Wiki:ExtractModel"], config["Wiki:WriteModel"], config["Ocr:Model"]]) is null,
                "The Usage section is invalid: it needs the \"free\" plan, no negative value, and a price for every configured model.")
            .ValidateOnStart();
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton<AiUsageRecorder>();
        services.AddScoped<QuotaService>();
        services.AddScoped<UsageAdminService>();
        return services;
    }

    /// <summary>
    /// Charges the model calls of a signed-in request to its user: as searches by default, as questions where the chat
    /// says so. Runs after authentication.
    /// </summary>
    public static void UseAiUsageScope(this IApplicationBuilder app) => app.Use(async (context, next) =>
    {
        var userId = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
        using var usage = userId is null ? null : AiUsageScope.Begin(new(userId, AiFeatures.Search));
        await next(context);
    });
}
