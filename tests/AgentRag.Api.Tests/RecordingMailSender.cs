using System.Collections.Concurrent;
using System.Text.RegularExpressions;
using AgentRag.Api.Email;

namespace AgentRag.Api.Tests;

/// <summary>Keeps the messages instead of sending them; <see cref="Fail"/> simulates an unreachable SMTP server.</summary>
public sealed partial class RecordingMailSender : IMailSender
{
    public ConcurrentQueue<OutgoingMail> Sent { get; } = new();
    public bool Fail { get; set; }

    public Task SendAsync(OutgoingMail mail, CancellationToken ct = default)
    {
        if (Fail) throw new InvalidOperationException("SMTP server unreachable.");
        Sent.Enqueue(mail);
        return Task.CompletedTask;
    }

    /// <summary>The sign-in link of the last message, as a path and query on the issuer.</summary>
    public string LastLink()
    {
        var mail = Sent.Last();
        var link = SignInLink().Match(mail.TextBody);
        Assert.True(link.Success, mail.TextBody);
        return new Uri(link.Value).PathAndQuery;
    }

    [GeneratedRegex(@"https?://\S+/account/email/verify\?token=[A-Za-z0-9_-]+&lang=[a-z]{2}")]
    private static partial Regex SignInLink();
}
