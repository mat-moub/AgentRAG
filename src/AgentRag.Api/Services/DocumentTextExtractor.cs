using System.Text;
using UglyToad.PdfPig;
using UglyToad.PdfPig.DocumentLayoutAnalysis.TextExtractor;

namespace AgentRag.Api.Services;

public sealed class DocumentTextExtractor
{
    public const long MaxFileBytes = 10 * 1024 * 1024;
    public const int MaxTextCharacters = 10_000_000;

    /// <summary>The text of a file that needs no OCR.</summary>
    public async Task<string> ExtractAsync(IFormFile file, CancellationToken ct = default) => (await ReadAsync(file, ocr: false, ct)).Text;

    /// <summary>Reads a file: its text, or, with <paramref name="ocr"/>, the scan that is still to be read when some pages have none.</summary>
    public async Task<(string Text, ScannedFile? Scan)> ReadAsync(IFormFile file, bool ocr, CancellationToken ct = default)
    {
        ct.ThrowIfCancellationRequested();
        if (file.Length == 0)
            throw new InvalidDataException("The selected file is empty.");
        if (file.Length > MaxFileBytes)
            throw new InvalidDataException("Files must be 10 MB or smaller.");
        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        var image = extension is ".jpg" or ".jpeg" or ".png";
        if (!image && extension is not (".pdf" or ".txt" or ".md" or ".csv"))
            throw new InvalidDataException("Unsupported file type. Choose a PDF, JPG, PNG, TXT, Markdown or CSV file.");
        if (image && !ocr) throw new InvalidDataException("An image can only be added with OCR.");

        await using var stream = file.OpenReadStream();
        string text;
        if (image)
        {
            var bytes = await BytesAsync(stream, file.Length, ct);
            return ("", new ScannedFile(bytes, ImageType(bytes), [null]));
        }
        if (extension == ".pdf")
        {
            var bytes = await BytesAsync(stream, file.Length, ct);
            var pages = ExtractPdf(bytes, ct);
            if (ocr && Unread(pages) is { } unread) return ("", new ScannedFile(bytes, ScannedFile.Pdf, unread));
            text = string.Concat(pages.Select(p => p.Text + Environment.NewLine + Environment.NewLine));
        }
        else
        {
            try
            {
                using var reader = new StreamReader(stream, new UTF8Encoding(false, true), detectEncodingFromByteOrderMarks: true);
                var result = new StringBuilder();
                var buffer = new char[8192];
                int count;
                while ((count = await reader.ReadAsync(buffer.AsMemory(), ct)) != 0)
                {
                    EnsureTextLimit(result.Length + count);
                    result.Append(buffer, 0, count);
                }
                text = result.ToString();
            }
            catch (DecoderFallbackException)
            {
                throw new InvalidDataException("Unable to read this text file. Save it as UTF-8 and try again.");
            }
        }

        if (string.IsNullOrWhiteSpace(text))
        {
            throw new InvalidDataException(extension == ".pdf"
                ? "This PDF contains no extractable text. Scanned PDFs need OCR before they can be added."
                : "The selected file contains no text.");
        }

        return (text, null);
    }

    /// <summary>Reads the file into one array of its size: a growing buffer would hold up to four times a large file.</summary>
    private static async Task<byte[]> BytesAsync(Stream stream, long length, CancellationToken ct)
    {
        var content = new byte[length];
        await stream.ReadExactlyAsync(content, ct);
        return content;
    }

    /// <summary>The type of an image by its first bytes: a renamed file is refused here rather than by the OCR service.</summary>
    private static string ImageType(ReadOnlySpan<byte> content)
    {
        if (content.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF])) return "image/jpeg";
        if (content.StartsWith((ReadOnlySpan<byte>)[0x89, 0x50, 0x4E, 0x47])) return "image/png";
        throw new InvalidDataException("Unable to read this image. Choose a JPG or PNG file.");
    }

    /// <summary>
    /// The pages with null for each one OCR must read, or null when there is none. A page without text is a scan when it
    /// holds a picture, or when no page has text; otherwise it is a blank page, and reading it would cost for nothing.
    /// </summary>
    internal static IReadOnlyList<string?>? Unread(IReadOnlyList<(string Text, bool Picture)> pages)
    {
        var scanned = pages.All(p => string.IsNullOrWhiteSpace(p.Text));
        var read = pages.Select(p => string.IsNullOrWhiteSpace(p.Text) && (scanned || p.Picture) ? null : p.Text).ToList();
        return read.Contains(null) ? read : null;
    }

    private static List<(string Text, bool Picture)> ExtractPdf(byte[] content, CancellationToken ct)
    {
        try
        {
            using var document = PdfDocument.Open(content);
            var result = new List<(string, bool)>();
            var length = 0;
            foreach (var page in document.GetPages())
            {
                ct.ThrowIfCancellationRequested();
                var text = ContentOrderTextExtractor.GetText(page);
                length += text.Length + (Environment.NewLine.Length * 2);
                EnsureTextLimit(length);
                result.Add((text, string.IsNullOrWhiteSpace(text) && page.NumberOfImages > 0));
            }
            return result;
        }
        catch (Exception ex) when (ex is not (OperationCanceledException or InvalidDataException or OutOfMemoryException))
        {
            throw new InvalidDataException("Unable to read this PDF. It may be damaged or password-protected.", ex);
        }
    }

    private static void EnsureTextLimit(int length)
    {
        if (length > MaxTextCharacters)
            throw new InvalidDataException("The document contains too much text. Split it into smaller files (maximum 10 million characters).");
    }
}
