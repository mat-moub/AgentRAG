using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using System.Text.Json;
using AgentRag.Api.Controllers;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;

public class UsageEndpointsTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    [Fact]
    public async Task Admin_EndpointsAreForAdminsOnly()
    {
        await using var host = await Host.StartAsync();
        var standard = host.Client("alice");

        Assert.Equal(HttpStatusCode.Forbidden, (await standard.GetAsync("/api/admin/users")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await standard.GetAsync("/api/admin/usage")).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await standard.PatchAsJsonAsync("/api/admin/users/alice", new { plan = "pro" })).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.Client("tester").GetAsync("/api/admin/users")).StatusCode);

        var page = await host.Client("admin").GetFromJsonAsync<AdminUserPage>("/api/admin/users", Json);
        Assert.Equal(3, page!.Total);
        var alice = page.Users.Single(u => u.Id == "alice");
        Assert.Equal((AccountTypes.Standard, "free", 5m, 2m, 0), (alice.AccountType, alice.Plan, alice.AiBudgetUsd, alice.AiSpentUsd, alice.Wikis));
        Assert.Equal(["free", "pro"], page.Plans);
    }

    [Fact]
    public async Task Admin_ChangesPlanCreditAndAccountType()
    {
        await using var host = await Host.StartAsync();
        var admin = host.Client("admin");

        var response = await admin.PatchAsJsonAsync("/api/admin/users/alice", new { plan = "PRO", setAiBudget = true, aiBudgetUsd = 12.345m, accountType = "test" });
        response.EnsureSuccessStatusCode();
        var alice = await response.Content.ReadFromJsonAsync<AdminUserDto>(Json);
        Assert.Equal(("pro", 12.35m, 12.35m, AccountTypes.Test), (alice!.Plan, alice.AiBudgetUsdOverride, alice.AiBudgetUsd, alice.AccountType));

        // Clearing the credit goes back to the plan's budget.
        alice = await (await admin.PatchAsJsonAsync("/api/admin/users/alice", new { setAiBudget = true, aiBudgetUsd = (decimal?)null })).Content.ReadFromJsonAsync<AdminUserDto>(Json);
        Assert.Equal(((decimal?)null, 50m), (alice!.AiBudgetUsdOverride, alice.AiBudgetUsd));

        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PatchAsJsonAsync("/api/admin/users/alice", new { plan = "gold" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PatchAsJsonAsync("/api/admin/users/alice", new { accountType = "root" })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PatchAsJsonAsync("/api/admin/users/alice", new { setAiBudget = true, aiBudgetUsd = -1 })).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await admin.PatchAsJsonAsync("/api/admin/users/admin", new { accountType = "standard" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await admin.PatchAsJsonAsync("/api/admin/users/nobody", new { plan = "pro" })).StatusCode);
    }

    [Fact]
    public async Task Admin_ListsTheCostJournalWithTotals()
    {
        await using var host = await Host.StartAsync();

        var page = await host.Client("admin").GetFromJsonAsync<AiUsagePage>("/api/admin/usage?userId=alice", Json);

        Assert.Equal((2, 2.25m), (page!.Total, page.TotalCostUsd));
        Assert.Equal("alice@example.test", page.Entries[0].Email);
        Assert.Equal([AiFeatures.Ask, AiFeatures.Indexing], page.ByFeature.Select(f => f.Key));
        Assert.Single(page.ByModel);
    }

    [Fact]
    public async Task Usage_ReturnsTheCallersQuotas()
    {
        await using var host = await Host.StartAsync();

        var usage = await host.Client("alice").GetFromJsonAsync<UsageDto>("/api/usage", Json);

        Assert.Equal((5m, 2m, 3m), (usage!.Ai.BudgetUsd, usage.Ai.SpentUsd, usage.Ai.RemainingUsd));
        Assert.Equal((0, 5, 1), (usage.Wikis.Used, usage.Wikis.Max, usage.WikiRefreshesPerWeek));
    }

    [Fact]
    public async Task Chat_IsRefusedWith402OnceTheBudgetIsSpent()
    {
        await using var host = await Host.StartAsync();
        await host.DatabaseAsync(async db =>
        {
            db.AiUsage.Add(new AiUsageEntry { UserId = "alice", Feature = AiFeatures.Wiki, Model = "gpt-6-luna", CostUsd = 3m, CreatedUtc = DateTime.UtcNow });
            await db.SaveChangesAsync();
        });

        foreach (var path in new[] { "/api/chat", "/api/chat/stream" })
        {
            var response = await host.Client("alice").PostAsJsonAsync(path, new { message = "Hello" });
            Assert.Equal(HttpStatusCode.PaymentRequired, response.StatusCode);
            Assert.Contains(LibraryException.AiBudgetExhausted, await response.Content.ReadAsStringAsync());
        }
    }

    [Fact]
    public void AdminQueries_TranslateToPostgres()
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>().UseNpgsql("Host=localhost;Database=unused", o => o.UseVector()).Options);
        var options = Microsoft.Extensions.Options.Options.Create(new UsageOptions());
        var quotas = new QuotaService(db, options);
        var admin = new UsageAdminService(db, quotas, options);

        var spent = quotas.BudgetedSpending("alice").ToQueryString();
        Assert.Contains("FROM \"AiUsage\"", spent);
        Assert.Contains("\"CreatedUtc\" >=", spent);

        var users = admin.UserRows(admin.Users("ali").OrderBy(u => u.Email).Take(50)).ToQueryString();
        Assert.Contains("sum(", users, StringComparison.OrdinalIgnoreCase);
        Assert.Contains("count(*)", users);
        Assert.Contains("LIKE", users);

        var entries = admin.Page(admin.Entries(new(UserId: "alice", Feature: "ask", From: DateTime.UtcNow)), 2).ToQueryString();
        Assert.Contains("\"AspNetUsers\"", entries);
        Assert.Contains("OFFSET", entries);
    }

    private sealed class UnusedChatClient : IChatClient
    {
        public Task<Microsoft.Extensions.AI.ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default) => throw new InvalidOperationException("The model must not be called.");
        public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default) => throw new InvalidOperationException("The model must not be called.");
        public object? GetService(Type serviceType, object? serviceKey = null) => null;
        public void Dispose() { }
    }

    private sealed class Host(WebApplication app) : IAsyncDisposable
    {
        public HttpClient Client(string user)
        {
            var client = app.GetTestClient();
            var options = app.Services.GetRequiredService<IOptionsMonitor<BearerTokenOptions>>().Get(IdentityConstants.BearerScheme);
            var principal = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, user)], IdentityConstants.BearerScheme));
            var token = options.BearerTokenProtector.Protect(new AuthenticationTicket(principal,
                new AuthenticationProperties { ExpiresUtc = DateTimeOffset.UtcNow.AddMinutes(30) }, IdentityConstants.BearerScheme));
            client.DefaultRequestHeaders.Authorization = new("Bearer", token);
            return client;
        }

        public async Task DatabaseAsync(Func<AppDbContext, Task> operation)
        {
            using var scope = app.Services.CreateScope();
            await operation(scope.ServiceProvider.GetRequiredService<AppDbContext>());
        }

        public ValueTask DisposeAsync() => app.DisposeAsync();

        public static async Task<Host> StartAsync()
        {
            var builder = WebApplication.CreateBuilder();
            builder.WebHost.UseTestServer();
            builder.Services.AddAuthentication(IdentityConstants.BearerScheme).AddBearerToken(IdentityConstants.BearerScheme);
            builder.Services.AddAuthorization();
            var name = Guid.NewGuid().ToString();
            builder.Services.AddScoped<AppDbContext>(_ => new WikiTestDb(name));
            builder.Services.AddControllers(o => o.Filters.Add<LibraryExceptionFilter>()).AddApplicationPart(typeof(UsageController).Assembly);
            builder.Services.AddSingleton<IOptions<UsageOptions>>(Microsoft.Extensions.Options.Options.Create(new UsageOptions
            {
                Plans = new(StringComparer.OrdinalIgnoreCase)
                {
                    ["free"] = new() { AiBudgetUsd = 5, MaxWikis = 5, WikiRefreshesPerWeek = 1 },
                    ["pro"] = new() { AiBudgetUsd = 50, MaxWikis = 20, WikiRefreshesPerWeek = 7 },
                },
            }));
            builder.Services.AddScoped<QuotaService>();
            builder.Services.AddScoped<UsageAdminService>();
            builder.Services.AddSingleton<IEmbeddingGenerator<string, Embedding<float>>>(new RecordingEmbeddingGenerator());
            builder.Services.AddOptions<EmbeddingOptions>();
            builder.Services.AddSingleton<EmbeddingService>();
            builder.Services.AddSingleton<IChatClient>(new UnusedChatClient());
            builder.Services.AddSingleton<RagAgentFactory>();
            builder.Services.AddScoped<RagService>();
            var app = builder.Build();
            app.UseAuthentication();
            app.UseAuthorization();
            app.MapControllers();
            var host = new Host(app);
            await host.DatabaseAsync(async db =>
            {
                foreach (var (id, type) in new[] { ("alice", AccountTypes.Standard), ("tester", AccountTypes.Test), ("admin", AccountTypes.Admin) })
                    db.Users.Add(new ApplicationUser { Id = id, Email = $"{id}@example.test", NormalizedEmail = $"{id}@example.test".ToUpperInvariant(), AccountType = type });
                db.AiUsage.AddRange(
                    new AiUsageEntry { UserId = "alice", Feature = AiFeatures.Ask, Model = "gpt-6-luna", InputTokens = 10, CostUsd = 2m, CreatedUtc = DateTime.UtcNow },
                    new AiUsageEntry { UserId = "alice", Feature = AiFeatures.Indexing, Model = "gpt-6-luna", InputTokens = 10, CostUsd = 0.25m, CreatedUtc = DateTime.UtcNow },
                    new AiUsageEntry { UserId = "tester", Feature = AiFeatures.Ask, Model = "gpt-6-luna", CostUsd = 9m, CreatedUtc = DateTime.UtcNow });
                await db.SaveChangesAsync();
            });
            await app.StartAsync();
            return host;
        }
    }
}
