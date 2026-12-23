using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

public static class IngestionExtensions
{
    /// <summary>
    /// Text extraction, OCR, embedding and retrieval of documents. Uploaded documents are embedded by a background
    /// worker; like the wiki worker, it assumes a single API instance.
    /// </summary>
    public static IServiceCollection AddDocuments(this IServiceCollection services, IConfiguration config)
    {
        services.AddOptions<EmbeddingOptions>()
            .Bind(config.GetSection("Ingestion"))
            .Validate(o => o.BatchSize is >= 1 and <= 128, "Ingestion:BatchSize must be between 1 and 128.")
            .Validate(o => o.MaxRetries is >= 0 and <= 10, "Ingestion:MaxRetries must be between 0 and 10.")
            .Validate(o => o.SaveCommandTimeoutSeconds is >= 1 and <= 86400, "Ingestion:SaveCommandTimeoutSeconds must be between 1 and 86400.")
            .ValidateOnStart();
        services.AddSingleton<EmbeddingService>();
        services.AddScoped<RagService>();
        services.AddSingleton<DocumentTextExtractor>();
        services.AddSingleton<DocumentIndexQueue>();
        services.AddHostedService<DocumentIndexWorker>();
        return services.AddOcr(config);
    }

    /// <summary>Scanned pages are read by an OCR model before their document is indexed. Without a key, scans are refused.</summary>
    private static IServiceCollection AddOcr(this IServiceCollection services, IConfiguration config)
    {
        var models = ModelSettings.From(config);
        services.AddOptions<OcrOptions>()
            .Bind(config.GetSection("Ocr"))
            .PostConfigure(o => o.ShareKey(models.Endpoint, models.ApiKey))
            .Validate(o => o.IsValid(), "Ocr:Endpoint must be an absolute HTTPS address, Ocr:PagesPerRequest must be between 1 and 30, and 0 <= Ocr:RejectBelow <= Ocr:DoubtfulBelow <= 1.")
            .ValidateOnStart();
        services.AddSingleton<DocumentOcrQueue>();
        services.AddScoped<ScannedDocuments>();
        services.AddHttpClient("Ocr", client => client.Timeout = TimeSpan.FromMinutes(5));
        services.AddSingleton<IOcrClient>(provider => new MistralOcrClient(
            provider.GetRequiredService<IHttpClientFactory>().CreateClient("Ocr"), provider.GetRequiredService<IOptions<OcrOptions>>()));
        services.AddHostedService<DocumentOcrWorker>();
        return services;
    }
}
