using AgentRag.Api.Services;

public class WikiBenchmarkVerdictTests
{
    private static BenchmarkPair Pair(int without, int with, int factsWithout = 2, int factsWith = 2) =>
        new(new(without, 4, 1000, 0.01m, factsWithout), new(with, 2, 500, 0.02m, factsWith), 2);

    private static string Verdict(params (int Without, int With)[] times) => WikiBenchmarkVerdict.Compute([.. times.Select(t => Pair(t.Without, t.With))])!.Verdict;

    [Fact]
    public void Compute_NoMeasure_HasNoSummary() => Assert.Null(WikiBenchmarkVerdict.Compute([]));

    [Fact]
    public void Compute_SummarizesBothSides()
    {
        var summary = WikiBenchmarkVerdict.Compute([Pair(1000, 500), Pair(2000, 1000, 1), Pair(9000, 9500), Pair(3000, 6000)])!;

        Assert.Equal((4, 2, 1, 8), (summary.Questions, summary.Faster, summary.Slower, summary.ExpectedFacts));
        // The median, so the one slow answer does not decide.
        Assert.Equal((2500, 3500), (summary.Without.DurationMs, summary.With.DurationMs));
        Assert.Equal((4, 2, 1000, 500), (summary.Without.ToolCalls, summary.With.ToolCalls, summary.Without.InputTokens, summary.With.InputTokens));
        Assert.Equal((0.01m, 0.02m), (summary.Without.MeanCostUsd, summary.With.MeanCostUsd));
        Assert.Equal((7, 8), (summary.Without.FoundFacts, summary.With.FoundFacts));
    }

    [Fact]
    public void Verdict_IsFasterFromAGapOf15Percent()
    {
        Assert.Equal(WikiBenchmarkVerdict.Faster, Verdict((1000, 850), (1000, 850), (1000, 850), (1000, 850)));
        Assert.Equal(WikiBenchmarkVerdict.Unclear, Verdict((1000, 860), (1000, 860), (1000, 860), (1000, 860)));
    }

    [Fact]
    public void Verdict_IsSlowerWhenTheGraphCostsTime() =>
        Assert.Equal(WikiBenchmarkVerdict.Slower, Verdict((1000, 1200), (1000, 1200), (1000, 1000), (1000, 1200)));

    [Fact]
    public void Verdict_UnevenGains_AreUnclear() =>
        Assert.Equal(WikiBenchmarkVerdict.Unclear, Verdict((9000, 1000), (9000, 1000), (9000, 1000), (1000, 2000), (1000, 2000)));

    [Fact]
    public void Verdict_FewerFactsWithTheGraph_NeverWinsOnSpeed()
    {
        var summary = WikiBenchmarkVerdict.Compute([Pair(1000, 100), Pair(1000, 100), Pair(1000, 100), Pair(1000, 100, 2, 1)])!;

        Assert.Equal(WikiBenchmarkVerdict.LessAccurate, summary.Verdict);
    }

    [Fact]
    public void Verdict_NeedsFourQuestions() => Assert.Equal(WikiBenchmarkVerdict.Unclear, Verdict((1000, 100), (1000, 100), (1000, 100)));
}
