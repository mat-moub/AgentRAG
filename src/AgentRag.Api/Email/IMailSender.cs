namespace AgentRag.Api.Email;

/// <summary>An image shown in the HTML body through <c>cid:{ContentId}</c>, sent inside the message itself.</summary>
public sealed record MailImage(string ContentId, string FileName, byte[] Content);

/// <summary>A message to one recipient, with a plain-text alternative for clients that do not show HTML.</summary>
public sealed record OutgoingMail(string To, string Subject, string TextBody, string HtmlBody, IReadOnlyList<MailImage> Images);

public interface IMailSender
{
    Task SendAsync(OutgoingMail mail, CancellationToken ct = default);
}
