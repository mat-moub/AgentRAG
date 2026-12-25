namespace AgentRag.Api.Data;

/// <summary>A question asked with and without the graph, and what a right answer must say.</summary>
public class WikiBenchmarkQuestion
{
    public int Id { get; set; }
    public int WikiId { get; set; }
    public Wiki? Wiki { get; set; }
    public string Text { get; set; } = default!;
    /// <summary>Facts taken from the documents, never from the wiki: the wiki would otherwise be marked against itself.</summary>
    public string[] ExpectedFacts { get; set; } = [];
    /// <summary>Document the facts come from, which a right answer should cite. Null when unknown, deleted or replaced by a newer version.</summary>
    public int? SourceDocumentId { get; set; }
    /// <summary>False keeps the question without asking it in the next benchmarks.</summary>
    public bool Enabled { get; set; } = true;
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Why a benchmark ended before its last question. The pairs measured until then are kept.</summary>
public static class WikiBenchmarkStops
{
    /// <summary>The limit of one benchmark.</summary>
    public const string RunLimit = "run_limit";
    /// <summary>The limit of all the user's benchmarks over the budget window.</summary>
    public const string WindowLimit = "window_limit";
    /// <summary>The user's AI budget.</summary>
    public const string Budget = "budget";
}

/// <summary>One benchmark of a wiki, executed in the background. The rows are also its history.</summary>
public class WikiBenchmarkRun
{
    public int Id { get; set; }
    public int WikiId { get; set; }
    public Wiki? Wiki { get; set; }
    /// <summary>One of <see cref="WikiRunStatus"/>.</summary>
    public string Status { get; set; } = WikiRunStatus.Queued;
    /// <summary>One of <see cref="WikiBenchmarkStops"/> when a limit ended the benchmark early.</summary>
    public string? StopReason { get; set; }
    /// <summary>JSON copy of the questions when the benchmark was asked for: editing them later does not change its results.
    /// Empty for a benchmark queued after a build, until it starts.</summary>
    public string Questions { get; set; } = "[]";
    /// <summary>Questions tried, whether or not they could be measured.</summary>
    public int Completed { get; set; }
    public int Total { get; set; }
    /// <summary>Everything the benchmark cost, the checks of the answers included.</summary>
    public decimal CostUsd { get; set; }
    /// <summary>The benchmark reads with this user's access and is charged to their budget.</summary>
    public string RequestedById { get; set; } = default!;
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    public DateTime? StartedUtc { get; set; }
    public DateTime? FinishedUtc { get; set; }
    public string? Error { get; set; }
}

/// <summary>One answer of a benchmark. The two answers to a question are saved together, so a question has both or none.</summary>
public class WikiBenchmarkResult
{
    public int Id { get; set; }
    public int RunId { get; set; }
    public WikiBenchmarkRun? Run { get; set; }
    /// <summary>Index of the question in <see cref="WikiBenchmarkRun.Questions"/>.</summary>
    public int Position { get; set; }
    public bool WithGraph { get; set; }
    public int DurationMs { get; set; }
    public int ToolCalls { get; set; }
    public long InputTokens { get; set; }
    public long OutputTokens { get; set; }
    /// <summary>Cost of the answer alone, without its check.</summary>
    public decimal CostUsd { get; set; }
    /// <summary>Indexes of the expected facts the answer states.</summary>
    public int[] FoundFacts { get; set; } = [];
    /// <summary>Whether the answer cites the document the facts come from; null when the question names none.</summary>
    public bool? SourceCited { get; set; }
    public string Answer { get; set; } = "";
    /// <summary>JSON list of the tool calls, as the chat shows them.</summary>
    public string Steps { get; set; } = "[]";
    /// <summary>Documents the tools returned, and the one the question comes from: the result is shown only to users who can read all of them.</summary>
    public int[] DocumentIds { get; set; } = [];
}
