using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public static class DocumentFilters
{
    /// <summary>
    /// Keeps documents whose title or repository file path contains the text; * matches any characters. The path is
    /// checked too because long titles are shortened.
    /// </summary>
    public static IQueryable<KnowledgeDocument> WithTitleOrPath(this IQueryable<KnowledgeDocument> documents, AppDbContext db, string text)
    {
        if (db.Database.IsRelational())
        {
            var like = "%" + EscapeLike(text).Replace("*", "%") + "%";
            return documents.Where(d => EF.Functions.ILike(d.Title, like, @"\") || (d.SourcePath != null && EF.Functions.ILike(d.SourcePath, like, @"\")));
        }
        foreach (var part in text.ToLowerInvariant().Split('*', StringSplitOptions.RemoveEmptyEntries))
            documents = documents.Where(d => d.Title.ToLower().Contains(part) || (d.SourcePath != null && d.SourcePath.ToLower().Contains(part)));
        return documents;
    }

    /// <summary>Escapes the wildcards of a LIKE pattern whose escape character is a backslash.</summary>
    internal static string EscapeLike(string text) => text.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_");
}
