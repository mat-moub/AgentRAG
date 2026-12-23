using System.Text.RegularExpressions;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace AgentRag.Api.Services;

/// <param name="Line">One-based line of the match in its file; null for documents that are not split on line ends.</param>
/// <param name="Definition">True when the matching line of a code file declares something (class, function, constant, route).</param>
public record GrepMatch(int DocumentId, string DocumentTitle, int PassageNumber, string Excerpt, int? Line = null, bool? Definition = null);
public record GrepDocumentCount(int DocumentId, string DocumentTitle, int Passages);
/// <param name="TotalPassages">Matching passages across all accessible documents, before paging.</param>
/// <param name="Documents">Documents with the most matching passages.</param>
/// <param name="Hint">Advice when the pattern matches too broadly to be useful.</param>
public record GrepResult(int TotalPassages, IReadOnlyList<GrepDocumentCount> Documents, IReadOnlyList<GrepMatch> Matches, string? Hint = null);

/// <summary>A grep pattern PostgreSQL refused or could not evaluate in time; the message is safe to show to the caller.</summary>
public sealed class InvalidPatternException(string message) : Exception(message);

/// <summary>Finds the passages that hold a text or match a regular expression, among the documents the user can read. No model call.</summary>
public class PassageGrep(AppDbContext db, LibraryAccess access)
{
    internal const string GrepTimeout = "SET LOCAL statement_timeout = '15s'";

    public const int MaxGrepDocuments = 20;

    /// <summary>Matches beyond this count get a hint to narrow the search.</summary>
    public const int BroadGrep = 50;

    /// <summary>Matches among which definitions are moved to the front.</summary>
    public const int DefinitionWindow = 200;

    /// <summary>Finds passages containing a literal text or matching a PostgreSQL regular expression. No embedding is generated.</summary>
    public async Task<GrepResult> GrepAsync(string userId, string pattern, bool regex = false, bool caseSensitive = false,
        int offset = 0, int limit = 20, CancellationToken ct = default, int? folderId = null, int? documentId = null, string? path = null)
    {
        var documents = await access.ReadableDocumentsAsync(userId, folderId, documentId, ct);
        var narrowed = documentId is not null || !string.IsNullOrWhiteSpace(path);
        if (!string.IsNullOrWhiteSpace(path)) documents = documents.WithTitleOrPath(db, path.Trim());
        var chunks = GrepChunks(documents, pattern, regex, caseSensitive);
        try
        {
            return await db.WithLocalSettingAsync(GrepTimeout, async () =>
            {
                var counts = await chunks.GroupBy(c => new { c.DocumentId, c.Document!.Title })
                    .Select(g => new { g.Key.DocumentId, g.Key.Title, Passages = g.Count() }).ToListAsync(ct);
                var rows = await chunks.OrderBy(c => c.DocumentId).ThenBy(c => c.Index).Take(Math.Max(offset + limit, DefinitionWindow))
                    .Select(c => new { c.DocumentId, c.Document!.Title, c.Index, c.Content, c.StartLine }).ToListAsync(ct);
                var matches = rows.Select(r =>
                {
                    var (index, length) = PassageExcerpt.Locate(r.Content, pattern, regex, caseSensitive);
                    var definition = r.StartLine is not null && CodeMap.IsDeclaration(PassageExcerpt.LineAt(r.Content, index));
                    return new GrepMatch(r.DocumentId, r.Title, r.Index + 1, PassageExcerpt.Excerpt(r.Content, index, length),
                        r.StartLine is { } first ? first + r.Content.AsSpan(0, index).Count('\n') : null, definition ? true : null);
                }).ToList();
                var total = counts.Sum(c => c.Passages);
                return new GrepResult(total,
                    counts.OrderByDescending(c => c.Passages).ThenBy(c => c.DocumentId).Take(MaxGrepDocuments)
                        .Select(c => new GrepDocumentCount(c.DocumentId, c.Title, c.Passages)).ToList(),
                    DefinitionsFirst(matches).Skip(offset).Take(limit).ToList(),
                    total > BroadGrep && !narrowed
                        ? $"{total} passages match. Narrow the search with path, folderId or documentId, or use a more specific identifier."
                        : null);
            }, ct);
        }
        catch (PostgresException ex) when (!ct.IsCancellationRequested && PatternError(ex.SqlState) is { } error)
        {
            throw error;
        }
    }

    /// <summary>The caller's mistake behind a PostgreSQL error on a grep; null when the pattern is not to blame.</summary>
    internal static InvalidPatternException? PatternError(string sqlState) => sqlState switch
    {
        PostgresErrorCodes.InvalidRegularExpression => new("The pattern is not a valid PostgreSQL regular expression."),
        PostgresErrorCodes.QueryCanceled => new("The pattern took too long to evaluate. Use a simpler or more specific pattern."),
        _ => null,
    };

    /// <summary>
    /// Moves the declarations of the first <see cref="DefinitionWindow"/> matches to the front, so a grep on a function
    /// or class name shows where it is declared before its uses. Later matches keep their order, so pages stay consistent.
    /// </summary>
    internal static IEnumerable<GrepMatch> DefinitionsFirst(IReadOnlyList<GrepMatch> matches) =>
        matches.Take(DefinitionWindow).OrderByDescending(m => m.Definition == true).Concat(matches.Skip(DefinitionWindow));

    internal IQueryable<DocumentChunk> GrepChunks(IQueryable<KnowledgeDocument> documents, string pattern, bool regex, bool caseSensitive)
    {
        var chunks = db.Chunks.AsNoTracking().Where(c => documents.Select(d => d.Id).Contains(c.DocumentId));
        // Options are written as constants so the provider can translate them to ~ and ~* with embedded flags.
        // Multiline makes ^ and $ match at line ends, so '^export function' finds declarations inside a passage.
        if (regex)
        {
            return caseSensitive
                ? chunks.Where(c => Regex.IsMatch(c.Content, pattern, RegexOptions.Multiline))
                : chunks.Where(c => Regex.IsMatch(c.Content, pattern, RegexOptions.IgnoreCase | RegexOptions.Multiline));
        }

        if (!db.Database.IsRelational())
        {
            return caseSensitive
                ? chunks.Where(c => c.Content.Contains(pattern))
                : chunks.Where(c => c.Content.ToLower().Contains(pattern.ToLower()));
        }

        var like = "%" + DocumentFilters.EscapeLike(pattern) + "%";
        return caseSensitive
            ? chunks.Where(c => EF.Functions.Like(c.Content, like, @"\"))
            : chunks.Where(c => EF.Functions.ILike(c.Content, like, @"\"));
    }
}
