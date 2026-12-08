using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;
using AgentRag.Api.Auth;
using AgentRag.Api.Data;
using AgentRag.Api.Email;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.TestHost;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Time.Testing;

namespace AgentRag.Api.Tests;

public class EmailSignInTests
{
    private const string SiteUrl = "http://127.0.0.1:5173/";

    [Fact]
    public async Task RequestLink_SendsTheBrandedMail_AndOpeningTheLinkDoesNotUseIt()
    {
        await using var host = await Host.StartAsync();
        var response = await host.RequestLinkAsync(" new@example.com ");
        Assert.Equal(HttpStatusCode.Accepted, response.StatusCode);

        var mail = Assert.Single(host.Mail.Sent);
        Assert.Equal("new@example.com", mail.To);
        Assert.Equal("Your Terrier Hub sign-in link", mail.Subject);
        Assert.Contains("Terrier Hub", mail.HtmlBody);
        Assert.Contains("src=\"cid:terrier\"", mail.HtmlBody);
        var image = Assert.Single(mail.Images);
        Assert.Equal(BrandedEmailTemplate.MascotContentId, image.ContentId);
        Assert.Equal(0x89, image.Content[0]); // PNG signature

        var link = host.Mail.LastLink();
        Assert.Contains(link.Split('=')[1].Split('&')[0], mail.HtmlBody);
        for (var visit = 0; visit < 2; visit++)
            Assert.Contains("Continue as <strong>new@example.com</strong>", await (await host.Browser.GetAsync(link)).Content.ReadAsStringAsync());
        using var scope = host.App.Services.CreateScope();
        var token = await scope.ServiceProvider.GetRequiredService<AppDbContext>().EmailSignInTokens.SingleAsync();
        Assert.Null(token.UsedUtc);
        Assert.DoesNotContain(link.Split('=')[1].Split('&')[0], token.TokenHash, StringComparison.Ordinal);
    }

