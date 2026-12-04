using AgentRag.Api.Services;

public class CitedSourcesTests
{
    [Fact]
    public void Parse_ReadsEachCitationWithItsTitlesAndPassages_InOrder()
    {
        var answer = "Up to three days [Employee handbook · passage 3], with equipment refunded "
            + "[Employee handbook · passages 4–5; Data protection policy · passage 1]. See also [the guide](https://example.com) and [note].";

        var citations = Citations.Parse(answer);

        Assert.Equal(["[Employee handbook · passage 3]", "[Employee handbook · passages 4–5; Data protection policy · passage 1]"],
            citations.Select(c => c.Text));
        Assert.Equal([("Employee handbook", 3)], citations[0].References);
        Assert.Equal([("Employee handbook", 4), ("Employee handbook", 5), ("Data protection policy", 1)], citations[1].References);
    }

    [Theory]
    [InlineData("[Guide du salarié · passage 12]", "Guide du salarié", new[] { 12 })]
    [InlineData("[Manual del empleado · pasajes 2 y 4]", "Manual del empleado", new[] { 2, 4 })]
    [InlineData("[Guide · passages 2, 5 and 7]", "Guide", new[] { 2, 5, 7 })]
    [InlineData("[src/App.cs · Passage 1]", "src/App.cs", new[] { 1 })]
    [InlineData("[`.github/plan.md` · passages 5–7]", ".github/plan.md", new[] { 5, 6, 7 })]
    [InlineData("[**Guide** · passage 2]", "Guide", new[] { 2 })]
    [InlineData("[« Guide du salarié » · passage 2]", "Guide du salarié", new[] { 2 })]
    public void Parse_AcceptsTheWordingsOfEveryLanguage(string text, string title, int[] passages)
    {
        var citation = Assert.Single(Citations.Parse(text));

        Assert.All(citation.References, reference => Assert.Equal(title, reference.Title));
        Assert.Equal(passages, citation.References.Select(r => r.Passage));
    }

    [Theory]
    [InlineData("2–40", new[] { 2 })]
    [InlineData("5-3", new[] { 5 })]
    [InlineData("0, 3, 3", new[] { 3 })]
    public void Numbers_IgnoresWideOrReversedRangesAndRepeats(string text, int[] expected) =>
        Assert.Equal(expected, Citations.Numbers(text));

    [Fact]
    public void Ledger_ResolvesATitleToTheOneDocumentReturned_AndNothingWhenShared()
    {
        var ledger = new SourceLedger();
        ledger.Record(4, "Guide");
        ledger.Record(4, "guide ");
        ledger.Record(7, "Policy");
        ledger.Record(8, "Policy");

        Assert.Equal(4, ledger.Resolve("GUIDE"));
        Assert.Null(ledger.Resolve("Policy"));
        Assert.Null(ledger.Resolve("Unknown"));
    }
}
