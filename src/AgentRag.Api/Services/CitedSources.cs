using System.Collections.Concurrent;
using System.Text.RegularExpressions;

namespace AgentRag.Api.Services;

/// <summary>A passage an answer cites, as the interface shows it under the answer.</summary>
/// <param name="Number">One-based number of the source in the answer, in order of first citation.</param>
/// <param name="PassageNumber">One-based passage of the document, as cited.</param>
/// <param name="FirstLine">One-based line where the passage starts in its file; null for documents not split on line ends.</param>
/// <param name="LastLine">One-based line where the passage ends in its file; null for documents not split on line ends.</param>
/// <param name="Repository">Name of the repository the file comes from; null for uploaded documents.</param>
/// <param name="Path">Path of the file in its repository; null for uploaded documents.</param>
/// <param name="Page">One-based page where the passage starts; null for documents not read by OCR.</param>
/// <param name="Doubtful">The passage holds text of a scanned page that OCR is unsure of.</param>
public record CitedPassage(int Number, int DocumentId, string DocumentTitle, int PassageNumber, string Content,
    int? FirstLine = null, int? LastLine = null, string? Repository = null, string? Path = null, int? Page = null, bool Doubtful = false);

/// <summary>One citation as written in the answer ("[Guide · passage 3]") and the numbers of the sources it names.</summary>
public record CitationMark(string Text, IReadOnlyList<int> Sources);

/// <summary>The passages an answer cites, and where the answer cites them.</summary>
public record CitedSources(IReadOnlyList<CitedPassage> Passages, IReadOnlyList<CitationMark> Citations);

/// <summary>A document and passage named by a citation.</summary>
public readonly record struct PassageReference(int DocumentId, int Passage);

/// <summary>
/// The documents the agent's tools returned while writing one answer. A citation only names a document by its title:
/// the ledger turns that title back into the document the tools actually returned, so an answer can only point to
/// documents its tools were allowed to read. A title shared by several returned documents is ambiguous and resolves
/// to nothing.
/// </summary>
public sealed class SourceLedger
{
    private readonly ConcurrentDictionary<string, ConcurrentDictionary<int, byte>> byTitle = new(StringComparer.OrdinalIgnoreCase);

    public bool IsEmpty => byTitle.IsEmpty;

    /// <summary>Every document recorded, whatever its title.</summary>
    public IReadOnlyList<int> DocumentIds => [.. byTitle.Values.SelectMany(ids => ids.Keys).Distinct().Order()];

    public void Record(int documentId, string title) => byTitle.GetOrAdd(title.Trim(), _ => new()).TryAdd(documentId, 0);

    public int? Resolve(string title) => byTitle.TryGetValue(title.Trim(), out var ids) && ids.Count == 1 ? ids.Keys.Single() : null;
}

/// <summary>Reads the citations the agent writes in its answers: [Document title · passage 12].</summary>
public static partial class Citations
{
    /// <summary>Most passages one range ("passages 2–40") may name: a wider range is a slip, not a citation.</summary>
    private const int MaxRange = 10;

    private static readonly char[] TitleWrappers = ['`', '*', '_', '"', '\'', '“', '”', '«', '»', ' ', ' ', ' '];

    /// <summary>The citations of an answer, in order, each with the document titles and passages it names.</summary>
    public static IReadOnlyList<(string Text, IReadOnlyList<(string Title, int Passage)> References)> Parse(string answer)
    {
        var found = new List<(string, IReadOnlyList<(string, int)>)>();
        foreach (Match bracket in Bracket().Matches(answer))
        {
            var references = new List<(string, int)>();
            foreach (var part in bracket.Groups[1].Value.Split(';'))
            {
                var reference = Reference().Match(part.Trim());
                if (!reference.Success) continue;
                // Models often set a path in code or a title in quotes or bold: [`src/App.cs` · passage 3].
                var title = reference.Groups["title"].Value.Trim().Trim(TitleWrappers).Trim();
                if (title.Length == 0) continue;
                references.AddRange(Numbers(reference.Groups["numbers"].Value).Select(passage => (title, passage)));
            }
            if (references.Count > 0) found.Add((bracket.Value, references));
        }
        return found;
    }

    /// <summary>"3", "2–4", "2, 5 and 7": the passages a citation names, in order and without repeats.</summary>
    internal static IEnumerable<int> Numbers(string text)
    {
        var numbers = new List<int>();
        foreach (Match item in Item().Matches(text))
        {
            var from = int.Parse(item.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture);
            var to = item.Groups[2].Success ? int.Parse(item.Groups[2].Value, System.Globalization.CultureInfo.InvariantCulture) : from;
            if (to < from || to - from >= MaxRange) to = from;
            for (var passage = from; passage <= to; passage++)
                if (passage > 0 && !numbers.Contains(passage)) numbers.Add(passage);
        }
        return numbers;
    }

    // A bracket that is not a Markdown link: "[text]" not followed by "(".
    [GeneratedRegex(@"\[([^\[\]\n]{3,400})\](?!\()")]
    private static partial Regex Bracket();

    // "Title · passage 3", "Title · passages 2–4", in the languages of the interface.
    [GeneratedRegex(@"^(?<title>.+?)\s*·\s*(?:passages?|pasajes?)\s+(?<numbers>\d+(?:\s*(?:,|–|—|-|and|et|y)\s*\d+)*)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex Reference();

    [GeneratedRegex(@"(\d+)(?:\s*[–—-]\s*(\d+))?")]
    private static partial Regex Item();
}
