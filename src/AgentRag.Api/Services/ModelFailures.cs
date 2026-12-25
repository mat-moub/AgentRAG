#pragma warning disable OPENAI001 // The Responses client is still marked experimental by the SDK.
using System.ClientModel;
using System.Globalization;
using System.Runtime.CompilerServices;
using System.Text.RegularExpressions;
using Microsoft.Extensions.AI;
using OpenAI.Responses;

namespace AgentRag.Api.Services;

/// <summary>The model gave up on an answer after it had started to stream it.</summary>
/// <param name="code">Error code of the provider.</param>
/// <param name="rateLimited">True when waiting can fix it.</param>
/// <param name="retryAfter">How long the provider asked to wait, when it said so.</param>
public sealed class ModelResponseException(string code, bool rateLimited, TimeSpan? retryAfter)
    : Exception($"The model could not complete its response ({code}).")
{
    public bool RateLimited { get; } = rateLimited;
    public TimeSpan? RetryAfter { get; } = retryAfter;
}

public static partial class ModelFailures
{
    /// <summary>English message, localized when shown.</summary>
    internal const string RateLimitMessage = "The AI service is rate-limited. Please wait a minute and try again.";

    /// <summary>True when waiting can fix the failure; false for a spent quota or any other error.</summary>
    public static bool IsRateLimit(Exception ex) => ex switch
    {
        ModelResponseException failure => failure.RateLimited,
        ClientResultException { Status: 429 } refused => EmbeddingService.IsRateLimit(refused),
        _ => false
    };

    internal static ModelResponseException From(string? code, string? message)
    {
        var text = $"{code} {message}";
        var rateLimited = RateLimit().IsMatch(text) && !text.Contains("insufficient_quota", StringComparison.OrdinalIgnoreCase);
        var wait = Wait().Match(message ?? "");
        TimeSpan? retryAfter = wait.Success && double.TryParse(wait.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var value) && value <= 3600
            ? wait.Groups[2].Value.StartsWith("ms", StringComparison.OrdinalIgnoreCase) ? TimeSpan.FromMilliseconds(value) : TimeSpan.FromSeconds(value)
            : null;
        return new(string.IsNullOrEmpty(code) ? "unknown" : code, rateLimited, retryAfter);
    }

    [GeneratedRegex("rate.?limit|too.?many.?requests", RegexOptions.IgnoreCase)]
    private static partial Regex RateLimit();

    [GeneratedRegex(@"(?:in|after)\s+(\d{1,7}(?:\.\d+)?)\s*(ms|s)", RegexOptions.IgnoreCase)]
    private static partial Regex Wait();
}

/// <summary>
/// Turns the failures reported inside a stream into exceptions. The provider answers 200 before it knows whether it can
/// finish, so a saturated deployment ends the stream with an event the client library passes on without a word: the
/// answer would look empty, or complete when it was cut.
/// </summary>
public sealed class ModelFailureChatClient(IChatClient inner, ILogger<ModelFailureChatClient> logger) : DelegatingChatClient(inner)
{
    public override async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        await foreach (var update in base.GetStreamingResponseAsync(messages, options, cancellationToken))
        {
            var failure = update.RawRepresentation switch
            {
                StreamingResponseFailedUpdate failed => ModelFailures.From(failed.Response?.Error?.Code.ToString(), failed.Response?.Error?.Message),
                StreamingResponseErrorUpdate error => ModelFailures.From(error.Code, error.Message),
                _ => null
            };
            if (failure is not null)
            {
                logger.LogWarning("{Failure} Rate limit: {RateLimited}", failure.Message, failure.RateLimited);
                throw failure;
            }
            if (update.RawRepresentation is StreamingResponseIncompleteUpdate incomplete)
                logger.LogWarning("The model stopped before the end of its response ({Reason})", incomplete.Response?.IncompleteStatusDetails?.Reason?.ToString() ?? "unknown");
            yield return update;
        }
    }
}

/// <summary>
/// Waits and asks again when the model is saturated, for background work nobody watches. A streamed response is handed
/// over once complete, so an attempt that failed halfway leaves nothing behind. The time lost is added to the tally of the
/// current <see cref="AiUsageScope"/>.
/// </summary>
public sealed class PatientChatClient(IChatClient inner, TimeProvider? timeProvider = null) : DelegatingChatClient(inner)
{
    internal const int MaxWaits = 5;
    private static readonly TimeSpan LongestWait = TimeSpan.FromMinutes(2);
    private readonly TimeProvider time = timeProvider ?? TimeProvider.System;

    public override Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null,
        CancellationToken cancellationToken = default)
    {
        var asked = messages.ToList();
        return RetryAsync(() => base.GetResponseAsync(asked, options, cancellationToken), cancellationToken);
    }

    public override async IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages,
        ChatOptions? options = null, [EnumeratorCancellation] CancellationToken cancellationToken = default)
    {
        var asked = messages.ToList();
        var updates = await RetryAsync(async () =>
        {
            var received = new List<ChatResponseUpdate>();
            await foreach (var update in base.GetStreamingResponseAsync(asked, options, cancellationToken)) received.Add(update);
            return received;
        }, cancellationToken);
        foreach (var update in updates) yield return update;
    }

    private async Task<T> RetryAsync<T>(Func<Task<T>> ask, CancellationToken ct)
    {
        for (var waits = 0; ; waits++)
        {
            var started = time.GetTimestamp();
            try { return await ask(); }
            catch (Exception ex) when (waits < MaxWaits && ModelFailures.IsRateLimit(ex))
            {
                var delay = Delay(ex, waits);
                AiUsageScope.Current?.Waiting?.Invoke(time.GetUtcNow() + delay);
                try { await Task.Delay(delay, time, ct); }
                finally { AiUsageScope.Current?.Waiting?.Invoke(null); }
                AiUsageScope.Current?.Tally?.AddWait(time.GetElapsedTime(started));
            }
        }
    }

    /// <summary>The time the provider asked for and a little more, else 20 seconds, then longer: token limits are per minute.</summary>
    internal static TimeSpan Delay(Exception ex, int waits)
    {
        var usual = TimeSpan.FromSeconds(20 * (waits + 1));
        var delay = (ex as ModelResponseException)?.RetryAfter is { } asked ? asked + TimeSpan.FromSeconds(1 + (5 * waits)) : usual;
        return delay < LongestWait ? delay : LongestWait;
    }
}
