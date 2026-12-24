using System.Text.Json;
using AgentRag.Api.Services;
using Microsoft.Extensions.AI;

public class ChatStepsTests
{
    [Fact]
    public void FromCall_Search_KeepsQueryAndExhaustiveFlag()
    {
        var step = ChatSteps.FromCall(new("c1", "search_knowledge_base", new Dictionary<string, object?> { ["query"] = " amortissement LMNP ", ["exhaustive"] = true }));
        Assert.Equal(new ChatStep("c1", "search_knowledge_base", "running", Query: "amortissement LMNP", Exhaustive: true), step);
    }

    [Fact]
    public void FromCall_ReadPassages_ComputesTheRequestedRange_FromJsonArguments()
    {
        var arguments = JsonSerializer.Deserialize<Dictionary<string, object?>>("""{"documentId":4,"from":11,"count":2}""");
        var step = ChatSteps.FromCall(new("c2", "read_passages", arguments));
        Assert.Equal((11, 12), (step.From, step.To));
    }

    [Fact]
    public void FromCall_ReadPassages_ClampsTheCountLikeTheTool()
    {
        var step = ChatSteps.FromCall(new("c3", "read_passages", new Dictionary<string, object?> { ["documentId"] = 4, ["from"] = 5, ["count"] = 50 }));
        Assert.Equal(14, step.To);
    }

    [Theory]
    [InlineData("search_knowledge_base", """{"passages":[{"content":"secret"},{"content":"secret"}]}""", 2)]
    [InlineData("grep_passages", """{"totalPassages":37,"documents":[],"matches":[]}""", 37)]
    [InlineData("wiki_search", """{"wikis":[{"pages":[{},{}]},{"pages":[{}]}]}""", 3)]
    public void FromResult_CountsWhatTheToolFound(string tool, string json, int results)
    {
        var step = ChatSteps.FromResult(new("c", tool, "running"), new FunctionResultContent("c", json));
        Assert.Equal("done", step.Status);
        Assert.Equal(results, step.Results);
    }

    [Fact]
    public void FromResult_ReadPassages_NamesTheDocumentAndRangeRead_WithoutItsText()
    {
        var json = JsonSerializer.SerializeToElement("""{"documentId":4,"documentTitle":"scratch/legifrance-imposition-lmnp.txt","firstPassage":10,"lastPassage":12,"text":"secret"}""");
        var step = ChatSteps.FromResult(new("c", "read_passages", "running", From: 11, To: 13), new FunctionResultContent("c", json));
        Assert.Equal(new ChatStep("c", "read_passages", "done", Document: "scratch/legifrance-imposition-lmnp.txt", From: 10, To: 12), step);
    }

    [Fact]
    public void FromResult_WikiGraph_NamesThePageItIsAroundAndCountsItsLinks()
    {
        var step = ChatSteps.FromResult(new("c", "wiki_graph", "running", Page: "lmnp"),
            new FunctionResultContent("c", """{"pages":[{"id":"lmnp","label":"Régime LMNP"},{"id":"x","label":"X"}],"links":[{},{}]}"""));
        var empty = ChatSteps.FromResult(new("c", "wiki_graph", "running", Page: "lmnp"), new FunctionResultContent("c", """{"pages":[],"links":[]}"""));

        Assert.Equal(("done", "Régime LMNP", 2), (step.Status, step.Page, step.Results));
        Assert.Equal(("lmnp", 0), (empty.Page, empty.Results));
    }

    [Fact]
    public void FromResult_WikiReadPage_UsesThePageTitle()
    {
        var step = ChatSteps.FromResult(new("c", "wiki_read_page", "running", Page: "lmnp"), new FunctionResultContent("c", """{"page":{"title":"Régime réel LMNP"}}"""));
        Assert.Equal("Régime réel LMNP", step.Page);
    }

    [Theory]
    [InlineData("""{"error":"This item is unavailable or you no longer have access."}""")]
    [InlineData("not json")]
    public void FromResult_ErrorOrUnreadableResult_IsFailed(string json)
    {
        var step = ChatSteps.FromResult(new("c", "read_passages", "running"), new FunctionResultContent("c", json));
        Assert.Equal("failed", step.Status);
    }

    [Fact]
    public void FromResult_Exception_IsFailed()
    {
        var step = ChatSteps.FromResult(new("c", "grep_passages", "running"), new FunctionResultContent("c", null) { Exception = new InvalidOperationException() });
        Assert.Equal("failed", step.Status);
    }
}
