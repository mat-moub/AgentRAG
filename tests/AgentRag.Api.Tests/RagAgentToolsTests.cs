using System.Text.Json;
using AgentRag.Api.Services;
using Microsoft.Extensions.AI;

/// <summary>The tools the chat agent gives to the model: their answers, their limits and what they may reach.</summary>
public class RagAgentToolsTests
{
    [Fact]
    public async Task Create_OffersSourceAndWikiTools()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        Assert.Equal(["grep_passages", "read_passages", "search_knowledge_base", "wiki_graph", "wiki_read_page", "wiki_search"],
            (await ToolsAsync(db, library)).Keys.Order());
    }

    [Fact]
    public async Task GrepPassages_ReturnsReadableMatches_AndRecordsTheirDocuments()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();
        var ledger = new SourceLedger();
        var tools = await ToolsAsync(db, library, sources: ledger);

        var found = await CallAsync(tools["grep_passages"], new() { ["pattern"] = " ship free " });
        var hidden = await CallAsync(tools["grep_passages"], new() { ["pattern"] = "confidential" });

        Assert.Equal(library.SpecId, found.GetProperty("matches")[0].GetProperty("documentId").GetInt32());
        Assert.Equal(library.SpecId, ledger.Resolve("Order spec"));
        Assert.Equal(0, hidden.GetProperty("totalPassages").GetInt32());
    }

    [Theory]
    [InlineData("a")]
    [InlineData("   ")]
    public async Task GrepPassages_PatternOutOfBounds_ReturnsAnError(string pattern)
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        var answer = await CallAsync((await ToolsAsync(db, library))["grep_passages"], new() { ["pattern"] = pattern });

        Assert.Equal("Provide a pattern of 2 to 200 characters.", answer.GetProperty("error").GetString());
    }

    [Fact]
    public async Task ReadPassages_ClampsTheRange_AndRecordsTheDocument()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();
        var ledger = new SourceLedger();
        var tools = await ToolsAsync(db, library, sources: ledger);

        var range = await CallAsync(tools["read_passages"], new() { ["documentId"] = library.SpecId, ["from"] = -3, ["count"] = 99 });

        Assert.Equal((1, 2), (range.GetProperty("firstPassage").GetInt32(), range.GetProperty("lastPassage").GetInt32()));
        Assert.Equal(library.SpecId, ledger.Resolve("Order spec"));
    }

    [Fact]
    public async Task ReadPassages_OutsideTheUsersReachOrTheChatFolder_ReturnsAnError()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();
        var reader = await ToolsAsync(db, library);
        var scoped = await ToolsAsync(db, library, WikiLibrary.Owner, folderId: library.HiddenFolderId);

        var forbidden = await CallAsync(reader["read_passages"], new() { ["documentId"] = library.SecretId, ["from"] = 1 });
        var outside = await CallAsync(scoped["read_passages"], new() { ["documentId"] = library.SpecId, ["from"] = 1 });

        Assert.Equal("This document is unavailable.", forbidden.GetProperty("error").GetString());
        Assert.Equal("This document is unavailable.", outside.GetProperty("error").GetString());
    }

    [Fact]
    public async Task WikiSearch_ReturnsPagesOfTheWikisInScope()
    {
        using var library = await BuiltAsync();
        await using var db = library.Open();
        var query = new Dictionary<string, object?> { ["query"] = "checkout" };

        var found = await CallAsync((await ToolsAsync(db, library, folderId: library.ParentId))["wiki_search"], new(query));
        var outside = await CallAsync((await ToolsAsync(db, library, WikiLibrary.Owner, folderId: library.HiddenFolderId))["wiki_search"], new(query));
        var stranger = await CallAsync((await ToolsAsync(db, library, WikiLibrary.Stranger))["wiki_search"], new(query));

        var wiki = Assert.Single(found.GetProperty("wikis").EnumerateArray());
        Assert.Equal(library.WikiId, wiki.GetProperty("wikiId").GetInt32());
        Assert.Contains(wiki.GetProperty("pages").EnumerateArray(), p => p.GetProperty("slug").GetString() == "order-checkout");
        Assert.Equal(0, outside.GetProperty("wikis").GetArrayLength());
        Assert.Equal(0, stranger.GetProperty("wikis").GetArrayLength());
    }

    [Fact]
    public async Task WikiSearch_EmptyQuery_ReturnsAnError()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        var answer = await CallAsync((await ToolsAsync(db, library))["wiki_search"], new() { ["query"] = " " });

        Assert.Equal("Provide a non-empty query of at most 8,000 characters.", answer.GetProperty("error").GetString());
    }

    [Fact]
    public async Task WikiReadPage_ReturnsThePage_AndRecordsItsSourcesAsLeads()
    {
        using var library = await BuiltAsync();
        await using var db = library.Open();
        var ledger = new SourceLedger();
        var tools = await ToolsAsync(db, library, sources: ledger);

        var answer = await CallAsync(tools["wiki_read_page"], new() { ["wikiId"] = library.WikiId, ["slug"] = "order-checkout" });

        Assert.Equal("Order checkout", answer.GetProperty("page").GetProperty("title").GetString());
        Assert.Equal(library.SpecId, ledger.Resolve("Order spec"));
    }

    [Fact]
    public async Task WikiReadPage_UnknownPageOrWikiOutOfScope_ReturnsAnError()
    {
        using var library = await BuiltAsync();
        await using var db = library.Open();
        var reader = await ToolsAsync(db, library);
        var scoped = await ToolsAsync(db, library, WikiLibrary.Owner, folderId: library.HiddenFolderId);

        var unknown = await CallAsync(reader["wiki_read_page"], new() { ["wikiId"] = library.WikiId, ["slug"] = "ghost-page" });
        var blank = await CallAsync(reader["wiki_read_page"], new() { ["wikiId"] = library.WikiId, ["slug"] = " " });
        var outside = await CallAsync(scoped["wiki_read_page"], new() { ["wikiId"] = library.WikiId, ["slug"] = "order-checkout" });

        Assert.Equal("This page is unavailable.", unknown.GetProperty("error").GetString());
        Assert.Equal("Provide a page slug of at most 200 characters.", blank.GetProperty("error").GetString());
        Assert.Equal("This item is unavailable or you no longer have access.", outside.GetProperty("error").GetString());
    }

    [Fact]
    public async Task WikiGraph_ReturnsTheLinksAroundAPageWithTheirEvidence_AndRecordsItAsLeads()
    {
        using var library = await BuiltAsync();
        await using var db = library.Open();
        var ledger = new SourceLedger();
        var tools = await ToolsAsync(db, library, sources: ledger);

        var answer = await CallAsync(tools["wiki_graph"], new() { ["wikiId"] = library.WikiId, ["slug"] = "free-shipping", ["linkKinds"] = "governs" });

        Assert.Equal("free-shipping", answer.GetProperty("pages")[0].GetProperty("id").GetString());
        var link = Assert.Single(answer.GetProperty("links").EnumerateArray());
        Assert.Equal(("order-checkout", "governs", "model"),
            (link.GetProperty("target").GetString(), link.GetProperty("kind").GetString(), link.GetProperty("origin").GetString()));
        Assert.Equal(library.SpecId, Assert.Single(answer.GetProperty("citations").EnumerateArray()).GetProperty("documentId").GetInt32());
        Assert.Equal(library.SpecId, ledger.Resolve("Order spec"));
    }

    [Fact]
    public async Task WikiGraph_UnknownKindOrWikiOutOfScope_ReturnsAnError()
    {
        using var library = await BuiltAsync();
        await using var db = library.Open();
        var arguments = new Dictionary<string, object?> { ["wikiId"] = library.WikiId, ["slug"] = "free-shipping" };
        var scoped = await ToolsAsync(db, library, WikiLibrary.Owner, folderId: library.HiddenFolderId);

        var unknown = await CallAsync((await ToolsAsync(db, library))["wiki_graph"], new(arguments) { ["linkKinds"] = "mentions" });
        var outside = await CallAsync(scoped["wiki_graph"], new(arguments));

        Assert.StartsWith("Link kinds are: implements", unknown.GetProperty("error").GetString());
        Assert.Equal("This item is unavailable or you no longer have access.", outside.GetProperty("error").GetString());
    }

    private static async Task<WikiLibrary> BuiltAsync()
    {
        var library = new WikiLibrary();
        await library.BuildAsync();
        return library;
    }

    private static async Task<Dictionary<string, AIFunction>> ToolsAsync(WikiTestDb db, WikiLibrary library, string user = WikiLibrary.Reader,
        int? folderId = null, SourceLedger? sources = null)
    {
        using var client = new ToolCapturingClient();
        var agent = TestServices.Agents(client, db).Create(user, folderId, sources);
        await agent.RunAsync("Question");
        return client.Tools.ToDictionary(t => t.Name);
    }

    private static async Task<JsonElement> CallAsync(AIFunction tool, Dictionary<string, object?> arguments) =>
        JsonElement.Parse((await tool.InvokeAsync(new AIFunctionArguments(arguments)))!.ToString()!);

    private sealed class ToolCapturingClient : IChatClient
    {
        public IReadOnlyList<AIFunction> Tools { get; private set; } = [];

        public Task<ChatResponse> GetResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default)
        {
            Tools = [.. options!.Tools!.OfType<AIFunction>()];
            return Task.FromResult(new ChatResponse(new ChatMessage(ChatRole.Assistant, "Answer")));
        }

        public IAsyncEnumerable<ChatResponseUpdate> GetStreamingResponseAsync(IEnumerable<ChatMessage> messages, ChatOptions? options = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public object? GetService(Type serviceType, object? serviceKey = null) => null;
        public void Dispose() { }
    }
}
