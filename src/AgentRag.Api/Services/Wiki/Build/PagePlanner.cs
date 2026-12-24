using System.Globalization;
using System.Text.Json;
using AgentRag.Api.Data;

namespace AgentRag.Api.Services;

/// <summary>
/// Turns what was extracted from each source into pages to have, with one page per subject however many sources describe
/// it. Works in memory: no query and no model call.
/// </summary>
/// <param name="lineCounts">Lines of each code file by document, to drop a cited line the file does not have.</param>
internal sealed class PagePlanner(WikiScope scope, IReadOnlyDictionary<int, int> lineCounts)
{
    /// <summary>Where a fact comes from: its citation and the source it makes the page depend on.</summary>
    private readonly record struct Origin(string? Citation, string? SourceKey, int? DocumentId);

    private static readonly string[] ItemKinds =
        [WikiPageKinds.Feature, WikiPageKinds.Rule, WikiPageKinds.Concept, WikiPageKinds.Component, WikiPageKinds.DataEntity, WikiPageKinds.Api,
            WikiPageKinds.External
        ];

    /// <summary>Kinds a source may state. "implements" is searched in the code afterwards.</summary>
    private static readonly string[] RelationKinds = [.. WikiLinkKinds.All.Where(k => k != WikiLinkKinds.Implements)];

    private readonly Dictionary<(string Family, string Key), PagePlan> index = [];
    private readonly List<PagePlan> sourcePlans = [];

    /// <summary>Pages that stand for one source: a code module or a document.</summary>
    public IReadOnlyList<PagePlan> SourcePlans => sourcePlans;

    /// <summary>Pages on subjects found in the sources: features, rules, concepts, components.</summary>
    public List<PagePlan> SubjectPlans() => index.Values.Distinct().ToList();

    /// <param name="name">Title or any other name of the subject.</param>
    public PagePlan? Find(string family, string? name) => index.GetValueOrDefault((family, WikiText.Slug(name ?? "")));

    /// <summary>Plans the page of a source and of the subjects extracted from it.</summary>
    public void Add(WikiSource source)
    {
        var extraction = JsonSerializer.Deserialize<SourceExtraction>(source.Extraction!, JsonSerializerOptions.Web);
        if (extraction is null) return;
        if (source.Type == WikiDelta.Module)
        {
            if (scope.Modules.TryGetValue(source.SourceKey, out var module)) AddModule(module, WikiScope.RepositoryOf(source.SourceKey), extraction);
        }
        else if (source.DocumentId is { } id && scope.Documents.TryGetValue(id, out var document))
        {
            AddDocument(document, source.SourceKey, extraction);
        }
    }

    /// <summary>Makes one page of two, under the title of the first.</summary>
    public void Merge(PagePlan into, PagePlan other)
    {
        if (ReferenceEquals(into, other)) return;
        foreach (var key in other.Keys) index[(into.Family, key)] = into;
        into.Absorb(other);
    }

    private void AddModule(CodeModule module, int repositoryId, SourceExtraction extraction)
    {
        var files = module.Files.ToDictionary(f => f.Path, StringComparer.Ordinal);
        var repositoryName = scope.RepositoryName(repositoryId);
        var plan = new PagePlan
        {
            Family = PageFamilies.Module, Title = WikiText.Truncate(string.IsNullOrWhiteSpace(extraction.Title) ? module.Name : extraction.Title.Trim(), 200),
            Slug = "module-" + WikiText.Slug($"{repositoryName.Split('/')[^1]} {module.Name}")
        };
        plan.Kinds[WikiPageKinds.Module] = 1;
        plan.Aliases.Add($"{repositoryName}: {module.Name}");
        if (!string.IsNullOrWhiteSpace(extraction.Summary)) plan.Descriptions.Add(extraction.Summary.Trim());
        // Every file of the module is a source of its page, so any file path leads to the page.
        foreach (var file in module.Files) plan.Sources[$"repo:{repositoryId}:{file.Path}"] = file.DocumentId;
        foreach (var fact in extraction.Facts ?? []) AddFact(plan, fact, Cite);
        foreach (var relation in extraction.Relations ?? []) AddRelation(plan, relation, Cite);
        sourcePlans.Add(plan);
        foreach (var item in extraction.Items ?? [])
            if (Subject(item, WikiPageKinds.Component, Cite) is { } subject) subject.Modules.Add(plan);

        Origin Cite(string? reference)
        {
            var (path, line) = CodeReference(reference);
            var file = path is null ? null : files.GetValueOrDefault(path) ?? files.Values.FirstOrDefault(f => f.Path.EndsWith("/" + path, StringComparison.Ordinal));
            if (file is null) return default;
            // The model may cite a line it did not see: a line past the end of the file is dropped, the file kept.
            if (line > lineCounts.GetValueOrDefault(file.DocumentId, int.MaxValue)) line = null;
            return new(WikiText.CodeCitation(repositoryId, file.Path, line), $"repo:{repositoryId}:{file.Path}", file.DocumentId);
        }
    }

