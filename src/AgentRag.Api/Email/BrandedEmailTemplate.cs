using System.Net;
using System.Text;

namespace AgentRag.Api.Email;

/// <summary>The texts of a branded message, already in the reader's language and not yet HTML-encoded.</summary>
public sealed record BrandedEmail(
    string Language,
    string Preheader,
    string Title,
    IReadOnlyList<string> Paragraphs,
    string ActionLabel,
    string ActionUrl,
    string FallbackHint,
    string Footnote,
    string Tagline);

/// <summary>
/// The Terrier Hub e-mail layout: Terrier on its terracotta glow, a title, a few paragraphs and one button, on the
/// warm canvas of the design system. Tables and inline styles, because mail clients (Outlook above all) ignore
/// most of CSS; the fonts fall back to Arial and Georgia where DM Sans and Newsreader are not installed.
/// </summary>
public static class BrandedEmailTemplate
{
    public const string MascotContentId = "terrier";

    /// <summary>Embedded in the message rather than linked, so it shows without loading remote images.</summary>
    public static MailImage Mascot { get; } = LoadMascot();

    public static OutgoingMail Render(string to, string subject, BrandedEmail email)
    {
        var e = Encode;
        var paragraphs = string.Concat(email.Paragraphs.Select(p =>
            $"""<p style="margin:0 0 16px;color:#666862;font-size:15px;line-height:1.7;">{e(p)}</p>"""));
        var html = $"""
            <!doctype html>
            <html lang="{e(email.Language)}">
            <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1">
            <meta name="color-scheme" content="light">
            <title>{e(email.Title)}</title>
            </head>
            <body style="margin:0;padding:0;background:#f8f7f4;color:#252724;font-family:'DM Sans',Arial,Helvetica,sans-serif;">
            <div style="display:none;max-height:0;overflow:hidden;opacity:0;">{e(email.Preheader)}</div>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f8f7f4;padding:32px 12px;">
            <tr><td align="center">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;">
                <tr><td style="padding:0 4px 18px;font-size:22px;font-weight:600;letter-spacing:-1px;color:#252724;">Terrier Hub</td></tr>
                <tr><td style="background:#fdfcfb;border:1px solid #deded8;border-radius:12px;padding:32px 32px 28px;">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                    <tr><td align="center" style="padding:0 0 12px;">
                      <img src="cid:{MascotContentId}" width="160" height="160" alt="Terrier" style="display:block;width:160px;height:160px;border:0;">
                    </td></tr>
                  </table>
                  <h1 style="margin:0 0 20px;font-family:Newsreader,Georgia,'Times New Roman',serif;font-size:32px;font-weight:400;line-height:1.15;letter-spacing:-.5px;color:#252724;text-align:center;">{e(email.Title)}</h1>
                  {paragraphs}
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0;">
                    <tr><td align="center">
                      <a href="{e(email.ActionUrl)}" style="display:inline-block;background:#b84b16;border:1px solid #b84b16;border-radius:6px;color:#fdfcfb;font-size:16px;font-weight:600;line-height:1;padding:16px 28px;text-decoration:none;">{e(email.ActionLabel)}</a>
                    </td></tr>
                  </table>
                  <p style="margin:0 0 6px;color:#666862;font-size:13px;line-height:1.6;">{e(email.FallbackHint)}</p>
                  <p style="margin:0 0 20px;font-size:13px;line-height:1.6;word-break:break-all;"><a href="{e(email.ActionUrl)}" style="color:#b84b16;">{e(email.ActionUrl)}</a></p>
                  <p style="margin:0;padding:14px 16px;border-radius:6px;background:#efeeeb;color:#666862;font-size:13px;line-height:1.6;">{e(email.Footnote)}</p>
                </td></tr>
                <tr><td style="padding:20px 4px 0;color:#666862;font-size:12px;text-align:center;">Terrier Hub · {e(email.Tagline)}</td></tr>
              </table>
            </td></tr>
            </table>
            </body>
            </html>
            """;

        var text = new StringBuilder()
            .AppendLine(email.Title).AppendLine()
            .AppendJoin(Environment.NewLine + Environment.NewLine, email.Paragraphs).AppendLine().AppendLine()
            .AppendLine(email.ActionLabel + ":").AppendLine(email.ActionUrl).AppendLine()
            .AppendLine(email.Footnote).AppendLine()
            .Append("Terrier Hub · ").Append(email.Tagline)
            .ToString();
        return new OutgoingMail(to, subject, text, html, [Mascot]);
    }

    private static string Encode(string value) => WebUtility.HtmlEncode(value);

    private static MailImage LoadMascot()
    {
        using var stream = typeof(BrandedEmailTemplate).Assembly.GetManifestResourceStream("AgentRag.Api.Email.terrier.png")
            ?? throw new InvalidOperationException("The e-mail mascot is not embedded in the assembly.");
        using var copy = new MemoryStream();
        stream.CopyTo(copy);
        return new MailImage(MascotContentId, "terrier.png", copy.ToArray());
    }
}