    [Fact]
    public async Task FirstSignIn_CreatesAConfirmedAccountWithoutPassword_AndAThirtyDaySession()
    {
        await using var host = await Host.StartAsync();
        await host.RequestLinkAsync("new@example.com");
        var response = await host.SignInAsync(host.Mail.LastLink());

        Assert.Equal(HttpStatusCode.Redirect, response.StatusCode);
        Assert.Equal(new Uri(SiteUrl), response.Headers.Location);
        var cookie = response.Headers.GetValues("Set-Cookie").Single(c => c.StartsWith("AgentRag.Session=", StringComparison.Ordinal));
        var expires = DateTimeOffset.Parse(Regex.Match(cookie, "expires=([^;]+)").Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
        Assert.InRange(expires - DateTimeOffset.UtcNow, TimeSpan.FromDays(29), TimeSpan.FromDays(31));
        var session = await host.Browser.GetFromJsonAsync<JsonElement>("/api/auth/session");
        Assert.True(session.GetProperty("authenticated").GetBoolean());
        Assert.Equal("new@example.com", session.GetProperty("email").GetString());

        using var scope = host.App.Services.CreateScope();
        var user = await scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>().FindByEmailAsync("new@example.com");
        Assert.NotNull(user);
        Assert.True(user.EmailConfirmed);
        Assert.Null(user.PasswordHash);
    }

    [Fact]
    public async Task Link_WorksOnlyOnce()
    {
        await using var host = await Host.StartAsync();
        await host.RequestLinkAsync("new@example.com");
        var link = host.Mail.LastLink();
        using var other = host.NewBrowser();
        var otherPage = await other.GetAsync(link); // Opened in a second browser before the first one signs in.
        var page = await host.Browser.GetAsync(link);
        Assert.Equal(HttpStatusCode.Redirect, (await host.FormAsync("/account/email/verify", page, new())).StatusCode);

        Assert.Contains("This link no longer works", await (await other.GetAsync(link)).Content.ReadAsStringAsync());
        var again = await host.FormAsync("/account/email/verify", otherPage, new(), other);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Contains("This link no longer works", await again.Content.ReadAsStringAsync());
        Assert.False((await other.GetFromJsonAsync<JsonElement>("/api/auth/session")).GetProperty("authenticated").GetBoolean());
    }

    [Fact]
    public async Task Link_ExpiresAfterFifteenMinutes()
    {
        await using var host = await Host.StartAsync();
        await host.RequestLinkAsync("new@example.com");
        var link = host.Mail.LastLink();
        var page = await host.Browser.GetAsync(link);
        host.Time.Advance(EmailSignInService.LinkLifetime + TimeSpan.FromSeconds(1));

        Assert.Contains("This link no longer works", await (await host.Browser.GetAsync(link)).Content.ReadAsStringAsync());
        var expired = await host.FormAsync("/account/email/verify", page, new());
        Assert.Equal(HttpStatusCode.OK, expired.StatusCode);
        Assert.False((await host.Browser.GetFromJsonAsync<JsonElement>("/api/auth/session")).GetProperty("authenticated").GetBoolean());
    }

    [Fact]
    public async Task ExistingAccount_KeepsItsDocuments_AndItsAddressBecomesConfirmed()
    {
        await using var host = await Host.StartAsync();
        string aliceId;
        using (var scope = host.App.Services.CreateScope())
        {
            var alice = new ApplicationUser { UserName = "alice@example.com", Email = "alice@example.com" };
            Assert.True((await scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>().CreateAsync(alice, "Research1!")).Succeeded);
            aliceId = alice.Id;
        }

        await host.RequestLinkAsync("ALICE@example.com");
        Assert.Equal(HttpStatusCode.Redirect, (await host.SignInAsync(host.Mail.LastLink())).StatusCode);

        using var check = host.App.Services.CreateScope();
        var users = check.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
        var user = Assert.Single(users.Users.ToList());
        Assert.Equal(aliceId, user.Id);
        Assert.True(user.EmailConfirmed);
    }

    [Fact]
    public async Task LockedAccount_CannotSignIn()
    {
        await using var host = await Host.StartAsync();
        using (var scope = host.App.Services.CreateScope())
        {
            var users = scope.ServiceProvider.GetRequiredService<UserManager<ApplicationUser>>();
            var alice = new ApplicationUser { UserName = "alice@example.com", Email = "alice@example.com", LockoutEnabled = true };
            Assert.True((await users.CreateAsync(alice)).Succeeded);
            await users.SetLockoutEndDateAsync(alice, DateTimeOffset.MaxValue);
        }

        await host.RequestLinkAsync("alice@example.com");
        Assert.Equal(HttpStatusCode.OK, (await host.SignInAsync(host.Mail.LastLink())).StatusCode);
        Assert.False((await host.Browser.GetFromJsonAsync<JsonElement>("/api/auth/session")).GetProperty("authenticated").GetBoolean());
    }

    [Theory]
    [InlineData("not-an-email")]
    [InlineData("")]
    public async Task InvalidAddress_IsRefusedInTheVisitorsLanguage(string email)
    {
        await using var host = await Host.StartAsync();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/email-link") { Content = JsonContent.Create(new { email }) };
        request.Headers.Add("Accept-Language", "fr");
        var response = await host.Browser.SendAsync(request);
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Equal("Saisissez une adresse e-mail valide.", (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        Assert.Empty(host.Mail.Sent);
    }

    [Fact]
    public async Task OneAddress_ReceivesAtMostFiveLinksAnHour_WithoutTheCapShowing()
    {
        await using var host = await Host.StartAsync();
        for (var i = 0; i < EmailSignInService.MaxLinksPerHour + 1; i++)
            Assert.Equal(HttpStatusCode.Accepted, (await host.RequestLinkAsync("new@example.com")).StatusCode);
        Assert.Equal(EmailSignInService.MaxLinksPerHour, host.Mail.Sent.Count);

        host.Time.Advance(TimeSpan.FromHours(1) + TimeSpan.FromSeconds(1));
        await host.RequestLinkAsync("new@example.com");
        Assert.Equal(EmailSignInService.MaxLinksPerHour + 1, host.Mail.Sent.Count);
    }

    [Fact]
    public async Task MailFailure_IsReportedAsUnavailable()
    {
        await using var host = await Host.StartAsync();
        host.Mail.Fail = true;
        var response = await host.RequestLinkAsync("new@example.com");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
        Assert.Equal("The e-mail could not be sent. Please try again in a moment.",
            (await response.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
    }

    [Fact]
    public async Task LinkAskedInFrench_SendsAFrenchMail_ThatOpensAFrenchPage()
    {
        await using var host = await Host.StartAsync();
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/email-link") { Content = JsonContent.Create(new { email = "new@example.com" }) };
        request.Headers.Add("Accept-Language", "fr");
        await host.Browser.SendAsync(request);

        var mail = Assert.Single(host.Mail.Sent);
        Assert.Equal("Votre lien de connexion à Terrier Hub", mail.Subject);
        Assert.Contains("<html lang=\"fr\">", mail.HtmlBody);
        var link = host.Mail.LastLink();
        Assert.EndsWith("&lang=fr", link);
        Assert.Contains("Continuer en tant que", await (await host.Browser.GetAsync(link)).Content.ReadAsStringAsync());
    }

    [Theory]
    [InlineData("/connect/authorize?client_id=codex&state=x", "/connect/authorize?client_id=codex&state=x")]
    [InlineData("https://attacker.example/", SiteUrl)]
    public async Task ServerSignInPage_ReturnsOnlyToTheOAuthConsent(string returnUrl, string expected)
    {
        await using var host = await Host.StartAsync();
        var login = await host.Browser.GetAsync("/account/login?returnUrl=" + Uri.EscapeDataString(returnUrl));
        var login2 = await host.FormAsync("/account/login", login, new() { ["email"] = "new@example.com" });
        var sent = await login2.Content.ReadAsStringAsync();
        Assert.Contains("Check your inbox", sent);
        Assert.DoesNotContain("type=\"password\"", sent);

        var response = await host.SignInAsync(host.Mail.LastLink());
        Assert.Equal(expected, response.Headers.Location?.OriginalString);
    }

    [Fact]
    public async Task ServerSignInPage_ShowsAnInvalidAddressNextToTheForm()
    {
        await using var host = await Host.StartAsync();
        var login = await host.Browser.GetAsync("/account/login");
        var page = await (await host.FormAsync("/account/login", login, new() { ["email"] = "nope" })).Content.ReadAsStringAsync();
        Assert.Contains("Enter a valid e-mail address.", page);
        Assert.Contains("value=\"nope\"", page);
        Assert.Empty(host.Mail.Sent);
    }

    [Fact]
    public void Template_EncodesEveryText()
    {
        var mail = BrandedEmailTemplate.Render("a@example.com", "Subject", new BrandedEmail(
            "en", "<b>pre</b>", "<script>title</script>", ["<i>one</i>"], "Go <now>", "https://example.com/?a=1&b=\"2\"",
            "Copy:", "<footnote>", "Tagline"));
        Assert.DoesNotContain("<script>", mail.HtmlBody);
        Assert.DoesNotContain("<i>one</i>", mail.HtmlBody);
        Assert.Contains("&lt;script&gt;title&lt;/script&gt;", mail.HtmlBody);
        Assert.Contains("href=\"https://example.com/?a=1&amp;b=&quot;2&quot;\"", mail.HtmlBody);
        Assert.Contains("<script>title</script>", mail.TextBody);
        Assert.Contains("https://example.com/?a=1&b=\"2\"", mail.TextBody);
    }

    private sealed class Host : IAsyncDisposable
    {
        public required WebApplication App { get; init; }
        public required HttpClient Browser { get; init; }
        public required RecordingMailSender Mail { get; init; }
        public required FakeTimeProvider Time { get; init; }

        public static async Task<Host> StartAsync()
        {
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions
            {
                EnvironmentName = "Development", ApplicationName = typeof(Program).Assembly.GetName().Name,
            });
            builder.WebHost.UseTestServer();
            var name = Guid.NewGuid().ToString();
            builder.Services.AddScoped<AppDbContext>(_ => new TestDbContext(new DbContextOptionsBuilder<AppDbContext>().UseInMemoryDatabase(name).Options));
            builder.Services.AddAuthorization();
            builder.Services.AddAgentRagLocalization();
            builder.Services.AddIdentityApiEndpoints<ApplicationUser>().AddEntityFrameworkStores<AppDbContext>();
            builder.Services.AddAgentRagOAuth(builder.Configuration, builder.Environment, o => o.AddEphemeralEncryptionKey().AddEphemeralSigningKey());
            var mail = new RecordingMailSender();
            var time = new FakeTimeProvider(DateTimeOffset.UtcNow);
            builder.Services.AddSingleton<IMailSender>(mail);
            builder.Services.AddSingleton<TimeProvider>(time);
            builder.Services.AddAgentRagEmailSignIn(builder.Configuration);
            builder.Services.AddControllersWithViews(o => o.Filters.Add<LibraryExceptionFilter>()).AddApplicationPart(typeof(Program).Assembly);
            var app = builder.Build();
            app.UseAgentRagLocalization();
            app.UseRouting();
            app.UseAgentRagCookieProtection();
            app.UseAuthentication();
            app.UseAuthorization();
            app.MapControllers();
            await app.StartAsync();
            return new Host { App = app, Browser = NewBrowser(app), Mail = mail, Time = time };
        }

        public HttpClient NewBrowser() => NewBrowser(App);

        private static HttpClient NewBrowser(WebApplication app) =>
            new(new Cookies(app.GetTestServer().CreateHandler())) { BaseAddress = new Uri("http://127.0.0.1:5000") };

        public Task<HttpResponseMessage> RequestLinkAsync(string email) =>
            Browser.PostAsJsonAsync("/api/auth/email-link", new { email });

        public async Task<HttpResponseMessage> SignInAsync(string link) =>
            await FormAsync("/account/email/verify", await Browser.GetAsync(link), new());

        public async Task<HttpResponseMessage> FormAsync(string url, HttpResponseMessage page, Dictionary<string, string> form, HttpClient? browser = null)
        {
            var html = await page.Content.ReadAsStringAsync();
            foreach (Match hidden in Regex.Matches(html, "type=\"hidden\" name=\"([^\"]+)\" value=\"([^\"]*)\""))
                form.TryAdd(WebUtility.HtmlDecode(hidden.Groups[1].Value), WebUtility.HtmlDecode(hidden.Groups[2].Value));
            var csrf = Regex.Match(html, "name=\"__RequestVerificationToken\"[^>]*value=\"([^\"]+)\"");
            Assert.True(csrf.Success, html);
            form["__RequestVerificationToken"] = WebUtility.HtmlDecode(csrf.Groups[1].Value);
            return await (browser ?? Browser).PostAsync(url, new FormUrlEncodedContent(form));
        }

        public async ValueTask DisposeAsync()
        {
            Browser.Dispose();
            await App.DisposeAsync();
        }
    }

    private sealed class TestDbContext(DbContextOptions<AppDbContext> options) : AppDbContext(options)
    {
        protected override void OnModelCreating(ModelBuilder builder)
        {
            base.OnModelCreating(builder);
            builder.Entity<DocumentChunk>().Ignore(c => c.Embedding);
        }
    }

    private sealed class Cookies(HttpMessageHandler inner) : DelegatingHandler(inner)
    {
        private readonly Dictionary<string, string> cookies = [];

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (cookies.Count > 0) request.Headers.Add("Cookie", string.Join("; ", cookies.Select(c => c.Key + "=" + c.Value)));
            var response = await base.SendAsync(request, cancellationToken);
            if (response.Headers.TryGetValues("Set-Cookie", out var values))
            {
                foreach (var value in values)
                {
                    var pair = value.Split(';')[0].Split('=', 2);
                    cookies[pair[0]] = pair[1];
                }
            }

            return response;
        }
    }
}
