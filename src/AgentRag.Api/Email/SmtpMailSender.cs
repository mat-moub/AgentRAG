using MailKit;
using MailKit.Net.Smtp;
using MailKit.Security;
using Microsoft.Extensions.Options;
using MimeKit;

namespace AgentRag.Api.Email;

/// <summary>Sends each message over a new SMTP connection: sign-in e-mails are rare enough not to need a pool.</summary>
public sealed class SmtpMailSender(IOptions<SmtpOptions> options) : IMailSender
{
    private readonly SmtpOptions settings = options.Value;

    public async Task SendAsync(OutgoingMail mail, CancellationToken ct = default)
    {
        if (!settings.Enabled)
            throw new InvalidOperationException("E-mail sending is not configured: set Smtp:Enabled and the Smtp server.");

        var message = new MimeMessage();
        message.From.Add(new MailboxAddress(settings.FromName, settings.FromAddress));
        message.To.Add(MailboxAddress.Parse(mail.To));
        message.Subject = mail.Subject;
        var body = new BodyBuilder { TextBody = mail.TextBody, HtmlBody = mail.HtmlBody };
        foreach (var image in mail.Images)
            body.LinkedResources.Add(image.FileName, image.Content, new ContentType("image", "png")).ContentId = image.ContentId;
        message.Body = body.ToMessageBody();

        using var client = new SmtpClient();
        var security = settings.Port switch
        {
            465 => SecureSocketOptions.SslOnConnect,
            _ when settings.EnableSsl => SecureSocketOptions.StartTls,
            _ => SecureSocketOptions.None,
        };
        await client.ConnectAsync(settings.Host, settings.Port, security, ct);
        if (!string.IsNullOrWhiteSpace(settings.UserName))
            await client.AuthenticateAsync(settings.UserName, settings.Password, ct);
        await client.SendAsync(new SendRequest(message), ct);
        await client.DisconnectAsync(true, ct);
    }
}
