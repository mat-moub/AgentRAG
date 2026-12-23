using System.Text.RegularExpressions;

namespace AgentRag.Api.Services;

/// <summary>Locates a match inside a passage and cuts the text shown around it.</summary>
internal static class PassageExcerpt
{
    /// <summary>Cuts a passage down to the text around its first match, so many matches stay cheap to return.</summary>
    internal static string Excerpt(string content, string pattern, bool regex, bool caseSensitive, int radius = 150)
    {
        var (index, length) = Locate(content, pattern, regex, caseSensitive);
        return Excerpt(content, index, length, radius);
    }

    /// <summary>Position of the first match inside a passage PostgreSQL selected; (0, 0) when .NET cannot locate it.</summary>
    internal static (int Index, int Length) Locate(string content, string pattern, bool regex, bool caseSensitive)
    {
        var (index, length) = (0, 0);
        if (regex)
        {
            // PostgreSQL did the matching; .NET only locates it for display. If the dialects disagree, show the passage start.
            try
            {
                var options = RegexOptions.Multiline | (caseSensitive ? RegexOptions.None : RegexOptions.IgnoreCase);
                var match = Regex.Match(content, pattern, options, TimeSpan.FromMilliseconds(200));
                if (match.Success) (index, length) = (match.Index, match.Length);
            }
            catch (Exception ex) when (ex is ArgumentException or RegexMatchTimeoutException) { }
        }
        else if (content.IndexOf(pattern, caseSensitive ? StringComparison.Ordinal : StringComparison.OrdinalIgnoreCase) is >= 0 and var found)
        {
            (index, length) = (found, pattern.Length);
        }

        return (index, length);
    }

    internal static string Excerpt(string content, int index, int length, int radius = 150)
    {
        var start = Math.Max(0, index - radius);
        var end = Math.Min(content.Length, index + length + radius);
        // Never cut a surrogate pair in half.
        if (start > 0 && char.IsLowSurrogate(content[start])) start++;
        if (end < content.Length && end > start && char.IsHighSurrogate(content[end - 1])) end--;
        return (start > 0 ? "…" : "") + content[start..end] + (end < content.Length ? "…" : "");
    }

    /// <summary>The whole line of <paramref name="text"/> that contains the character at <paramref name="index"/>.</summary>
    internal static string LineAt(string text, int index)
    {
        index = Math.Clamp(index, 0, text.Length);
        var start = index == 0 ? 0 : text.LastIndexOf('\n', index - 1) + 1;
        var end = text.IndexOf('\n', index);
        return text[start..(end < 0 ? text.Length : end)].TrimEnd('\r');
    }
}
