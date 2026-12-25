#pragma warning disable OPENAI001 // The Responses client is still marked experimental by the SDK.
using System.ClientModel;
using System.ClientModel.Primitives;
using Microsoft.Extensions.AI;
using OpenAI;
using OpenAI.Responses;

namespace AgentRag.Api.Services;

/// <summary>The OpenAI section: which models answer, where they are and how long a call may take.</summary>
internal sealed record ModelSettings(Uri Endpoint, string? ApiKey, string ChatModel, string EmbeddingModel, TimeSpan NetworkTimeout)
{
    public static ModelSettings From(IConfiguration config)
    {
        var timeoutSeconds = config.GetValue<int>("OpenAI:NetworkTimeoutSeconds", 1800);
        if (timeoutSeconds is < 1 or > 86400)
            throw new InvalidOperationException("OpenAI:NetworkTimeoutSeconds must be between 1 and 86400.");
        return new(new Uri(config["OpenAI:Endpoint"] ?? "https://api.openai.com/v1"), config["OpenAI:ApiKey"],
            config["OpenAI:ChatModel"] ?? "gpt-4o-mini", config["OpenAI:EmbeddingModel"] ?? "text-embedding-3-small",
            TimeSpan.FromSeconds(timeoutSeconds));
    }
}

public static class ModelExtensions
{
    private const string HttpClientName = "OpenAI";

    /// <summary>
    /// The shared chat and embedding clients, and the agent that uses them. They are wrapped once here, so the agent, the
    /// wiki and indexing are all measured. Azure AI Foundry exposes the same Responses API under /openai/v1.
    /// </summary>
    public static IServiceCollection AddModelClients(this IServiceCollection services, IConfiguration config)
    {
        var settings = ModelSettings.From(config);
        var credential = new ApiKeyCredential(settings.ApiKey is { Length: > 0 } key ? key : "not-configured");
        // The SDK owns each network-operation timeout; HttpClient must not add a shorter deadline.
        services.AddHttpClient(HttpClientName, client => client.Timeout = Timeout.InfiniteTimeSpan);
        services.AddSingleton<IChatClient>(provider => new MeteredChatClient(new ModelFailureChatClient(
            new ResponsesClient(credential, new ResponsesClientOptions
            {
                Endpoint = settings.Endpoint,
                NetworkTimeout = settings.NetworkTimeout,
                Transport = Transport(provider)
            }).AsIChatClient(settings.ChatModel), provider.GetRequiredService<ILogger<ModelFailureChatClient>>()), provider.GetRequiredService<AiUsageRecorder>()));
        services.AddSingleton<IEmbeddingGenerator<string, Embedding<float>>>(provider => new MeteredEmbeddingGenerator(
            new OpenAIClient(credential, new OpenAIClientOptions
            {
                Endpoint = settings.Endpoint,
                NetworkTimeout = settings.NetworkTimeout,
                Transport = Transport(provider),
                // Ingestion owns retries so the UI sees quota waits rather than hidden SDK retries.
                RetryPolicy = new ClientRetryPolicy(0)
            }).GetEmbeddingClient(settings.EmbeddingModel).AsIEmbeddingGenerator(), provider.GetRequiredService<AiUsageRecorder>()));
        services.AddScoped<RagAgentFactory>();
        return services;
    }

    private static HttpClientPipelineTransport Transport(IServiceProvider provider) =>
        new(provider.GetRequiredService<IHttpClientFactory>().CreateClient(HttpClientName));
}
