using System.Globalization;
using System.Resources;
using System.Text.Encodings.Web;
using System.Text.Unicode;
using Microsoft.AspNetCore.Localization;
using Microsoft.AspNetCore.Mvc.Localization;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.WebEncoders;

namespace AgentRag.Api.Localization;

/// <summary>
/// Interface language of the server-rendered pages and of the API messages: English, French or Spanish, as in
/// the web app. The language comes from <c>?lang=</c>, then the <c>agentrag.locale</c> cookie the web app sets,
/// then <c>Accept-Language</c>, and defaults to English.
/// </summary>
public static class AgentRagLocalization
{
    public const string CookieName = "agentrag.locale";
    public const string QueryKey = "lang";
    public const string DefaultLanguage = "en";
    public static readonly IReadOnlyList<string> Languages = [DefaultLanguage, "fr", "es"];

    public static IServiceCollection AddAgentRagLocalization(this IServiceCollection services)
    {
        services.AddLocalization();
        // What AddViewLocalization registers for the views, without tying the setup to the MVC builder.
        services.TryAddSingleton<IHtmlLocalizerFactory, HtmlLocalizerFactory>();
        services.TryAddTransient(typeof(IHtmlLocalizer<>), typeof(HtmlLocalizer<>));
        // Accented letters of French and Spanish stay readable in attributes and titles instead of becoming
        // numeric entities; markup characters are still encoded.
        services.Configure<WebEncoderOptions>(options => options.TextEncoderSettings = new TextEncoderSettings(UnicodeRanges.All));
        services.Configure<RequestLocalizationOptions>(options =>
        {
            // Only the interface language changes: number and date parsing keep the culture of the host, so a
            // French visitor does not change how the API binds or formats values.
            var host = CultureInfo.CurrentCulture;
            options.DefaultRequestCulture = new RequestCulture(host, new CultureInfo(DefaultLanguage));
            options.SupportedCultures = [host];
            options.SupportedUICultures = [.. Languages.Select(language => new CultureInfo(language))];
            options.FallBackToParentUICultures = true;
            options.RequestCultureProviders =
            [
                new QueryStringRequestCultureProvider { QueryStringKey = QueryKey, UIQueryStringKey = QueryKey },
                new CustomRequestCultureProvider(context => Task.FromResult(
                    Supported(context.Request.Cookies[CookieName]) is { } language ? new ProviderCultureResult(language) : null)),
                new AcceptLanguageHeaderRequestCultureProvider(),
            ];
        });
        return services;
    }

    /// <summary>Selects the request language and keeps a <c>?lang=</c> choice for the next pages of the visit.</summary>
    public static IApplicationBuilder UseAgentRagLocalization(this IApplicationBuilder app)
    {
        app.UseRequestLocalization();
        return app.Use((context, next) =>
        {
            if (Supported(context.Request.Query[QueryKey]) is { } language && context.Request.Cookies[CookieName] != language)
            {
                context.Response.Cookies.Append(CookieName, language, new CookieOptions
                {
                    Path = "/", MaxAge = TimeSpan.FromDays(365), SameSite = SameSiteMode.Lax, IsEssential = true,
                    Secure = context.Request.IsHttps,
                });
            }
            return next(context);
        });
    }

    /// <summary>The supported language a value names (<c>fr</c>, <c>fr-CA</c>), or null.</summary>
    public static string? Supported(string? value)
    {
        var language = value?.Trim().Split('-', '_')[0].ToLowerInvariant();
        return language is not null && Languages.Contains(language) ? language : null;
    }

    /// <summary>The two-letter code of the current interface language, for <c>&lt;html lang&gt;</c>.</summary>
    public static string CurrentLanguage => Supported(CultureInfo.CurrentUICulture.Name) ?? DefaultLanguage;
}

/// <summary>Texts of the Razor pages, keyed by name (<c>Login.Title</c>). The resources are next to this file.</summary>
public sealed class Pages;

/// <summary>
/// Messages the API returns to people (errors in <c>ProblemDetails.detail</c> and in NDJSON error events). The
/// English message is the key, so services keep throwing readable English and MCP answers stay in English; only
/// the HTTP boundary translates.
/// </summary>
public static class ServerMessages
{
    private static readonly ResourceManager Resources = new("AgentRag.Api.Localization.Messages", typeof(ServerMessages).Assembly);

    /// <summary>The message in the current interface language, or the message itself when it has no translation.</summary>
    public static string Localize(string message) =>
        message.Length > 0 && Resources.GetString(message, CultureInfo.CurrentUICulture) is { Length: > 0 } translated ? translated : message;
}
