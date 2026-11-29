using System.Globalization;
using Microsoft.AspNetCore.Identity;

namespace AgentRag.Api.Localization;

/// <summary>
/// Registration and password errors of ASP.NET Core Identity in the interface language. The codes stay those of
/// Identity; only the descriptions, which the web app shows as they are, are translated.
/// </summary>
public sealed class LocalizedIdentityErrorDescriber : IdentityErrorDescriber
{
    public override IdentityError PasswordTooShort(int length) => Error(base.PasswordTooShort(length), "Passwords must be at least {0} characters.", length);
    public override IdentityError PasswordRequiresNonAlphanumeric() => Error(base.PasswordRequiresNonAlphanumeric(), "Passwords must have at least one non alphanumeric character.");
    public override IdentityError PasswordRequiresDigit() => Error(base.PasswordRequiresDigit(), "Passwords must have at least one digit ('0'-'9').");
    public override IdentityError PasswordRequiresLower() => Error(base.PasswordRequiresLower(), "Passwords must have at least one lowercase ('a'-'z').");
    public override IdentityError PasswordRequiresUpper() => Error(base.PasswordRequiresUpper(), "Passwords must have at least one uppercase ('A'-'Z').");
    public override IdentityError PasswordRequiresUniqueChars(int uniqueChars) => Error(base.PasswordRequiresUniqueChars(uniqueChars), "Passwords must use at least {0} different characters.", uniqueChars);
    public override IdentityError DuplicateEmail(string email) => Error(base.DuplicateEmail(email), "Email '{0}' is already taken.", email);
    public override IdentityError DuplicateUserName(string userName) => Error(base.DuplicateUserName(userName), "Username '{0}' is already taken.", userName);
    public override IdentityError InvalidEmail(string? email) => Error(base.InvalidEmail(email), "Email '{0}' is invalid.", email);
    public override IdentityError InvalidUserName(string? userName) => Error(base.InvalidUserName(userName), "Username '{0}' is invalid, can only contain letters or digits.", userName);
    public override IdentityError InvalidToken() => Error(base.InvalidToken(), "Invalid token.");
    public override IdentityError PasswordMismatch() => Error(base.PasswordMismatch(), "Incorrect password.");

    private static IdentityError Error(IdentityError english, string message, object? argument = null) => new()
    {
        Code = english.Code,
        Description = string.Format(CultureInfo.CurrentCulture, ServerMessages.Localize(message), argument),
    };
}
