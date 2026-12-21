using System.IO.Compression;
using System.Text;
using System.Text.RegularExpressions;

namespace AgentRag.Api.Services;

/// <summary>What the text of a scanned page is worth.</summary>
public enum PageQuality
{
    Good,
    /// <summary>Kept and searchable, with a warning.</summary>
    Doubtful,
    /// <summary>No text, or a text too likely to be wrong to be kept.</summary>
    Unreadable,
}

/// <summary>
/// Judges the pages the OCR model read. On a scan it cannot read, the model does not say so: it invents a text. Its
/// score is usually low then, but not always, so a text that repeats itself is a second sign. Real timetables and
/// lists of invoices repeat themselves too: alone, repetition only gives a warning.
/// </summary>
public static partial class ScanQuality
{
    /// <summary>How many times smaller a text gets once compressed: 2 to 4 for most pages.</summary>
    internal const double RepetitiveRatio = 8;

    public static PageQuality Judge(RecognisedPage page, OcrOptions options)
    {
        if (string.IsNullOrWhiteSpace(page.Text) || page.Confidence < options.RejectBelow) return PageQuality.Unreadable;
        var unsure = page.Confidence < options.DoubtfulBelow;
        var repetitive = Repetition(page.Text) >= RepetitiveRatio;
        if (unsure && repetitive) return PageQuality.Unreadable;
        return unsure || repetitive ? PageQuality.Doubtful : PageQuality.Good;
    }

    internal static double Repetition(string text)
    {
        // Words only: the bars and dashes of a Markdown table repeat on every line.
        var words = Encoding.UTF8.GetBytes(string.Join(' ', Word().Matches(text).Select(m => m.Value)));
        using var compressed = new MemoryStream();
        using (var zlib = new ZLibStream(compressed, CompressionLevel.Optimal, leaveOpen: true)) zlib.Write(words);
        return words.Length / (double)Math.Max(1, compressed.Length);
    }

    [GeneratedRegex(@"\w+")]
    private static partial Regex Word();
}
