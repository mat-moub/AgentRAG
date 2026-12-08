namespace AgentRag.Api.Email;

/// <summary>
/// The SMTP server that sends the sign-in e-mails, from the <c>Smtp</c> section. The password comes from
/// user-secrets or an environment variable (<c>Smtp__Password</c>), never from a tracked file.
/// </summary>
public sealed class SmtpOptions
{
    public const string SectionName = "Smtp";

    public bool Enabled { get; set; }
    public string Host { get; set; } = "";
    public int Port { get; set; } = 587;
    public string UserName { get; set; } = "";
    public string Password { get; set; } = "";
    public string FromAddress { get; set; } = "";
    public string FromName { get; set; } = "Terrier Hub";

    /// <summary>STARTTLS on ports other than 465; port 465 always uses TLS from the first byte.</summary>
    public bool EnableSsl { get; set; } = true;

    public bool IsValid() => !Enabled ||
        (!string.IsNullOrWhiteSpace(Host) && !string.IsNullOrWhiteSpace(FromAddress) && Port is >= 1 and <= 65535);
}
