namespace AgentRag.Api.Services;

/// <summary>What one question measured, without and with the graph.</summary>
public sealed record BenchmarkPair(BenchmarkMeasure Without, BenchmarkMeasure With, int ExpectedFacts, bool HasSource = false);
public sealed record BenchmarkMeasure(int DurationMs, int ToolCalls, long InputTokens, decimal CostUsd, int FoundFacts, bool SourceCited = false);

/// <summary>One side of the comparison: medians, so that one slow answer does not decide, and sums for the facts.</summary>
public sealed record BenchmarkSide(double DurationMs, double ToolCalls, double InputTokens, decimal MeanCostUsd, int FoundFacts, int SourcesCited);

/// <param name="Verdict">One of <see cref="WikiBenchmarkVerdict"/>'s constants.</param>
/// <param name="Questions">Questions measured on both sides.</param>
/// <param name="Faster">Questions the graph made at least 10 % faster.</param>
/// <param name="Slower">Questions the graph made at least 10 % slower.</param>
public sealed record BenchmarkSummary(string Verdict, int Questions, int Faster, int Slower, int ExpectedFacts, int ExpectedSources,
    BenchmarkSide Without, BenchmarkSide With);

/// <summary>Decides what a benchmark shows. Pure, so the rule can be read and tested in one place.</summary>
public static class WikiBenchmarkVerdict
{
    /// <summary>Clearly faster, and no less accurate.</summary>
    public const string Faster = "faster";
    public const string Slower = "slower";
    /// <summary>The answers state fewer of the expected facts with the graph, whatever their speed.</summary>
    public const string LessAccurate = "less_accurate";
    /// <summary>The gap is too small, too uneven, or measured on too few questions.</summary>
    public const string Unclear = "unclear";

    /// <summary>Fewer questions than this never give a verdict on speed.</summary>
    public const int MinQuestions = 4;
    /// <summary>Relative gap under which two times count as the same.</summary>
    private const double SameTime = 0.10;
    /// <summary>Relative gap between the medians that a verdict needs.</summary>
    private const double ClearGap = 0.15;

    /// <returns>Null when no question was measured.</returns>
    public static BenchmarkSummary? Compute(IReadOnlyList<BenchmarkPair> pairs)
    {
        if (pairs.Count == 0) return null;
        var (without, with) = (Side(pairs.Select(p => p.Without)), Side(pairs.Select(p => p.With)));
        var faster = pairs.Count(p => Gain(p.Without.DurationMs, p.With.DurationMs) >= SameTime);
        var slower = pairs.Count(p => Gain(p.Without.DurationMs, p.With.DurationMs) <= -SameTime);
        return new(Verdict(pairs.Count, faster, slower, without, with), pairs.Count, faster, slower, pairs.Sum(p => p.ExpectedFacts),
            pairs.Count(p => p.HasSource), without, with);
    }

    private static string Verdict(int questions, int faster, int slower, BenchmarkSide without, BenchmarkSide with)
    {
        if (questions < MinQuestions) return Unclear;
        if (with.FoundFacts < without.FoundFacts) return LessAccurate;
        var gain = Gain(without.DurationMs, with.DurationMs);
        if (gain >= ClearGap && faster >= 2 * slower) return Faster;
        return gain <= -ClearGap && slower >= 2 * faster ? Slower : Unclear;
    }

    /// <summary>Share of the time saved; negative when the graph takes longer.</summary>
    private static double Gain(double without, double with) => without <= 0 ? 0 : (without - with) / without;

    private static BenchmarkSide Side(IEnumerable<BenchmarkMeasure> measures)
    {
        var all = measures.ToList();
        return new(Median(all.Select(m => (double)m.DurationMs)), Median(all.Select(m => (double)m.ToolCalls)), Median(all.Select(m => (double)m.InputTokens)),
            all.Average(m => m.CostUsd), all.Sum(m => m.FoundFacts), all.Count(m => m.SourceCited));
    }

    internal static double Median(IEnumerable<double> values)
    {
        var sorted = values.Order().ToList();
        var middle = sorted.Count / 2;
        return sorted.Count % 2 == 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    }
}
