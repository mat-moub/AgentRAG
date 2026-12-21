using AgentRag.Api.Auth;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using AgentRag.Api.Mcp;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Options;
#pragma warning disable OPENAI001
using System.ClientModel;
using System.ClientModel.Primitives;
using System.Security.Claims;
using System.Security.Cryptography.X509Certificates;
using OpenAI;
using OpenAI.Responses;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Connection string 'DefaultConnection' not found.");
builder.Services.AddDbContext<AppDbContext>(o =>
    o.UseNpgsql(connectionString, postgres => postgres.UseVector()));

builder.Services.AddAuthorization();
builder.Services.AddAgentRagLocalization();
// The Identity endpoints themselves (password register and login) are not mapped: people sign in with an e-mail
// link or Google. Their services still provide the cookie and the bearer scheme the MCP endpoint falls back to.
builder.Services.AddIdentityApiEndpoints<ApplicationUser>()
    .AddEntityFrameworkStores<AppDbContext>()
    .AddErrorDescriber<LocalizedIdentityErrorDescriber>();
builder.Services.AddAgentRagOAuth(builder.Configuration, builder.Environment);
builder.Services.AddAgentRagEmailSignIn(builder.Configuration);

var modelEndpoint = new Uri(builder.Configuration["OpenAI:Endpoint"] ?? "https://api.openai.com/v1");
var modelTimeoutSeconds = builder.Configuration.GetValue<int>("OpenAI:NetworkTimeoutSeconds", 1800);
if (modelTimeoutSeconds is < 1 or > 86400)
    throw new InvalidOperationException("OpenAI:NetworkTimeoutSeconds must be between 1 and 86400.");
var modelTimeout = TimeSpan.FromSeconds(modelTimeoutSeconds);
var openAiKey = new ApiKeyCredential(
    builder.Configuration["OpenAI:ApiKey"] is { Length: > 0 } key ? key : "not-configured");
// The SDK owns each network-operation timeout; HttpClient must not add a shorter deadline.
builder.Services.AddHttpClient("OpenAI", client => client.Timeout = Timeout.InfiniteTimeSpan);
// Ingestion owns retries so the UI sees quota waits rather than hidden SDK retries.
// Azure AI Foundry exposes the Responses API under /openai/v1
// Usage quotas and the journal of AI costs. Every model a deployment calls must have a price, checked at startup.
var chatModel = builder.Configuration["OpenAI:ChatModel"] ?? "gpt-4o-mini";
var embeddingModel = builder.Configuration["OpenAI:EmbeddingModel"] ?? "text-embedding-3-small";
builder.Services.AddOptions<UsageOptions>()
    .Bind(builder.Configuration.GetSection("Usage"))
    .Validate(o => o.Validate([chatModel, embeddingModel, builder.Configuration["Wiki:ExtractModel"], builder.Configuration["Wiki:WriteModel"],
            builder.Configuration["Ocr:Model"]]) is null,
        "The Usage section is invalid: it needs the \"free\" plan, no negative value, and a price for every configured model.")
    .ValidateOnStart();
builder.Services.TryAddSingleton(TimeProvider.System);
builder.Services.AddSingleton<AiUsageRecorder>();
builder.Services.AddScoped<QuotaService>();
builder.Services.AddScoped<UsageAdminService>();
// The shared model clients are wrapped once here, so the agent, the wiki and indexing are all measured.
builder.Services.AddSingleton<IChatClient>(services => new MeteredChatClient(
    new ResponsesClient(openAiKey, new ResponsesClientOptions
    {
        Endpoint = modelEndpoint,
        NetworkTimeout = modelTimeout,
        Transport = new HttpClientPipelineTransport(services.GetRequiredService<IHttpClientFactory>().CreateClient("OpenAI"))
    })
        .AsIChatClient(chatModel), services.GetRequiredService<AiUsageRecorder>()));
builder.Services.AddSingleton<IEmbeddingGenerator<string, Embedding<float>>>(services => new MeteredEmbeddingGenerator(
    new OpenAIClient(openAiKey, new OpenAIClientOptions
    {
        Endpoint = modelEndpoint,
        NetworkTimeout = modelTimeout,
        Transport = new HttpClientPipelineTransport(services.GetRequiredService<IHttpClientFactory>().CreateClient("OpenAI")),
        RetryPolicy = new ClientRetryPolicy(0)
    }).GetEmbeddingClient(embeddingModel).AsIEmbeddingGenerator(), services.GetRequiredService<AiUsageRecorder>()));
builder.Services.AddSingleton<RagAgentFactory>();
builder.Services.AddOptions<EmbeddingOptions>()
    .Bind(builder.Configuration.GetSection("Ingestion"))
    .Validate(o => o.BatchSize is >= 1 and <= 128, "Ingestion:BatchSize must be between 1 and 128.")
    .Validate(o => o.MaxRetries is >= 0 and <= 10, "Ingestion:MaxRetries must be between 0 and 10.")
    .Validate(o => o.SaveCommandTimeoutSeconds is >= 1 and <= 86400, "Ingestion:SaveCommandTimeoutSeconds must be between 1 and 86400.")
    .ValidateOnStart();
