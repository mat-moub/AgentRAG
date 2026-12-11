using System.Runtime.CompilerServices;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>
/// Measures every call of the shared chat client: refuses it when the current scope's budget is spent, and logs its
/// tokens and cost. Wrapping the client in the composition root covers the agent and the wiki without changing them.
/// </summary>
public sealed class MeteredChatClient(IChatClient inner, AiUsageRecorder recorder) : DelegatingChatClient(inner)
{
    public override async Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        await recorder.EnsureBudgetAsync(cancellationToken);
        var response = await base.GetResponseAsync(messages, options, cancellationToken);
        await RecordAsync(response.ModelId, options, response.Usage);
        return response;
    }

    public override async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        await recorder.EnsureBudgetAsync(cancellationToken);
        var usage = new UsageDetails();
        string? model = null;
        try
        {
            await foreach (var update in base.GetStreamingResponseAsync(messages, options, cancellationToken))
            {
                model ??= update.ModelId;
                foreach (var content in update.Contents)
                    if (content is UsageContent { Details: { } details }) usage.Add(details);
                yield return update;
            }
        }
        finally
        {
            // A stream stopped by the reader still consumed what the provider reported until then.
            await RecordAsync(model, options, usage);
        }
    }

    private Task RecordAsync(string? responseModel, ChatOptions? options, UsageDetails? usage) =>
        usage is null
            ? Task.CompletedTask
            : recorder.RecordAsync(responseModel ?? options?.ModelId ?? (GetService(typeof(ChatClientMetadata)) as ChatClientMetadata)?.DefaultModelId ?? "unknown",
                usage.InputTokenCount ?? 0, usage.CachedInputTokenCount ?? 0, usage.OutputTokenCount ?? 0);
}

/// <summary>Logs the tokens and cost of every embedding call. Embeddings are never refused: they are cheap and indexing must finish.</summary>
public sealed class MeteredEmbeddingGenerator(IEmbeddingGenerator<string, Embedding<float>> inner, AiUsageRecorder recorder)
    : DelegatingEmbeddingGenerator<string, Embedding<float>>(inner)
{
    public override async Task<GeneratedEmbeddings<Embedding<float>>> GenerateAsync(IEnumerable<string> values,
        EmbeddingGenerationOptions? options = null, CancellationToken cancellationToken = default)
    {
        var result = await base.GenerateAsync(values, options, cancellationToken);
        if (result.Usage is { } usage)
        {
            var model = result.FirstOrDefault()?.ModelId ?? options?.ModelId
                ?? (GetService(typeof(EmbeddingGeneratorMetadata)) as EmbeddingGeneratorMetadata)?.DefaultModelId ?? "unknown";
            await recorder.RecordAsync(model, usage.InputTokenCount ?? 0, usage.CachedInputTokenCount ?? 0, usage.OutputTokenCount ?? 0);
        }
        return result;
    }
}
