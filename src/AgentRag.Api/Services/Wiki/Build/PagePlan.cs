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

public sealed record PageFact(string Text, string? Citation);

/// <summary>A relation the model read in a source; its target is looked up once every page is known.</summary>
/// <param name="Target">Slug of the name the source gives to the other subject.</param>
internal sealed record PageRelation(string Target, string Kind, string? Note, string? Evidence);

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
    public List<PageRelation> Relations { get; } = [];
    /// <summary>Modules whose files the subject was found in.</summary>
    public HashSet<PagePlan> Modules { get; } = [];
    /// <summary>Items extracted from a document, listed on its source page.</summary>
    public List<PagePlan> Items { get; } = [];
    public WikiPage? Page { get; set; }
    public bool Written { get; set; }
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
        Relations.AddRange(other.Relations);
        Modules.UnionWith(other.Modules);
        Page ??= other.Page;
    }

    /// <summary>Every name a page can be referred to by. The page whose slug it is comes first, before the pages it is an alias of.</summary>
    public static ILookup<string, PagePlan> ByName(IReadOnlyList<PagePlan> plans) =>
        plans.Select(p => (Name: p.Slug, Plan: p))
            .Concat(plans.SelectMany(p => p.Keys.Append(WikiText.Slug(p.Title)).Concat(p.Aliases.Select(a => WikiText.Slug(a)))
                .Where(name => name != p.Slug).Distinct().Select(name => (Name: name, Plan: p))))
            .ToLookup(n => n.Name, n => n.Plan, StringComparer.Ordinal);

    /// <summary>Rank of a kind in lists of pages: what the product does and its modules first.</summary>
    public static int Rank(string kind) => Array.IndexOf(KindOrder, kind);

    private static readonly string[] KindOrder =
        [WikiPageKinds.Feature, WikiPageKinds.Module, WikiPageKinds.Rule, WikiPageKinds.Api, WikiPageKinds.Concept,
            WikiPageKinds.Component, WikiPageKinds.DataEntity, WikiPageKinds.External, WikiPageKinds.Source
        ];
}
