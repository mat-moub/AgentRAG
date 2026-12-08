using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using AgentRag.Api.Data;
using AgentRag.Api.Email;
using AgentRag.Api.Localization;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Auth;

/// <summary>The account a sign-in link opened, and where to go next.</summary>
public sealed record EmailSignIn(ApplicationUser User, string? ReturnUrl);

/// <summary>
/// Passwordless sign-in: an address receives a single-use link, and following it signs in, creating the account on
/// the first visit. Owning the mailbox is the proof of identity, so the address is confirmed at the same time.
/// </summary>
public sealed class EmailSignInService(AppDbContext db, UserManager<ApplicationUser> users, IMailSender mail,
    OAuthSettings settings, TimeProvider time, ILogger<EmailSignInService> logger)
{
    /// <summary>Short, since anyone who reads the message before it is used can sign in with it.</summary>
    public static readonly TimeSpan LinkLifetime = TimeSpan.FromMinutes(15);

    /// <summary>Links sent to one address per hour: enough to retry, too few to flood a mailbox.</summary>
    public const int MaxLinksPerHour = 5;

    private static readonly TimeSpan Retention = TimeSpan.FromDays(1);
    private static readonly EmailAddressAttribute AddressFormat = new();

    /// <summary>
    /// Sends a sign-in link. Answers the same way whether or not an account uses the address, and stays silent past
    /// the hourly cap, so the endpoint reveals nothing about who is registered.
    /// </summary>
    public async Task RequestAsync(string? email, string? returnUrl, CancellationToken ct = default)
    {
        email = email?.Trim() ?? "";
        if (email.Length is 0 or > 256 || !AddressFormat.IsValid(email))
            throw new LibraryException(StatusCodes.Status400BadRequest, "Enter a valid e-mail address.");

        var normalized = users.NormalizeEmail(email);
        var now = time.GetUtcNow().UtcDateTime;
        var stale = await db.EmailSignInTokens.Where(t => t.CreatedUtc < now - Retention).ToListAsync(ct);
        db.EmailSignInTokens.RemoveRange(stale);
        var recent = await db.EmailSignInTokens.CountAsync(t => t.NormalizedEmail == normalized && t.CreatedUtc > now.AddHours(-1), ct);
        if (recent >= MaxLinksPerHour)
        {
            await db.SaveChangesAsync(ct);
            logger.LogWarning("Sign-in link not sent: the hourly cap of {Cap} links for one address is reached.", MaxLinksPerHour);
            return;
        }

        var token = WebEncoders.Base64UrlEncode(RandomNumberGenerator.GetBytes(32));
        db.EmailSignInTokens.Add(new EmailSignInToken
        {
            Email = email, NormalizedEmail = normalized, TokenHash = Hash(token), ReturnUrl = returnUrl,
            CreatedUtc = now, ExpiresUtc = now + LinkLifetime,
        });
        await db.SaveChangesAsync(ct);

        // The page opens in the language the link was asked in, whichever browser the message is read in.
        var link = settings.Issuer.TrimEnd('/') + "/account/email/verify?token=" + token + "&lang=" + AgentRagLocalization.CurrentLanguage;
        try
        {
            await mail.SendAsync(SignInMail(email, link), ct);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogError(error, "The sign-in link could not be sent.");
            throw new LibraryException(StatusCodes.Status503ServiceUnavailable, "The e-mail could not be sent. Please try again in a moment.");
        }
    }

    /// <summary>The address a link would sign in, or null when it is unknown, used or expired. Does not use the link.</summary>
    public async Task<string?> PeekAsync(string? token, CancellationToken ct = default) =>
        (await FindUsableAsync(token, ct))?.Email;

    /// <summary>
    /// Uses the link: signs in its address, creating a confirmed account on the first visit. Null when the link is
    /// unknown, used, expired, or opens a locked account.
    /// </summary>
    public async Task<EmailSignIn?> RedeemAsync(string? token, CancellationToken ct = default)
    {
        var entry = await FindUsableAsync(token, ct);
        if (entry is null) return null;
        entry.UsedUtc = time.GetUtcNow().UtcDateTime;
        try
        {
            await db.SaveChangesAsync(ct);
        }
        catch (DbUpdateConcurrencyException)
        {
            return null; // Another request used the link first.
        }

        var user = await users.FindByEmailAsync(entry.Email);
        if (user is null)
        {
            // No password: the account is only ever opened by an e-mail link or by Google.
            user = new ApplicationUser { UserName = entry.Email, Email = entry.Email, EmailConfirmed = true };
            var created = await users.CreateAsync(user);
            if (!created.Succeeded)
            {
                logger.LogWarning("Account creation from a sign-in link failed: {Errors}", string.Join(", ", created.Errors.Select(e => e.Code)));
                return null;
            }
        }
        else if (!user.EmailConfirmed)
        {
            user.EmailConfirmed = true;
            await users.UpdateAsync(user);
        }

        return await users.IsLockedOutAsync(user) ? null : new EmailSignIn(user, entry.ReturnUrl);
    }

    internal static string Hash(string token) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(token)));

    private async Task<EmailSignInToken?> FindUsableAsync(string? token, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(token) || token.Length > 128) return null;
        var hash = Hash(token);
        var entry = await db.EmailSignInTokens.SingleOrDefaultAsync(t => t.TokenHash == hash, ct);
        return entry is { UsedUtc: null } && entry.ExpiresUtc > time.GetUtcNow().UtcDateTime ? entry : null;
    }

    private static OutgoingMail SignInMail(string email, string link)
    {
        static string T(string text) => ServerMessages.Localize(text);
        var minutes = (int)LinkLifetime.TotalMinutes;
        return BrandedEmailTemplate.Render(email, T("Your Terrier Hub sign-in link"), new BrandedEmail(
            Language: AgentRagLocalization.CurrentLanguage,
            Preheader: T("Your link to sign in to Terrier Hub, valid for 15 minutes."),
            Title: T("Sign in to Terrier Hub"),
            Paragraphs:
            [
                Format("Hello, someone asked to sign in to Terrier Hub with {0}.", email),
                T("Use the button below to continue. No password is needed: if you are new to Terrier Hub, your account is created at the same time."),
            ],
            ActionLabel: T("Sign in to Terrier Hub"),
            ActionUrl: link,
            FallbackHint: T("If the button does not work, copy this address into your browser:"),
            Footnote: Format("This link works once and expires in {0} minutes. If you did not ask for it, ignore this e-mail: nobody can sign in without it.", minutes),
            Tagline: T("The right answer, with its source.")));
    }

    private static string Format(string message, object argument) =>
        string.Format(CultureInfo.CurrentCulture, ServerMessages.Localize(message), argument);
}
