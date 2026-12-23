using System.ComponentModel;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>Search tools limited to the wiki's folder. Each call uses its own scope, so calls can run in parallel.</summary>
internal sealed class WikiCodeTools(IServiceScopeFactory scopes, string userId, int folderId, CancellationToken ct)
{
    public IList<AITool> All => [AIFunctionFactory.Create(GrepPassages, "grep_passages"), AIFunctionFactory.Create(ReadPassages, "read_passages")];

    [Description("Find passages of the repositories and documents that literally contain a term, identifier or phrase. Returns excerpts with document IDs, file paths as titles, passage numbers and line numbers.")]
    public async Task<string> GrepPassages(
        [Description("Short distinctive text to find, 2 to 200 characters. Not a question.")] string pattern,
        [Description("True to treat the pattern as a PostgreSQL regular expression.")] bool regex = false)
    {
        if (string.IsNullOrWhiteSpace(pattern) || pattern.Trim().Length is < 2 or > 200) return AgentTools.Serialize(new { error = "Provide a pattern of 2 to 200 characters." });
        await using var scope = scopes.CreateAsyncScope();
        try { return AgentTools.Serialize(await scope.ServiceProvider.GetRequiredService<PassageGrep>().GrepAsync(userId, pattern.Trim(), regex, limit: 10, ct: ct, folderId: folderId)); }
        catch (Exception ex) when (ex is InvalidPatternException or LibraryException) { return AgentTools.Serialize(new { error = ex.Message }); }
    }

    [Description("Read consecutive passages of one document or file as continuous text, to confirm a grep match in context.")]
    public async Task<string> ReadPassages(
        [Description("Document ID returned by grep_passages.")] int documentId,
        [Description("One-based number of the first passage to read.")] int from,
        [Description("Number of passages, between 1 and 6.")] int count = 3)
    {
        await using var scope = scopes.CreateAsyncScope();
        try { return AgentTools.Serialize(await scope.ServiceProvider.GetRequiredService<DocumentReader>().ReadPassagesAsync(userId, documentId, Math.Max(from, 1), Math.Clamp(count, 1, 6), ct, folderId)); }
        catch (LibraryException ex) { return AgentTools.Serialize(new { error = ex.Message }); }
    }
}