    private void AddDocument(ScopeDocument document, string sourceKey, SourceExtraction extraction)
    {
        var id = document.Id;
        var plan = new PagePlan { Family = PageFamilies.Source, Title = WikiText.Truncate(document.Title, 200) };
        if (!string.IsNullOrWhiteSpace(extraction.Summary)) plan.Descriptions.Add(extraction.Summary.Trim());
        plan.Slug = "source-" + WikiText.Slug(document.Title, 80);
        if (sourcePlans.Any(p => p.Slug == plan.Slug)) plan.Slug += "-" + id.ToString(CultureInfo.InvariantCulture);
        plan.Kinds[WikiPageKinds.Source] = 1;
        plan.Sources[sourceKey] = id;
        sourcePlans.Add(plan);
        foreach (var item in extraction.Items ?? [])
            if (Subject(item, WikiPageKinds.Concept, Cite) is { } subject && !plan.Items.Contains(subject)) plan.Items.Add(subject);

        // A repository file is cited by path, which survives its next synchronisation; an uploaded document by passage.
        Origin Cite(string? reference) => new(document is { RepositoryId: { } repository, SourcePath: { } path }
            ? WikiText.CodeCitation(repository, path, null)
            : WikiText.DocumentCitation(document.Title, id, PassageNumber(reference)), sourceKey, id);
    }

    /// <summary>The plan of the subject an item is about, new or already planned from another source. Null for an item without a usable name.</summary>
    private PagePlan? Subject(ExtractedItem item, string defaultKind, Func<string?, Origin> cite)
    {
        var name = item.Name?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 150) return null;
        var kind = ItemKinds.FirstOrDefault(k => string.Equals(k, item.Kind?.Trim(), StringComparison.OrdinalIgnoreCase)) ?? defaultKind;
        // A function or class name is a component, whether read in the code or in a document describing it
        // (a developer guide, an agent skill): a feature or rule is named after what it does.
        if (WikiPageKinds.Functional.Contains(kind) && WikiText.IsCodeIdentifier(name))
            kind = WikiPageKinds.Component;
        // A functional notion and the code that implements it stay two pages, even under the same name:
        // the link between them is what the wiki is for.
        var family = WikiPageKinds.Functional.Contains(kind) ? PageFamilies.Functional : PageFamilies.Technical;
        var aliases = (item.Aliases ?? []).Select(a => a?.Trim() ?? "").Where(a => a.Length is >= 2 and <= 100 && !a.Equals(name, StringComparison.OrdinalIgnoreCase)).ToList();
        var keys = aliases.Select(a => WikiText.Slug(a)).Prepend(WikiText.Slug(name)).Where(k => k != "page").Distinct().ToList();
        if (keys.Count == 0) return null;
        var matches = keys.Select(k => index.GetValueOrDefault((family, k))).Where(p => p is not null).Distinct().ToList();
        var plan = matches.FirstOrDefault() ?? new PagePlan { Family = family, Title = WikiText.Truncate(name, 200) };
        foreach (var other in matches.Skip(1)) Merge(plan, other!);
        foreach (var key in keys)
        {
            plan.Keys.Add(key);
            index[(family, key)] = plan;
        }
        plan.Kinds[kind] = plan.Kinds.GetValueOrDefault(kind) + 1;
        foreach (var alias in aliases) plan.Aliases.Add(alias);
        if (!string.IsNullOrWhiteSpace(item.Description)) plan.Descriptions.Add(item.Description.Trim());
        foreach (var fact in item.Facts ?? []) AddFact(plan, new ExtractedFact(fact.Text, fact.Ref), cite);
        if (plan.Sources.Count == 0 && cite(null) is { SourceKey: { } sourceKey } whole) plan.Sources[sourceKey] = whole.DocumentId;
        foreach (var relation in item.Relations ?? [])
            AddRelation(plan, new ExtractedRelation(relation.Target, relation.Kind, relation.Note, relation.Ref), cite);
        return plan;
    }

    private static void AddFact(PagePlan plan, ExtractedFact fact, Func<string?, Origin> cite)
    {
        if (string.IsNullOrWhiteSpace(fact.Text)) return;
        var (citation, key, documentId) = cite(fact.Ref);
        plan.Facts.Add(new(fact.Text.Trim(), citation));
        if (key is not null) plan.Sources[key] = documentId;
    }

    private static void AddRelation(PagePlan plan, ExtractedRelation relation, Func<string?, Origin> cite)
    {
        if (string.IsNullOrWhiteSpace(relation.Target)) return;
        var kind = RelationKinds.FirstOrDefault(k => string.Equals(k, relation.Kind?.Trim(), StringComparison.OrdinalIgnoreCase)) ?? WikiLinkKinds.Related;
        var (citation, key, documentId) = cite(relation.Ref);
        plan.Relations.Add(new(WikiText.Slug(relation.Target), kind, string.IsNullOrWhiteSpace(relation.Note) ? null : relation.Note.Trim(), citation));
        // The evidence is shown with the page, so the page is shown only to users who can read it.
        if (key is not null) plan.Sources[key] = documentId;
    }

    /// <summary>Reads "12" or "p. 12" as the model writes it.</summary>
    private static int? PassageNumber(string? reference) =>
        int.TryParse(reference?.Trim().TrimStart('p', '.', ' '), CultureInfo.InvariantCulture, out var passage) && passage > 0 ? passage : null;

    /// <summary>Splits "path:line" as the model writes it; the line is optional.</summary>
    private static (string? Path, int? Line) CodeReference(string? reference)
    {
        var value = reference?.Trim().Trim('`').TrimStart('.', '/');
        if (string.IsNullOrEmpty(value)) return (null, null);
        var colon = value.LastIndexOf(':');
        return colon > 0 && int.TryParse(value.AsSpan(colon + 1), CultureInfo.InvariantCulture, out var line) && line > 0
            ? (value[..colon], line)
            : (value, null);
    }
}
