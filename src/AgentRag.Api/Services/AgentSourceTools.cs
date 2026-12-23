using System.ComponentModel;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>The agent's tools on documents, limited to what one user can read in the folder of one conversation.</summary>
/// <param name="sources">Records the documents the tools return, when given.</param>
internal sealed class AgentSourceTools(PassageGrep grep, PassageSearch search, DocumentReader reader, string userId, int? folderId,
    SourceLedger? sources, CancellationToken ct)
{
    public IEnumerable<AITool> All =>
    [
        AIFunctionFactory.Create(GrepPassages, "grep_passages"),
        AIFunctionFactory.Create(SearchKnowledgeBase, "search_knowledge_base"),
        AIFunctionFactory.Create(ReadPassages, "read_passages")
    ];

    [Description("Search the user's indexed documents before answering substantive questions, including follow-ups. Returns passage content, document titles, document IDs and one-based passage numbers for precise citations. Reformulate the query if the results do not answer the question.")]
    public async Task<string> SearchKnowledgeBase(
        [Description("A self-contained query describing the facts to find, with context from the conversation when needed.")] string query,
        [Description("True for a slower exact search over every passage. Use only after grep_passages and a normal search were insufficient.")] bool exhaustive = false)
    {
        var results = await search.SearchAsync(userId, query, top: exhaustive ? 10 : 6, ct: ct, folderId: folderId, exact: exhaustive);
        foreach (var result in results) sources?.Record(result.DocumentId, result.DocumentTitle);
        return Format(results);
    }

    [Description("Find passages that literally contain a term, acronym, reference number or exact phrase. Fast; use it first. Returns the total number of matching passages, the documents with the most matches, and excerpts with document IDs and one-based passage numbers.")]
    public async Task<string> GrepPassages(
        [Description("Short distinctive text to find, 2 to 200 characters. Not a question.")] string pattern,
        [Description("True to treat the pattern as a PostgreSQL regular expression.")] bool regex = false)
    {
        if (string.IsNullOrWhiteSpace(pattern) || pattern.Trim().Length is < 2 or > 200)
            return AgentTools.Serialize(new { error = "Provide a pattern of 2 to 200 characters." });
        try
        {
            var found = await grep.GrepAsync(userId, pattern.Trim(), regex, limit: 10, ct: ct, folderId: folderId);
            foreach (var match in found.Matches) sources?.Record(match.DocumentId, match.DocumentTitle);
            foreach (var document in found.Documents) sources?.Record(document.DocumentId, document.DocumentTitle);
            return AgentTools.Serialize(found);
        }
        catch (InvalidPatternException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    [Description("Read consecutive passages of one document as continuous text, to see a search or grep result in full with what precedes and follows it.")]
    public async Task<string> ReadPassages(
        [Description("Document ID returned by a search or grep result.")] int documentId,
        [Description("One-based number of the first passage to read.")] int from,
        [Description("Number of passages, between 1 and 10.")] int count = 3)
    {
        // The chat can be scoped to a folder, so only documents inside that scope may be read.
        try
        {
            var range = await reader.ReadPassagesAsync(userId, documentId, Math.Max(from, 1), Math.Clamp(count, 1, 10), ct, folderId);
            sources?.Record(range.DocumentId, range.DocumentTitle);
            return AgentTools.Serialize(range);
        }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    internal static string Format(IReadOnlyList<SearchResult> results) => AgentTools.Serialize(new { passages = results });
}
