namespace AgentRag.Api.Services;

/// <summary>Outcome of a run, stored on it and shown in the interface.</summary>
public sealed class WikiRunStats
{
    public int SourcesAdded { get; set; }
    public int SourcesChanged { get; set; }
    public int SourcesRemoved { get; set; }
    /// <summary>Documents left out because their subfolder is shared with a different audience.</summary>
    public int SourcesExcluded { get; set; }
    public int SourcesExtracted { get; set; }
    public int SourcesFailed { get; set; }
    public int PagesCreated { get; set; }
    public int PagesUpdated { get; set; }
    public int PagesRemoved { get; set; }
    public int Pages { get; set; }
    public int Links { get; set; }
    /// <summary>Links shown by a line of the source code, whatever the model said.</summary>
    public int CodeLinks { get; set; }
    /// <summary>Links from code pages to the functional pages they implement.</summary>
    public int ImplementationLinks { get; set; }
    /// <summary>Functional pages searched in the code during this run.</summary>
    public int PagesLinkedToCode { get; set; }
    /// <summary>Functional pages for which no implementing code was found.</summary>
    public List<string> WithoutImplementation { get; set; } = [];
    public int BrokenLinks { get; set; }
    public List<string> OrphanPages { get; set; } = [];
    public int UnresolvedCitations { get; set; }
    public long InputTokens { get; set; }
    public long OutputTokens { get; set; }
    /// <summary>Seconds spent in each stage by the process that finished the run.</summary>
    public Dictionary<string, double> StageSeconds { get; set; } = [];
}
