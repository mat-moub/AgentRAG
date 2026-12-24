using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.AI;

namespace AgentRag.Api.Services;

/// <summary>
/// One tool call of the agent while it answers, as the chat shows it: what it looks for or reads, then what it found.
/// A call is sent twice under the same id: when the model makes it (status "running"), then with its outcome.
/// </summary>
/// <param name="Id">The call's id, shared by its two events.</param>
/// <param name="Tool">The tool's name: grep_passages, search_knowledge_base, read_passages, wiki_search, wiki_read_page, wiki_graph.</param>
/// <param name="Status">"running", "done" or "failed".</param>
/// <param name="Query">The search query, grep pattern or wiki query.</param>
/// <param name="Exhaustive">True for an exhaustive semantic search.</param>
/// <param name="Document">Title of the document read; known once read_passages returns.</param>
/// <param name="From">First passage read.</param>
/// <param name="To">Last passage read; the requested range until the call returns.</param>
/// <param name="Page">Title of the wiki page read or looked around, or its slug until the call returns.</param>
/// <param name="Results">Passages, matches or wiki pages found.</param>
public record ChatStep(string Id, string Tool, string Status, string? Query = null, bool Exhaustive = false, string? Document = null,
    int? From = null, int? To = null, string? Page = null, int? Results = null);

/// <summary>
/// Turns the function calls and results streamed by the agent into <see cref="ChatStep"/>s. Only names, queries, titles and
/// counts leave the server: never the retrieved text, which is the answer's business.
/// </summary>
public static class ChatSteps
{
    /// <summary>The step a function call starts.</summary>
    public static ChatStep FromCall(FunctionCallContent call)
    {
        var arguments = call.Arguments;
        var from = Integer(arguments, "from");
        var count = Integer(arguments, "count");
        return new(call.CallId, call.Name, "running",
            Query: Text(arguments, "query") ?? Text(arguments, "pattern"),
            Exhaustive: Integer(arguments, "exhaustive") == 1,
            From: from, To: from is { } first ? first + Math.Clamp(count ?? 3, 1, 10) - 1 : null,
            Page: Text(arguments, "slug"));
    }

    /// <summary>The outcome of a call, read from the tool's JSON result; a tool that reports an error has failed.</summary>
    public static ChatStep FromResult(ChatStep call, FunctionResultContent result)
    {
        if (result.Exception is not null || Json(result.Result) is not { ValueKind: JsonValueKind.Object } json || json.TryGetProperty("error", out _))
            return call with { Status = "failed" };
        var done = call with { Status = "done" };
        return call.Tool switch
        {
            "search_knowledge_base" => done with { Results = Length(json, "passages") },
            "grep_passages" => done with { Results = Number(json, "totalPassages") },
            "read_passages" => done with
            {
                Document = String(json, "documentTitle"),
                From = Number(json, "firstPassage") ?? call.From,
                To = Number(json, "lastPassage") ?? call.To,
            },
            "wiki_search" => done with { Results = WikiPages(json) },
            "wiki_read_page" => done with { Page = json.TryGetProperty("page", out var page) ? String(page, "title") ?? call.Page : call.Page },
            // The page the graph is around comes first.
            "wiki_graph" => done with
            {
                Page = Length(json, "pages") > 0 ? String(json.GetProperty("pages")[0], "label") ?? call.Page : call.Page,
                Results = Length(json, "links"),
            },
            _ => done,
        };
    }

    // Tools return a JSON string, which the function layer may hand back as text or as a JSON element.
    private static JsonElement? Json(object? value)
    {
        var text = value switch
        {
            string s => s,
            JsonElement { ValueKind: JsonValueKind.String } element => element.GetString(),
            JsonElement element => element.GetRawText(),
            _ => null,
        };
        if (text is null) return null;
        try
        {
            using var document = JsonDocument.Parse(text);
            return document.RootElement.Clone();
        }
        catch (JsonException) { return null; }
    }

    private static int? WikiPages(JsonElement json)
    {
        if (!json.TryGetProperty("wikis", out var wikis) || wikis.ValueKind != JsonValueKind.Array) return null;
        return wikis.EnumerateArray().Sum(wiki => Length(wiki, "pages") ?? 0);
    }

    private static int? Length(JsonElement json, string name) =>
        json.TryGetProperty(name, out var array) && array.ValueKind == JsonValueKind.Array ? array.GetArrayLength() : null;

    private static string? String(JsonElement json, string name) =>
        json.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static int? Number(JsonElement json, string name) =>
        json.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var n) ? n : null;

    private static string? Text(IDictionary<string, object?>? arguments, string name)
    {
        if (arguments?.TryGetValue(name, out var value) != true) return null;
        return value switch
        {
            string s when !string.IsNullOrWhiteSpace(s) => s.Trim(),
            JsonElement { ValueKind: JsonValueKind.String } e when !string.IsNullOrWhiteSpace(e.GetString()) => e.GetString()!.Trim(),
            _ => null,
        };
    }

    // Integer value of an argument; true counts as 1 so that flags read the same way.
    private static int? Integer(IDictionary<string, object?>? arguments, string name)
    {
        if (arguments?.TryGetValue(name, out var value) != true) return null;
        return value switch
        {
            int i => i,
            long l => (int)l,
            bool b => b ? 1 : 0,
            string s when int.TryParse(s, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) => n,
            JsonElement { ValueKind: JsonValueKind.Number } e when e.TryGetInt32(out var n) => n,
            JsonElement { ValueKind: JsonValueKind.True } => 1,
            JsonElement { ValueKind: JsonValueKind.False } => 0,
            _ => null,
        };
    }
}
