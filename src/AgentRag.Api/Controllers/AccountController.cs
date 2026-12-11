using System.Globalization;
using System.Security.Claims;
using AgentRag.Api.Auth;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Antiforgery;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Google;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Controllers;

public sealed record EmailLinkRequest(string? Email);

public sealed class AccountController(UserManager<ApplicationUser> users, SignInManager<ApplicationUser> signIn,
    OAuthSettings settings, IAuthenticationSchemeProvider schemes, IAntiforgery antiforgery, EmailSignInService emailSignIn,
    IOptions<UsageOptions>? usage = null) : Controller
{
    [HttpGet("/api/auth/session")]
    public async Task<IActionResult> Session()
    {
        Response.Headers.CacheControl = "no-store";
        var cookie = await HttpContext.AuthenticateAsync(IdentityConstants.ApplicationScheme);
        var user = cookie.Succeeded ? await users.GetUserAsync(cookie.Principal!) : null;
        return Json(new
        {
            authenticated = user is not null, email = user?.Email,
            accountType = AccountType(user),
            googleEnabled = await GoogleEnabledAsync(),
            googleLinked = user is not null && (await users.GetLoginsAsync(user)).Any(l => l.LoginProvider == "Google"),
            csrfToken = antiforgery.GetAndStoreTokens(HttpContext).RequestToken
        });
    }

    private string? AccountType(ApplicationUser? user)
    {
        if (user is null) return null;
        return usage is null
            ? user.AccountType
            : QuotaService.Entitlements(usage.Value, user.Email, user.AccountType, user.Plan, user.AiBudgetUsdOverride).AccountType;
    }

    [HttpPost("/api/auth/logout")]
    public async Task<IActionResult> Logout()
    {
        await signIn.SignOutAsync();
        return NoContent();
    }

    [HttpGet("/account/login")]
    public async Task<IActionResult> Login(string? returnUrl, string? error)
    {
        Prepare(returnUrl);
        ViewData["GoogleEnabled"] = await GoogleEnabledAsync();
        if (error is not null) ViewData["Error"] = ServerMessages.Localize("Google sign-in was cancelled or failed. Please try again.");
        return View();
    }

    /// <summary>Sends a sign-in link from the web app; 202 whether or not an account uses the address.</summary>
    [HttpPost("/api/auth/email-link"), EnableRateLimiting(EmailSignInExtensions.RateLimitPolicy)]
    public async Task<IActionResult> EmailLink([FromBody] EmailLinkRequest? request, CancellationToken ct)
    {
        await emailSignIn.RequestAsync(request?.Email, null, ct);
        return Accepted();
    }

    /// <summary>Sends a sign-in link from the server page, keeping the OAuth consent an AI assistant is waiting on.</summary>
    [HttpPost("/account/login"), ValidateAntiForgeryToken, EnableRateLimiting(EmailSignInExtensions.RateLimitPolicy)]
    public async Task<IActionResult> Login([FromForm] string? email, [FromForm] string? returnUrl, CancellationToken ct)
    {
        try
        {
            await emailSignIn.RequestAsync(email, SafeReturn(returnUrl), ct);
        }
        catch (LibraryException error)
        {
            await Login(returnUrl, null);
            ViewData["Email"] = email;
            ViewData["Error"] = ServerMessages.Localize(error.Message);
            return View();
        }

        Prepare(returnUrl);
        ViewData["Email"] = email?.Trim();
        return View("EmailSent");
    }

    /// <summary>
    /// Shows who the link signs in, without using it: mail filters that open every link (Outlook Safe Links and the
    /// like) would otherwise spend it before its owner clicks.
    /// </summary>
    [HttpGet("/account/email/verify")]
    public async Task<IActionResult> EmailVerify(string? token, CancellationToken ct)
    {
        Prepare(null);
        ViewData["Email"] = await emailSignIn.PeekAsync(token, ct);
        ViewData["Token"] = token;
        return View("EmailVerify");
    }

    [HttpPost("/account/email/verify"), ValidateAntiForgeryToken]
    public async Task<IActionResult> EmailVerifyConfirm([FromForm] string? token, CancellationToken ct)
    {
        var result = await emailSignIn.RedeemAsync(token, ct);
        if (result is null)
        {
            Prepare(null);
            return View("EmailVerify");
        }

        await HttpContext.SignOutAsync(IdentityConstants.ExternalScheme);
        await signIn.SignInAsync(result.User, isPersistent: true);
        return Finish(result.ReturnUrl);
    }

    [HttpGet("/account/google/start")]
    public async Task<IActionResult> GoogleStart(string? returnUrl)
    {
        if (!await GoogleEnabledAsync()) return Redirect("/account/login?error=google_disabled");
        var callback = Url.Action(nameof(GoogleCallback), new { returnUrl = SafeReturn(returnUrl) })!;
        return Challenge(signIn.ConfigureExternalAuthenticationProperties("Google", callback), "Google");
    }

    /// <summary>Associates a Google account with the signed-in account; signing in is the proof of ownership.</summary>
    [HttpGet("/account/link")]
    public async Task<IActionResult> Link()
    {
        var user = await SignedInUserAsync();
        if (user is null) return Redirect("/account/login");
        Prepare(null);
        ViewData["Email"] = user.Email;
        return View();
    }

    [HttpPost("/account/link"), ValidateAntiForgeryToken]
    public async Task<IActionResult> LinkGoogle()
    {
        if (!await GoogleEnabledAsync()) return BadRequest(ServerMessages.Localize("Google sign-in is not configured."));
        var user = await SignedInUserAsync();
        if (user is null) return Redirect("/account/login");
        var properties = signIn.ConfigureExternalAuthenticationProperties("Google", Url.Action(nameof(GoogleCallback))!, user.Id);
        properties.Items["link_user"] = user.Id;
        properties.Items["link_time"] = DateTimeOffset.UtcNow.ToUnixTimeSeconds().ToString(CultureInfo.InvariantCulture);
        return Challenge(properties, "Google");
    }

    [HttpGet("/account/google/callback")]
    public async Task<IActionResult> GoogleCallback(string? returnUrl)
    {
        var external = await HttpContext.AuthenticateAsync(IdentityConstants.ExternalScheme);
        var linkId = external.Properties is { } props && props.Items.TryGetValue("link_user", out var id) ? id : null;
        var info = await signIn.GetExternalLoginInfoAsync(linkId);
        if (info is null) return Redirect("/account/login?error=google_failed");
        if (linkId is not null)
        {
            var time = external.Properties!.Items.TryGetValue("link_time", out var t) ? t : null;
            if (!long.TryParse(time, out var seconds) ||
                DateTimeOffset.UtcNow - DateTimeOffset.FromUnixTimeSeconds(seconds) > TimeSpan.FromMinutes(5))
                return BadRequest(ServerMessages.Localize("The Google association took too long. Please start it again."));
            var target = await users.FindByIdAsync(linkId);
            if (target is null || await users.IsLockedOutAsync(target)) return Unauthorized();
            var linked = await users.AddLoginAsync(target, info);
            if (!linked.Succeeded) return LinkFailure();
            await HttpContext.SignOutAsync(IdentityConstants.ExternalScheme);
            await signIn.SignInAsync(target, isPersistent: true);
            return Finish(null);
        }
        var user = await users.FindByLoginAsync(info.LoginProvider, info.ProviderKey);
        if (user is null)
            return Redirect("/account/google/new?returnUrl=" + Uri.EscapeDataString(SafeReturn(returnUrl)));
        if (!await signIn.CanSignInAsync(user) || await users.IsLockedOutAsync(user) || await users.GetTwoFactorEnabledAsync(user))
            return Unauthorized(ServerMessages.Localize("This account cannot sign in using this flow."));
        await HttpContext.SignOutAsync(IdentityConstants.ExternalScheme);
        await signIn.SignInAsync(user, isPersistent: true);
        return Finish(returnUrl);
    }

    [HttpGet("/account/google/new")]
    public async Task<IActionResult> GoogleNew(string? returnUrl)
    {
        var info = await signIn.GetExternalLoginInfoAsync();
        if (info is null) return Redirect("/account/login");
        Prepare(returnUrl);
        ViewData["GoogleEmail"] = info.Principal.FindFirstValue(ClaimTypes.Email);
        return View("GoogleNew");
    }

    [HttpPost("/account/google/new"), ValidateAntiForgeryToken]
    public async Task<IActionResult> GoogleNew([FromForm] string decision, [FromForm] string? returnUrl)
    {
        var info = await signIn.GetExternalLoginInfoAsync();
        if (info is null) return Unauthorized();
        if (decision != "create") return BadRequest();
        var googleEmail = info.Principal.FindFirstValue(ClaimTypes.Email);
        // An existing account is never taken over through Google: its owner signs in by e-mail, then associates Google.
        if (string.IsNullOrWhiteSpace(googleEmail) || await users.FindByEmailAsync(googleEmail) is not null)
            return await NewFailureAsync(returnUrl, "An account already uses this email. Sign in with an e-mail link, then associate Google from the settings.");
        // Google has verified the address.
        var user = new ApplicationUser { UserName = googleEmail, Email = googleEmail, EmailConfirmed = true, DisplayName = info.Principal.Identity?.Name };
        var created = await users.CreateAsync(user);
        if (!created.Succeeded) return await NewFailureAsync(returnUrl, "The account could not be created. Please sign in to your existing account.");
        var linked = await users.AddLoginAsync(user, info);
        if (!linked.Succeeded) return LinkFailure();
        await HttpContext.SignOutAsync(IdentityConstants.ExternalScheme);
        await signIn.SignInAsync(user, isPersistent: true);
        return Finish(returnUrl);
    }

    private async Task<ApplicationUser?> SignedInUserAsync()
    {
        var cookie = await HttpContext.AuthenticateAsync(IdentityConstants.ApplicationScheme);
        var user = cookie.Succeeded ? await users.GetUserAsync(cookie.Principal!) : null;
        return user is null || await users.IsLockedOutAsync(user) ? null : user;
    }

    private IActionResult LinkFailure() => BadRequest(ServerMessages.Localize("This Google account could not be associated. It may already belong to another account."));
    private async Task<IActionResult> NewFailureAsync(string? returnUrl, string error)
    {
        await GoogleNew(returnUrl);
        ViewData["Error"] = ServerMessages.Localize(error);
        return View("GoogleNew");
    }
    private Task<bool> GoogleEnabledAsync() => IsGoogleEnabledAsync(schemes);
    private static async Task<bool> IsGoogleEnabledAsync(IAuthenticationSchemeProvider provider) =>
        await provider.GetSchemeAsync(GoogleDefaults.AuthenticationScheme) is not null;
    private static string SafeReturn(string? value) => value is not null && value.StartsWith("/connect/authorize?", StringComparison.Ordinal) ? value : "/";
    private void Prepare(string? returnUrl) => ViewData["ReturnUrl"] = SafeReturn(returnUrl);
    private IActionResult Finish(string? returnUrl) => SafeReturn(returnUrl) == "/" ? Redirect(settings.SiteUrl) : LocalRedirect(SafeReturn(returnUrl));
}
