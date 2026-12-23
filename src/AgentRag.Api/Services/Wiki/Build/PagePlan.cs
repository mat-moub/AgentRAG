using AgentRag.Api.Data;

namespace AgentRag.Api.Services;

/// <summary>Groups of pages that never merge with each other, even under the same name.</summary>
internal static class PageFamilies
{
    public const string Functional = "functional";
    public const string Technical = "technical";
    public const string Module = "module";
    public const string Source = "source";
}

/// <summary>A page to have at the end of the run, with everything it is written from.</summary>
internal sealed class PagePlan
{
    public required string Family { get; init; }
    public required string Title { get; set; }
    public string Slug { get; set; } = "";
    public HashSet<string> Keys { get; } = new(StringComparer.Ordinal);
    public Dictionary<string, int> Kinds { get; } = [];
    public HashSet<string> Aliases { get; } = new(StringComparer.OrdinalIgnoreCase);
    public List<string> Descriptions { get; } = [];
    public List<PageFact> Facts { get; } = [];
    public Dictionary<string, int?> Sources { get; } = new(StringComparer.Ordinal);
    public HashSet<string> Related { get; } = new(StringComparer.Ordinal);
    public HashSet<PagePlan> Modules { get; } = [];
    public List<string> DependsOn { get; } = [];
    /// <summary>Items extracted from a document, listed on its source page.</summary>
    public List<PagePlan> Items { get; } = [];
    /// <summary>Set for pages composed without the model.</summary>
    public string? FixedSummary { get; set; }
    public WikiPage? Page { get; set; }
    public bool Written { get; set; }
    /// <summary>Set when the model could not write the page in this run: it keeps its stale flag.</summary>
    public bool Failed { get; set; }
    public string Kind => Kinds.Count == 0 ? WikiPageKinds.Concept : Kinds.MaxBy(k => k.Value).Key;

    /// <summary>Takes over what was planned for the same subject under another name.</summary>
    public void Absorb(PagePlan other)
    {
        Keys.UnionWith(other.Keys);
        foreach (var (kind, votes) in other.Kinds) Kinds[kind] = Kinds.GetValueOrDefault(kind) + votes;
        Aliases.Add(other.Title);
        Aliases.UnionWith(other.Aliases);
        Aliases.Remove(Title);
        Descriptions.AddRange(other.Descriptions);
        Facts.AddRange(other.Facts);
        foreach (var (key, document) in other.Sources) Sources[key] = document;
        Related.UnionWith(other.Related);
        Modules.UnionWith(other.Modules);
        Page ??= other.Page;
    }

    /// <summary>Every name a page can be referred to by. A page's own slug wins over another page's alias.</summary>
    public static Dictionary<string, PagePlan> ByName(IReadOnlyList<PagePlan> plans)
    {
        var names = new Dictionary<string, PagePlan>(StringComparer.Ordinal);
        foreach (var plan in plans) names[plan.Slug] = plan;
        foreach (var plan in plans)
        {
            foreach (var key in plan.Keys.Append(WikiText.Slug(plan.Title)).Concat(plan.Aliases.Select(a => WikiText.Slug(a))))
                names.TryAdd(key, plan);
        }

        return names;
    }

    /// <summary>Rank of a kind in lists of pages: what the product does and its modules first.</summary>
    public static int Rank(string kind) => Array.IndexOf(KindOrder, kind);

    private static readonly string[] KindOrder =
        [WikiPageKinds.Feature, WikiPageKinds.Module, WikiPageKinds.Rule, WikiPageKinds.Api, WikiPageKinds.Concept,
            WikiPageKinds.Component, WikiPageKinds.DataEntity, WikiPageKinds.Source
        ];
}
