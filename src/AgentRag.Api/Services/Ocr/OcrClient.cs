using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>The OCR model, bound from the "Ocr" section. Without an API key, scans are refused as before.</summary>
public sealed class OcrOptions
{
    /// <summary>The whole target URI of the deployment, path and api-version included, as Azure AI Foundry shows it.</summary>
    public string Endpoint { get; set; } = "";
    /// <summary>Left empty, the key of the "OpenAI" section is used when both sections name the same resource.</summary>
    public string ApiKey { get; set; } = "";
    /// <summary>Name of the deployment.</summary>
    public string Model { get; set; } = "";
    /// <summary>Pages read by one call; their text is saved before the next call, so this is the work lost by a restart.</summary>
    public int PagesPerRequest { get; set; } = 8;

    /// <summary>A page whose average score, from 0 to 1, is lower is not kept: its text is mostly wrong or invented.</summary>
    public double RejectBelow { get; set; } = 0.80;
    /// <summary>A page whose average score is lower is kept with a warning.</summary>
    public double DoubtfulBelow { get; set; } = 0.94;

    public bool Available => ApiKey.Length > 0 && Model.Length > 0 && Endpoint.Length > 0;

    /// <summary>One Azure AI Foundry key opens every model of a resource. It is never sent to another host.</summary>
    public void ShareKey(Uri modelEndpoint, string? modelKey)
    {
        if (ApiKey.Length == 0 && !string.IsNullOrEmpty(modelKey) && Uri.TryCreate(Endpoint, UriKind.Absolute, out var uri)
            && uri.Scheme == modelEndpoint.Scheme && uri.Authority.Equals(modelEndpoint.Authority, StringComparison.OrdinalIgnoreCase)) ApiKey = modelKey;
    }

    public bool IsValid() => PagesPerRequest is >= 1 and <= 30
        && RejectBelow >= 0 && RejectBelow <= DoubtfulBelow && DoubtfulBelow <= 1
        && (Endpoint.Length == 0 || (Uri.TryCreate(Endpoint, UriKind.Absolute, out var uri) && (uri.Scheme == Uri.UriSchemeHttps || uri.IsLoopback)));
}

/// <summary>The text of a page and the average score the model gives it, from 0 to 1; null when it gives none.</summary>
public sealed record RecognisedPage(string Text, double? Confidence = null);

/// <summary>Reads the text of page images.</summary>
public interface IOcrClient
{
    /// <summary>Returns the text of each asked page, in the order asked; empty for a page where no text was found.</summary>
    /// <param name="pages">One-based page numbers of a PDF, in ascending order; an image has the single page 1.</param>
    /// <exception cref="OcrBusyException">The service asks to call again later.</exception>
    /// <exception cref="OcrException">The service refused the call or gave an unusable answer.</exception>
    Task<IReadOnlyList<RecognisedPage>> ReadAsync(byte[] content, string mediaType, IReadOnlyList<int> pages, CancellationToken ct);
}

public class OcrException(string message, Exception? inner = null) : Exception(message, inner);

public sealed class OcrBusyException(TimeSpan retryAfter) : OcrException("The OCR service is busy.")
{
    public TimeSpan RetryAfter { get; } = retryAfter;
}

/// <summary>Mistral OCR deployed on Azure AI Foundry. The document travels inside the request: Azure does not fetch URLs.</summary>
public sealed partial class MistralOcrClient(HttpClient http, IOptions<OcrOptions> options, TimeProvider? timeProvider = null) : IOcrClient
{
    private static readonly JsonSerializerOptions Json = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public async Task<IReadOnlyList<RecognisedPage>> ReadAsync(byte[] content, string mediaType, IReadOnlyList<int> pages, CancellationToken ct)
    {
        var data = $"data:{mediaType};base64,{Convert.ToBase64String(content)}";
        var pdf = mediaType == ScannedFile.Pdf;
        using var request = new HttpRequestMessage(HttpMethod.Post, options.Value.Endpoint)
        {
            Content = JsonContent.Create(new OcrRequest(options.Value.Model,
                pdf ? new("document_url", DocumentUrl: data) : new("image_url", ImageUrl: data),
                // The service counts pages from zero.
                pdf ? [.. pages.Select(p => p - 1)] : null), options: Json),
        };
        // Azure refuses a body sent in chunks: buffering it gives the request its Content-Length.
        await request.Content.LoadIntoBufferAsync(ct);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", options.Value.ApiKey);
        OcrResponse? answer;
        try
        {
            using var response = await http.SendAsync(request, ct);
            if (response.StatusCode is HttpStatusCode.TooManyRequests or HttpStatusCode.ServiceUnavailable)
                throw new OcrBusyException(RetryAfter(response));
            // The body is left out: a validation error can repeat the document that was sent.
            if (!response.IsSuccessStatusCode) throw new OcrException($"The OCR service answered HTTP {(int)response.StatusCode}.");
            answer = await response.Content.ReadFromJsonAsync<OcrResponse>(Json, ct);
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException || (ex is OperationCanceledException && !ct.IsCancellationRequested))
        {
            throw new OcrException("The OCR service could not be reached or gave an unreadable answer.", ex);
        }
        // Pages are matched by order, so that it does not matter whether their index starts at zero or one.
        var read = answer?.Pages?.OrderBy(p => p.Index).Select(p => new RecognisedPage(Clean(p.Markdown), p.ConfidenceScores?.AveragePageConfidenceScore)).ToList() ?? [];
        return read.Count == pages.Count ? read : throw new OcrException($"The OCR service returned {read.Count} pages instead of {pages.Count}.");
    }

    /// <summary>Removes the placeholders of pictures, which are not kept.</summary>
    internal static string Clean(string? markdown) => PicturePlaceholder().Replace(markdown ?? "", "").Trim();

    private TimeSpan RetryAfter(HttpResponseMessage response) => EmbeddingService.RetryDelay(Header(response, "retry-after-ms"),
        Header(response, "Retry-After"), 0, (timeProvider ?? TimeProvider.System).GetUtcNow());

    private static string? Header(HttpResponseMessage response, string name) =>
        response.Headers.TryGetValues(name, out var values) ? values.FirstOrDefault() : null;

    [GeneratedRegex(@"!\[[^\]]*\]\(img-[^)\s]*\)")]
    private static partial Regex PicturePlaceholder();

    private sealed record OcrRequest(string Model, OcrDocument Document, int[]? Pages, string ConfidenceScoresGranularity = "page");
    private sealed record OcrDocument(string Type, string? DocumentUrl = null, string? ImageUrl = null);
    private sealed record OcrResponse(List<OcrPage>? Pages);
    private sealed record OcrPage(int Index, string? Markdown, OcrScores? ConfidenceScores);
    private sealed record OcrScores(double? AveragePageConfidenceScore);
}
