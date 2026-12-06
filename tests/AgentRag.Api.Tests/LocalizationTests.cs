using System.Collections;
using System.Globalization;
using System.Net;
using System.Net.Http.Json;
using System.Resources;
using System.Text.Json;
using AgentRag.Api.Auth;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace AgentRag.Api.Tests;

public class LocalizationTests
{
    [Theory]
    [InlineData("fr", "fr")]
    [InlineData("fr-CA", "fr")]
    [InlineData(" ES ", "es")]
    [InlineData("en_GB", "en")]
    [InlineData("it", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void Supported_KeepsOnlyTheInterfaceLanguages(string? value, string? expected) =>
        Assert.Equal(expected, AgentRagLocalization.Supported(value));

    [Fact]
    public async Task PublicPage_WithoutPreference_IsEnglish()
    {
        await using var host = await Host.StartAsync();
        var html = await host.PageAsync("/about");
        Assert.Contains("<html lang=\"en\">", html);
        Assert.Contains("The right answer, with its source.", html);
    }

    [Fact]
    public async Task PublicPage_FollowsAcceptLanguage_WithParentCultureFallback()
    {
        await using var host = await Host.StartAsync();
        var html = await host.PageAsync("/about", acceptLanguage: "fr-CA,fr;q=0.9,en;q=0.5");
        Assert.Contains("<html lang=\"fr\">", html);
        Assert.Contains("La bonne réponse, avec sa source.", html);
        Assert.Contains("Politique de confidentialité", html);
    }

    [Fact]
    public async Task PublicPage_UnsupportedLanguage_FallsBackToEnglish()
    {
        await using var host = await Host.StartAsync();
        Assert.Contains("<html lang=\"en\">", await host.PageAsync("/terms", acceptLanguage: "it-IT,de;q=0.8"));
    }

    [Fact]
    public async Task Cookie_SetByTheWebApp_WinsOverAcceptLanguage()
    {
        await using var host = await Host.StartAsync();
        var html = await host.PageAsync("/support", acceptLanguage: "fr", cookie: "es");
        Assert.Contains("<html lang=\"es\">", html);
        Assert.Contains("Soporte de Terrier Hub", html);
    }

    [Fact]
    public async Task UnsupportedCookie_IsIgnored()
    {
        await using var host = await Host.StartAsync();
        Assert.Contains("<html lang=\"fr\">", await host.PageAsync("/support", acceptLanguage: "fr", cookie: "klingon"));
    }

    [Fact]
    public async Task QueryString_WinsOverCookie_AndIsRememberedInTheCookie()
    {
        await using var host = await Host.StartAsync();
        using var request = host.Request("/connect?lang=fr", acceptLanguage: "es", cookie: "es");
        using var response = await host.Client.SendAsync(request);
        var html = await response.Content.ReadAsStringAsync();
        Assert.Contains("<html lang=\"fr\">", html);
        Assert.Contains("Connecter votre assistant IA", html);
        var cookie = Assert.Single(response.Headers.GetValues("Set-Cookie"), c => c.StartsWith(AgentRagLocalization.CookieName + "=", StringComparison.Ordinal));
        Assert.StartsWith(AgentRagLocalization.CookieName + "=fr;", cookie);
        Assert.Contains("samesite=lax", cookie, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task QueryString_WithTheCurrentCookie_DoesNotSetItAgain()
    {
        await using var host = await Host.StartAsync();
        using var request = host.Request("/about?lang=es", cookie: "es");
        using var response = await host.Client.SendAsync(request);
        Assert.False(response.Headers.Contains("Set-Cookie"));
    }

    [Fact]
    public async Task Layout_EncodesArgumentsButKeepsTranslatedMarkup()
    {
        await using var host = await Host.StartAsync();
        var html = await host.PageAsync("/connect", acceptLanguage: "es");
        Assert.Contains("pegue la dirección del servidor <code>http://127.0.0.1:5000/mcp</code>", html);
        Assert.Contains("alt=\"Menú Add con la opción Add custom connector.\"", html);
    }

    [Fact]
    public async Task ConnectPage_OffersToCopyTheServerAddressAndTheCommand_InTheVisitorsLanguage()
    {
        await using var host = await Host.StartAsync();
        var html = await host.PageAsync("/connect", acceptLanguage: "fr");
        Assert.Contains("<script src=\"/js/copy-code.js?v=", html);
        Assert.Contains("data-copy=\"http://127.0.0.1:5000/mcp\"", html);
        Assert.Contains("data-copy=\"claude mcp add --transport http agentrag http://127.0.0.1:5000/mcp\"", html);
        Assert.Contains("aria-label=\"Copier\"", html);
        Assert.Contains("data-copied=\"Copié\"", html);
    }

    [Fact]
    public async Task LibraryError_IsTranslated_AndKeepsAStableCode()
    {
        await using var host = await Host.StartAsync();
        using var request = host.Request("/test/sources-changed", acceptLanguage: "fr");
        using var response = await host.Client.SendAsync(request);
        Assert.Equal(HttpStatusCode.Conflict, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Vos sources ou vos accès ont changé. Commencez une nouvelle conversation.", problem.GetProperty("detail").GetString());
        Assert.Equal(LibraryException.SourcesChanged, problem.GetProperty("code").GetString());
    }

    [Fact]
    public async Task LibraryError_WithoutPreference_StaysEnglish_AndHasNoCodeWhenNoneIsGiven()
    {
        await using var host = await Host.StartAsync();
        using var response = await host.Client.SendAsync(host.Request("/test/forbidden"));
        Assert.Equal(HttpStatusCode.Forbidden, response.StatusCode);
        var problem = await response.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Your access does not allow this action.", problem.GetProperty("detail").GetString());
        Assert.False(problem.TryGetProperty("code", out _));
    }

    [Fact]
    public void Localize_UnknownMessage_IsReturnedUnchanged()
    {
        using var _ = UiCulture("es");
        Assert.Equal("Several files end with this path: a, b", ServerMessages.Localize("Several files end with this path: a, b"));
        Assert.Equal("Este documento no está disponible.", ServerMessages.Localize("This document is unavailable."));
    }

    [Fact]
    public void IdentityErrors_AreTranslated_WithTheirArgumentsAndCodes()
    {
        using var _ = UiCulture("fr");
        var error = new LocalizedIdentityErrorDescriber().PasswordTooShort(8);
        Assert.Equal(new IdentityErrorDescriber().PasswordTooShort(8).Code, error.Code);
        Assert.Equal("Les mots de passe doivent contenir au moins 8 caractères.", error.Description);
    }

    [Fact]
    public void IdentityErrors_InEnglish_MatchIdentityDefaults()
    {
        using var _ = UiCulture("en");
        var localized = new LocalizedIdentityErrorDescriber();
        var defaults = new IdentityErrorDescriber();
        Assert.Equal(defaults.PasswordTooShort(6).Description, localized.PasswordTooShort(6).Description);
        Assert.Equal(defaults.PasswordRequiresDigit().Description, localized.PasswordRequiresDigit().Description);
        Assert.Equal(defaults.PasswordRequiresNonAlphanumeric().Description, localized.PasswordRequiresNonAlphanumeric().Description);
        Assert.Equal(defaults.PasswordRequiresLower().Description, localized.PasswordRequiresLower().Description);
        Assert.Equal(defaults.PasswordRequiresUpper().Description, localized.PasswordRequiresUpper().Description);
        Assert.Equal(defaults.PasswordRequiresUniqueChars(2).Description, localized.PasswordRequiresUniqueChars(2).Description);
        Assert.Equal(defaults.DuplicateEmail("a@b.c").Description, localized.DuplicateEmail("a@b.c").Description);
        Assert.Equal(defaults.DuplicateUserName("a@b.c").Description, localized.DuplicateUserName("a@b.c").Description);
        Assert.Equal(defaults.InvalidEmail("x").Description, localized.InvalidEmail("x").Description);
        Assert.Equal(defaults.InvalidUserName("x").Description, localized.InvalidUserName("x").Description);
        Assert.Equal(defaults.InvalidToken().Description, localized.InvalidToken().Description);
        Assert.Equal(defaults.PasswordMismatch().Description, localized.PasswordMismatch().Description);
    }

    [Theory]
    [InlineData("AgentRag.Api.Localization.Pages")]
    [InlineData("AgentRag.Api.Localization.Messages")]
    public void Resources_HaveEveryKeyInEveryLanguage_WithTheSamePlaceholders(string baseName)
    {
        var resources = new ResourceManager(baseName, typeof(ServerMessages).Assembly);
        var english = Entries(resources, CultureInfo.InvariantCulture);
        Assert.NotEmpty(english);
        foreach (var language in AgentRagLocalization.Languages.Skip(1))
        {
            var translated = Entries(resources, new CultureInfo(language));
            Assert.Equal(english.Keys.Order(StringComparer.Ordinal), translated.Keys.Order(StringComparer.Ordinal));
            foreach (var (key, text) in english)
            {
                Assert.False(string.IsNullOrWhiteSpace(translated[key]), $"{language}: {key} is empty");
                Assert.True(Placeholders(text).SequenceEqual(Placeholders(translated[key])), $"{language}: {key} has other placeholders");
            }
        }
    }

    private static Dictionary<string, string> Entries(ResourceManager resources, CultureInfo culture) =>
        resources.GetResourceSet(culture, createIfNotExists: true, tryParents: false)!.Cast<DictionaryEntry>()
            .ToDictionary(entry => (string)entry.Key, entry => (string)entry.Value!);

    private static IEnumerable<string> Placeholders(string text) =>
        System.Text.RegularExpressions.Regex.Matches(text, @"\{\d+\}").Select(match => match.Value).Order(StringComparer.Ordinal);

    private static UiCultureScope UiCulture(string name) => new(name);

    private sealed class UiCultureScope : IDisposable
    {
        private readonly CultureInfo previous = CultureInfo.CurrentUICulture;
        public UiCultureScope(string name) => CultureInfo.CurrentUICulture = new CultureInfo(name);
        public void Dispose() => CultureInfo.CurrentUICulture = previous;
    }

    private sealed class Host(WebApplication app) : IAsyncDisposable
    {
        public HttpClient Client { get; } = app.GetTestServer().CreateClient();

        public static async Task<Host> StartAsync()
        {
            var builder = WebApplication.CreateBuilder(new WebApplicationOptions
            {
                EnvironmentName = "Development", ApplicationName = typeof(Program).Assembly.GetName().Name,
            });
            builder.WebHost.UseTestServer();
            builder.Services.AddAgentRagLocalization();
            builder.Services.AddSingleton(new OAuthSettings());
            builder.Services.AddControllersWithViews(o => o.Filters.Add<LibraryExceptionFilter>())
                .AddApplicationPart(typeof(Program).Assembly).AddApplicationPart(typeof(LocalizationTests).Assembly);
            var app = builder.Build();
            app.UseAgentRagLocalization();
            app.MapControllers();
            await app.StartAsync();
            return new Host(app);
        }

        public HttpRequestMessage Request(string path, string? acceptLanguage = null, string? cookie = null)
        {
            var request = new HttpRequestMessage(HttpMethod.Get, path);
            if (acceptLanguage is not null) request.Headers.Add("Accept-Language", acceptLanguage);
            if (cookie is not null) request.Headers.Add("Cookie", AgentRagLocalization.CookieName + "=" + cookie);
            return request;
        }

        public async Task<string> PageAsync(string path, string? acceptLanguage = null, string? cookie = null)
        {
            using var request = Request(path, acceptLanguage, cookie);
            using var response = await Client.SendAsync(request);
            var html = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, html);
            return html;
        }

        public async ValueTask DisposeAsync()
        {
            Client.Dispose();
            await app.DisposeAsync();
        }
    }
}

[ApiController, Route("test")]
public sealed class LocalizationProbeController : ControllerBase
{
    [HttpGet("sources-changed")]
    public IActionResult SourcesChanged() =>
        throw new LibraryException(409, "Your sources or access changed. Start a new conversation.", LibraryException.SourcesChanged);

    [HttpGet("forbidden")]
    public IActionResult Forbidden() => throw new LibraryException(403, "Your access does not allow this action.");
}