builder.Services.AddSingleton<EmbeddingService>();
builder.Services.AddScoped<RagService>();
builder.Services.AddSingleton<DocumentTextExtractor>();
// Uploaded documents are embedded by a background worker; like the wiki worker, it assumes a single API instance.
builder.Services.AddSingleton<DocumentIndexQueue>();
builder.Services.AddHostedService<DocumentIndexWorker>();
// Scanned pages are read by an OCR model before their document is indexed. Without a key, scans are refused.
builder.Services.AddOptions<OcrOptions>()
    .Bind(builder.Configuration.GetSection("Ocr"))
    .PostConfigure(o => o.ShareKey(modelEndpoint, builder.Configuration["OpenAI:ApiKey"]))
    .Validate(o => o.IsValid(), "Ocr:Endpoint must be an absolute HTTPS address, Ocr:PagesPerRequest must be between 1 and 30, and 0 <= Ocr:RejectBelow <= Ocr:DoubtfulBelow <= 1.")
    .ValidateOnStart();
builder.Services.AddSingleton<DocumentOcrQueue>();
builder.Services.AddScoped<ScannedDocuments>();
builder.Services.AddHttpClient("Ocr", client => client.Timeout = TimeSpan.FromMinutes(5));
builder.Services.AddSingleton<IOcrClient>(services => new MistralOcrClient(
    services.GetRequiredService<IHttpClientFactory>().CreateClient("Ocr"), services.GetRequiredService<IOptions<OcrOptions>>()));
builder.Services.AddHostedService<DocumentOcrWorker>();

// Repository tokens are encrypted with Data Protection. Its keys live in the database so that tokens stay
// readable after a restart or a redeployment, which a host's local key folder does not guarantee.
var dataProtection = builder.Services.AddDataProtection().SetApplicationName("AgentRag").PersistKeysToDbContext<AppDbContext>();
// Where the OAuth encryption certificate is configured, it also wraps those keys: a copy of the database
// alone then cannot decrypt the tokens.
if (builder.Configuration["OAuth:EncryptionCertificatePath"] is { Length: > 0 } keyCertificatePath)
{
    dataProtection.ProtectKeysWithCertificate(X509CertificateLoader.LoadPkcs12FromFile(keyCertificatePath,
        builder.Configuration["OAuth:EncryptionCertificatePassword"], X509KeyStorageFlags.MachineKeySet | X509KeyStorageFlags.EphemeralKeySet));
}

builder.Services.AddSingleton<RepositoryTokenProtector>();
builder.Services.AddHttpClient<GitHubClient>(client => client.Timeout = TimeSpan.FromMinutes(10));
// Azure DevOps answers a refused token with a redirect to its sign-in page: following it would hide the failure.
builder.Services.AddHttpClient<AzureDevOpsClient>(client => client.Timeout = TimeSpan.FromMinutes(10))
    .ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddTransient<IRepositoryHost>(services => services.GetRequiredService<GitHubClient>());
builder.Services.AddTransient<IRepositoryHost>(services => services.GetRequiredService<AzureDevOpsClient>());
builder.Services.AddTransient<RepositoryHosts>();
builder.Services.AddScoped<RepositorySyncService>();

// The LLM wiki: pages compiled from a folder's documents and repositories by a background worker.
builder.Services.AddOptions<WikiOptions>()
    .Bind(builder.Configuration.GetSection("Wiki"))
    .Validate(o => o.MaxParallelism is >= 1 and <= 16, "Wiki:MaxParallelism must be between 1 and 16.")
    .Validate(o => o.ExtractWindowCharacters >= 2000 && o.ModuleCharacters >= 2000 && o.ModulePromptCharacters >= 2000,
        "Wiki:ExtractWindowCharacters, Wiki:ModuleCharacters and Wiki:ModulePromptCharacters must be at least 2000.")
    .Validate(o => o.MaxPages >= 1 && o.MaxLinkedPages >= 0, "Wiki:MaxPages must be at least 1 and Wiki:MaxLinkedPages must not be negative.")
    .ValidateOnStart();
builder.Services.AddSingleton<WikiRunQueue>();
builder.Services.AddScoped<WikiModel>();
builder.Services.AddScoped<WikiService>();
builder.Services.AddScoped<WikiBuilder>();
builder.Services.AddHostedService<WikiRunWorker>();

builder.Services.AddControllersWithViews(options => options.Filters.Add<LibraryExceptionFilter>());
builder.Services.AddRagMcp();
builder.Services.AddOpenApi();
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"])
     .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();
app.UseAgentRagForwardedHeaders();
app.UseMiddleware<RequestCancellationMiddleware>();
app.UseAgentRagLocalization();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    using var scope = app.Services.CreateScope();
    var database = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database;
    // Building the vector and trigram indexes on an existing library takes longer than a normal command.
    database.SetCommandTimeout(TimeSpan.FromMinutes(30));
    await database.MigrateAsync();
}

app.UseCors();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAgentRagCookieProtection();
app.UseAuthentication();
app.UseAuthorization();
// Model calls of a signed-in request are charged to its user: as searches by default, as questions where the chat says so.
app.Use(async (context, next) =>
{
    var userId = context.User.FindFirstValue(ClaimTypes.NameIdentifier);
    using var usage = userId is null ? null : AiUsageScope.Begin(new(userId, AiFeatures.Search));
    await next(context);
});
app.MapControllers();
app.MapRagMcp();
app.MapFallback(async context =>
{
    if (context.Request.Path.StartsWithSegments("/api") ||
        context.Request.Path.StartsWithSegments("/mcp") ||
        context.Request.Path.StartsWithSegments("/account") ||
        context.Request.Path.StartsWithSegments("/connect") ||
        context.Request.Path.StartsWithSegments("/.well-known"))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }

    var index = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
    if (!File.Exists(index))
    {
        context.Response.StatusCode = StatusCodes.Status404NotFound;
        return;
    }
    context.Response.ContentType = "text/html; charset=utf-8";
    await context.Response.SendFileAsync(index);
});

app.Run();

public partial class Program;
