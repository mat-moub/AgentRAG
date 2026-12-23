using System.Text;

namespace AgentRag.Api.Services;

/// <summary>Splits texts into passages and joins passages back into text. Passage limits are part of the stored data.</summary>
public static class PassageText
{
    /// <summary>Characters of a prose passage.</summary>
    public const int ChunkSize = 800;
    /// <summary>Characters a prose passage repeats from the one before.</summary>
    public const int ChunkOverlap = 100;
    /// <summary>Most characters of a passage split on line ends.</summary>
    public const int LineChunkSize = 1500;

    public static IReadOnlyList<string> Chunk(string text, int size = ChunkSize, int overlap = ChunkOverlap) => [.. Split(text, size, overlap)];

    /// <summary>The passages of <see cref="Chunk"/>, cut as they are read, so those of a large text are never all in memory.</summary>
    public static IEnumerable<string> Split(string text, int size = ChunkSize, int overlap = ChunkOverlap)
    {
        text = text.Trim();
        for (var start = 0; start < text.Length; start += size - overlap)
        {
            var len = Math.Min(size, text.Length - start);
            yield return text.Substring(start, len);
            if (start + len >= text.Length) break;
        }
    }

    /// <summary>Number of passages <see cref="Split"/> makes, without cutting them.</summary>
    public static int Count(string text, int size = ChunkSize, int overlap = ChunkOverlap)
    {
        var length = text.AsSpan().Trim().Length;
        if (length <= size) return length == 0 ? 0 : 1;
        var step = size - overlap;
        return 1 + ((length - size + step - 1) / step);
    }

    /// <summary>Rebuilds the text covered by consecutive chunks, removing the overlap added by <see cref="Chunk"/>.</summary>
    /// <param name="continuation">True when these chunks follow chunks already reconstructed, so the first one's overlap is dropped too.</param>
    public static string ReconstructText(IReadOnlyList<string> chunks, bool continuation = false, int overlap = ChunkOverlap)
    {
        var text = new StringBuilder();
        for (var i = 0; i < chunks.Count; i++)
            text.Append(i == 0 && !continuation ? chunks[i] : chunks[i].AsSpan(Math.Clamp(overlap, 0, chunks[i].Length)));
        return text.ToString();
    }

    /// <summary>
    /// Splits source code and other line-oriented text on line ends, without overlap, so each passage knows its
    /// first line and joining the passages gives back the exact text. A single line longer than
    /// <paramref name="size"/> is cut into several passages that share its line number.
    /// </summary>
    public static IReadOnlyList<(string Content, int StartLine)> ChunkLines(string text, int size = LineChunkSize)
    {
        var chunks = new List<(string, int)>();
        var (start, startLine, line) = (0, 1, 1);
        for (var position = 0; position < text.Length;)
        {
            var newline = text.IndexOf('\n', position);
            var end = newline < 0 ? text.Length : newline + 1;
            // Close the current passage before a line that would overflow it.
            if (end - start > size && position > start)
            {
                chunks.Add((text[start..position], startLine));
                (start, startLine) = (position, line);
            }
            // A line too long for one passage: emit full-size pieces, never splitting a surrogate pair.
            while (end - start > size)
            {
                var cut = start + size;
                if (char.IsHighSurrogate(text[cut - 1])) cut--;
                chunks.Add((text[start..cut], startLine));
                start = cut;
            }
            position = end;
            line++;
        }
        if (start < text.Length) chunks.Add((text[start..], startLine));
        return chunks;
    }
}
