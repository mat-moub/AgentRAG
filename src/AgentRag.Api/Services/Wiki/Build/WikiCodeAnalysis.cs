using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>What the source code itself says about the pages of a run.</summary>
internal sealed class CodeGraph
{
    /// <summary>Line that declares the element a page is about.</summary>
    public Dictionary<PagePlan, string> Declarations { get; } = [];
    /// <summary>Elements used by another element, with the first line that names it.</summary>
    public Dictionary<(PagePlan From, PagePlan To), string> Uses { get; } = [];
    /// <summary>Modules that name something declared in another module, with the first line that does.</summary>
    public Dictionary<(PagePlan From, PagePlan To), ModuleDependency> Dependencies { get; } = [];
}

/// <param name="Names">What is used, in the order it was met.</param>
internal sealed record ModuleDependency(string Evidence, List<string> Names)
{
    /// <summary>Most names given as examples of what a module uses in another.</summary>
    public const int MaxNames = 5;
}

/// <summary>End of the third stage: finds which code uses which by reading the files, without a model.</summary>
internal sealed class WikiCodeAnalysis(AppDbContext db)
{
    /// <summary>Also adds to the sources of each page the file that declares its subject.</summary>
    public async Task<CodeGraph> RunAsync(WikiScope scope, IReadOnlyList<PagePlan> plans, CancellationToken ct)
    {
        var graph = new CodeGraph();
        var files = scope.Modules.Values.SelectMany(m => m.Files).Where(f => CodeReferences.IsSearchable(f.Path))
            .ToDictionary(f => f.DocumentId, f => new CodeLocation(scope.Documents[f.DocumentId].RepositoryId!.Value, f.Path));
        if (files.Count == 0) return graph;

        var references = new CodeReferences();
        await foreach (var (id, text) in TextsAsync(files.Keys, ct)) references.Declare(files[id], text);

        var pages = PagesByDeclaration(references, scope, plans, graph, files.ToDictionary(f => f.Value, f => f.Key));
        var modules = plans.Where(p => p.Family == PageFamilies.Module)
            .SelectMany(p => p.Sources.Values.Select(id => (Id: id, Plan: p))).Where(m => m.Id is not null && files.ContainsKey(m.Id.Value))
            .ToDictionary(m => files[m.Id!.Value], m => m.Plan);
        await foreach (var (id, text) in TextsAsync(files.Keys, ct))
        {
            var file = files[id];
            foreach (var use in references.Uses(file, text)) Add(graph, pages, modules, file, use);
        }
        return graph;
    }

    /// <summary>One text at a time, in a stable order: together the files weigh more than a run may keep in memory.</summary>
    private async IAsyncEnumerable<(int DocumentId, string Text)> TextsAsync(IEnumerable<int> documentIds, [System.Runtime.CompilerServices.EnumeratorCancellation] CancellationToken ct)
    {
        var ids = documentIds.ToArray();
        var texts = db.DocumentTexts.AsNoTracking().Where(t => ids.Contains(t.DocumentId)).OrderBy(t => t.DocumentId)
            .Select(t => new { t.DocumentId, t.Content }).AsAsyncEnumerable();
        await foreach (var text in texts.WithCancellation(ct)) yield return (text.DocumentId, text.Content);
    }

    /// <summary>The page about each declaration: the one titled with its name, else the one that has it as another name.</summary>
    private static Dictionary<CodeDeclaration, PagePlan> PagesByDeclaration(CodeReferences references, WikiScope scope, IReadOnlyList<PagePlan> plans,
        CodeGraph graph, Dictionary<CodeLocation, int> documentIds)
    {
        var pages = new Dictionary<CodeDeclaration, PagePlan>();
        var elements = plans.Where(p => p.Family == PageFamilies.Technical && WikiPageKinds.Technical.Contains(p.Kind)).ToList();
        foreach (var (plan, name) in elements.Select(p => (p, p.Title)).Concat(elements.SelectMany(p => p.Aliases.Select(a => (p, a)))))
        {
            if (graph.Declarations.ContainsKey(plan)) continue;
            // The same name in two repositories is two elements, and nothing tells which one the page is about.
            var found = scope.Repositories.Keys.Select(id => references.Find(id, name)).Where(d => d is not null).ToList();
            if (found is not [{ } declaration] || !pages.TryAdd(declaration, plan)) continue;
            graph.Declarations[plan] = WikiText.CodeCitation(declaration.File.RepositoryId, declaration.File.Path, declaration.Line);
            plan.Sources[$"repo:{declaration.File.RepositoryId}:{declaration.File.Path}"] = documentIds[declaration.File];
        }
        return pages;
    }

    private static void Add(CodeGraph graph, Dictionary<CodeDeclaration, PagePlan> pages, Dictionary<CodeLocation, PagePlan> modules, CodeLocation file, CodeUse use)
    {
        var evidence = WikiText.CodeCitation(file.RepositoryId, file.Path, use.Line);
        if (use.Owner is { } owner && pages.TryGetValue(owner, out var from) && pages.TryGetValue(use.Target, out var to) && from != to)
            graph.Uses.TryAdd((from, to), evidence);

        if (!modules.TryGetValue(file, out var module) || !modules.TryGetValue(use.Target.File, out var other) || module == other) return;
        if (!graph.Dependencies.TryGetValue((module, other), out var dependency))
            graph.Dependencies[(module, other)] = dependency = new(evidence, []);
        if (dependency.Names.Count < ModuleDependency.MaxNames && !dependency.Names.Contains(use.Target.Name)) dependency.Names.Add(use.Target.Name);
    }
}
