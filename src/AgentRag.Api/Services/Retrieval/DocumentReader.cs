using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="FirstLine">One-based line of the file where the text starts; null for documents that are not split on line ends.</param>
/// <param name="LastLine">One-based line of the file where the text ends; null for documents that are not split on line ends.</param>
public record PassageRange(int DocumentId, string DocumentTitle, int FirstPassage, int LastPassage, int TotalPassages, string Text,
    int? FirstLine = null, int? LastLine = null);
/// <param name="Passage">One-based passage holding the line, to read with read_passages.</param>
public record OutlineEntry(int Line, int Passage, string Text);
/// <param name="Entries">Declarations of a code file, or headings of a Markdown document, in order.</param>
/// <param name="Truncated">True when the document has more entries than were returned.</param>
public record DocumentOutline(int DocumentId, string DocumentTitle, int TotalLines, int TotalPassages, IReadOnlyList<OutlineEntry> Entries, bool Truncated);

/// <summary>Reads documents the user can access: their passages, their outline, and the document behind a file path.</summary>
public class DocumentReader(AppDbContext db, LibraryAccess access)
{
    /// <summary>Returns consecutive passages of one document as continuous text, without the chunk overlap.</summary>
    /// <param name="from">One-based number of the first passage.</param>
    /// <param name="line">One-based line of a code file: reading starts at the passage holding it, instead of <paramref name="from"/>.</param>
    public async Task<PassageRange> ReadPassagesAsync(string userId, int documentId, int from = 1, int count = 5,
        CancellationToken ct = default, int? folderId = null, int? line = null)
    {
        var documents = await access.ReadableDocumentsAsync(userId, folderId, documentId, ct);
        var document = await documents.Select(d => new { d.Title, d.PassageOverlap, Total = d.Chunks.Count }).SingleOrDefaultAsync(ct)
            ?? throw new LibraryException(404, "This document is unavailable.");
        if (line is { } wanted)
        {
            var holding = await db.Chunks.AsNoTracking().Where(c => c.DocumentId == documentId && c.StartLine != null && c.StartLine <= wanted)
                .MaxAsync(c => (int?)c.Index, ct);
            from = (holding ?? 0) + 1;
        }
        var passages = await db.Chunks.AsNoTracking()
            .Where(c => c.DocumentId == documentId && c.Index >= from - 1 && c.Index < from - 1 + count)
            .OrderBy(c => c.Index).Select(c => new { c.Content, c.StartLine }).ToListAsync(ct);
        var text = PassageText.ReconstructText(passages.Select(p => p.Content).ToList(), overlap: document.PassageOverlap);
        var firstLine = passages.FirstOrDefault()?.StartLine;
        return new(documentId, document.Title, from, from + passages.Count - 1, document.Total, text, firstLine,
            firstLine is { } first ? first + text.AsSpan().TrimEnd('\n').Count('\n') : null);
    }

    public const int MaxOutlineEntries = 300;

    /// <summary>
    /// Lists the declarations of a code file (classes, functions, constants, routes) or the headings of a Markdown
    /// document, each with its line and passage, so a reader opens only the passage it needs.
    /// </summary>
    public async Task<DocumentOutline> OutlineAsync(string userId, int documentId, CancellationToken ct = default, int? folderId = null,
        int max = MaxOutlineEntries)
    {
        var documents = await access.ReadableDocumentsAsync(userId, folderId, documentId, ct);
        var document = await documents.Select(d => new { d.Title, d.PassageOverlap, Text = d.Text != null ? d.Text.Content : null })
            .SingleOrDefaultAsync(ct) ?? throw new LibraryException(404, "This document is unavailable.");
        var passages = await db.Chunks.AsNoTracking().Where(c => c.DocumentId == documentId).OrderBy(c => c.Index)
            .Select(c => new { c.Content, c.StartLine }).ToListAsync(ct);
        var text = document.Text ?? PassageText.ReconstructText(passages.Select(p => p.Content).ToList(), overlap: document.PassageOverlap);
        var starts = passages.Select(p => p.StartLine).ToList();
        var byLine = starts.Count > 0 && starts.All(s => s is not null);
        var found = byLine ? CodeMap.Outline(text, max + 1).Select(o => (o.Line, Offset: 0, o.Text)).ToList() : Headings(text, max + 1);
        var stride = Math.Max(PassageText.ChunkSize - document.PassageOverlap, 1);
        var entries = found.Take(max).Select(o => new OutlineEntry(o.Line,
            byLine ? starts.FindLastIndex(s => s <= o.Line) + 1 : Math.Min(o.Offset / stride, Math.Max(passages.Count - 1, 0)) + 1,
            o.Text)).ToList();
        return new(documentId, document.Title, text.Length == 0 ? 0 : text.AsSpan().TrimEnd('\n').Count('\n') + 1, passages.Count,
            entries, found.Count > max);
    }

    /// <summary>Markdown headings with their line and character offset.</summary>
    internal static List<(int Line, int Offset, string Text)> Headings(string text, int max)
    {
        var headings = new List<(int, int, string)>();
        var (line, offset, fenced) = (0, 0, false);
        foreach (var raw in text.Split('\n'))
        {
            line++;
            var value = raw.TrimEnd('\r');
            // Lines inside a fenced code block are code, not headings: "# comment" in a shell sample stays out.
            if (value.TrimStart().StartsWith("```", StringComparison.Ordinal)) fenced = !fenced;
            else if (!fenced && value.StartsWith('#') && value.TrimStart('#').StartsWith(' ') && value.Length - value.TrimStart('#').Length <= 6)
                headings.Add((line, offset, WikiText.Truncate(value.Trim(), 160)));
            if (headings.Count == max) break;
            offset += raw.Length + 1;
        }
        return headings;
    }

    /// <summary>
    /// Finds the readable document holding a repository file from its path, or the end of it at a folder boundary
    /// ("services/OrderService.cs"). An exact path wins; several candidates are reported so the caller can say more.
    /// </summary>
    public async Task<int> ResolvePathAsync(string userId, string path, CancellationToken ct = default, int? folderId = null)
    {
        var relative = path.Trim().Replace('\\', '/').TrimStart('/');
        if (relative.Length == 0) throw new LibraryException(400, "Give a file path.");
        var tail = "/" + relative;
        var documents = await access.ReadableDocumentsAsync(userId, folderId, null, ct);
#pragma warning disable CA1310 // EF Core translates EndsWith(string) to SQL; the StringComparison overload is not translatable.
        var found = await documents.Where(d => d.SourcePath == relative || (d.SourcePath != null && d.SourcePath.EndsWith(tail)) || d.Title == relative)
#pragma warning restore CA1310
            .OrderBy(d => d.Id).Select(d => new { d.Id, Path = d.SourcePath ?? d.Title }).Take(20).ToListAsync(ct);
        if (found.Count == 1) return found[0].Id;
        if (found.FirstOrDefault(f => f.Path == relative) is { } exact) return exact.Id;
        if (found.Count == 0) throw new LibraryException(404, "No readable document has this path.");
        throw new LibraryException(400, "Several files end with this path: " + string.Join(", ", found.Take(5).Select(f => f.Path))
            + ". Give more of the path or the repository's folderId.");
    }
}
