using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>First half of the fifth stage: the edges that need no model call, from what was extracted and from the code itself.</summary>
internal sealed class WikiStructure(AppDbContext db)
{
    /// <summary>An edge to have at the end of the run.</summary>
    internal sealed record Edge(string Kind, string? Note, string? Evidence, string Origin);

    /// <summary>Every edge except "implements", which <see cref="WikiImplementation"/> owns, and those of the overview.</summary>
    public async Task LinkStructureAsync(WikiBuild run, List<PagePlan> plans, CodeGraph code, CancellationToken ct)
    {
        var wanted = Edges(plans, code).SelectMany(pair => pair.Value.Select(edge => new WikiLink
        {
            WikiId = run.Wiki.Id, FromPageId = pair.Key.From.Page!.Id, ToPageId = pair.Key.To.Page!.Id,
            Kind = edge.Kind, Note = edge.Note is null ? null : WikiText.Truncate(edge.Note, 1000), Evidence = edge.Evidence, Origin = edge.Origin
        }));
        var existing = await db.WikiLinks
            .Where(l => l.WikiId == run.Wiki.Id && l.Kind != WikiLinkKinds.Implements && l.FromPage!.Kind != WikiPageKinds.Overview).ToListAsync(ct);
        await db.SyncWikiLinksAsync(existing, wanted, ct);
    }

    /// <summary>
    /// What the model read says what a relation means; what the code shows proves it. A pair found by both keeps the kind and
    /// note of the first with the line of the second.
    /// </summary>
    internal static Dictionary<(PagePlan From, PagePlan To), List<Edge>> Edges(List<PagePlan> plans, CodeGraph code)
    {
        var edges = new Dictionary<(PagePlan From, PagePlan To), List<Edge>>();
        var names = new PageNames(plans);
        foreach (var plan in plans)
        {
            foreach (var relation in plan.Relations)
                if (names.Resolve(plan, relation) is { } target && target != plan) Add(plan, target, new(Fit(relation.Kind, plan, target), relation.Note, relation.Evidence, WikiLinkOrigins.Model));
            foreach (var module in plan.Modules.Where(plans.Contains))
            {
                var declaration = code.Declarations.GetValueOrDefault(plan);
                Add(plan, module, new(WikiLinkKinds.PartOf, null, declaration, declaration is null ? WikiLinkOrigins.Model : WikiLinkOrigins.Code));
            }
            foreach (var item in plan.Items.Where(plans.Contains)) Add(plan, item, new(WikiLinkKinds.Related, null, null, WikiLinkOrigins.Model));
        }
        foreach (var ((from, to), evidence) in code.Uses) Confirm(from, to, WikiLinkKinds.Uses, null, evidence);
        foreach (var ((from, to), dependency) in code.Dependencies) Confirm(from, to, WikiLinkKinds.DependsOn, string.Join(", ", dependency.Names), dependency.Evidence);

        // "Related" adds nothing to a pair another edge already explains, in either direction.
        foreach (var ((from, to), kinds) in edges)
            if (kinds.Concat(edges.GetValueOrDefault((to, from)) ?? []).Any(e => e.Kind != WikiLinkKinds.Related)) kinds.RemoveAll(e => e.Kind == WikiLinkKinds.Related);
        return edges;

        void Add(PagePlan from, PagePlan to, Edge edge)
        {
            if (!edges.TryGetValue((from, to), out var kinds)) edges[(from, to)] = kinds = [];
            var known = kinds.FindIndex(e => e.Kind == edge.Kind);
            if (known < 0) kinds.Add(edge);
            else if (kinds[known].Origin == WikiLinkOrigins.Model && (edge.Origin == WikiLinkOrigins.Code || (kinds[known].Evidence is null && edge.Evidence is not null)))
                kinds[known] = edge with { Note = kinds[known].Note ?? edge.Note };
        }

        void Confirm(PagePlan from, PagePlan to, string kind, string? note, string evidence)
        {
            var kinds = edges.GetValueOrDefault((from, to));
            // Belonging to something is not using it: both can be true.
            var stated = kinds?.FindIndex(e => e.Kind is not (WikiLinkKinds.Related or WikiLinkKinds.PartOf)) ?? -1;
            if (stated < 0) Add(from, to, new(kind, note, evidence, WikiLinkOrigins.Code));
            else kinds![stated] = kinds[stated] with { Evidence = evidence, Origin = WikiLinkOrigins.Code, Note = kinds[stated].Note ?? note };
        }
    }

    /// <summary>The stated kind when it makes sense between these two pages, "related" otherwise.</summary>
    private static string Fit(string kind, PagePlan from, PagePlan to) => kind switch
    {
        WikiLinkKinds.DependsOn or WikiLinkKinds.Uses when to.Family == PageFamilies.Functional => WikiLinkKinds.Related,
        WikiLinkKinds.Stores when to.Kind != WikiPageKinds.DataEntity => WikiLinkKinds.Related,
        WikiLinkKinds.Exposes when to.Kind != WikiPageKinds.Api => WikiLinkKinds.Related,
        WikiLinkKinds.Governs when from.Kind != WikiPageKinds.Rule => WikiLinkKinds.Related,
        _ => kind
    };

    /// <summary>Finds the page a source names loosely: by title, by alias, by directory or by the last part of a directory.</summary>
    private sealed class PageNames(List<PagePlan> plans)
    {
        private readonly ILookup<string, PagePlan> byName = PagePlan.ByName([.. plans.Where(p => p.Family != PageFamilies.Source)]);
        private readonly ILookup<string, PagePlan> modulesByDirectory = plans.Where(p => p.Family == PageFamilies.Module)
            .SelectMany(p => p.Aliases.Select(a => a.Split(": ")[^1]).SelectMany(d => new[] { WikiText.Slug(d), WikiText.Slug(d.Split('/')[^1]) }).Distinct().Select(name => (Name: name, Plan: p)))
            .ToLookup(n => n.Name, n => n.Plan, StringComparer.Ordinal);

        public PagePlan? Resolve(PagePlan from, PageRelation relation)
        {
            var found = byName[relation.Target].ToList();
            var functional = relation.Kind switch
            {
                WikiLinkKinds.Governs => true,
                WikiLinkKinds.DependsOn or WikiLinkKinds.Uses or WikiLinkKinds.Stores or WikiLinkKinds.Exposes => false,
                _ => from.Family == PageFamilies.Functional
            };
            // The same name can be a notion and the code that implements it: the relation tells which one is meant.
            return found.Find(p => p != from && p.Family == PageFamilies.Functional == functional)
                ?? (functional ? null : modulesByDirectory[relation.Target].FirstOrDefault(p => p != from))
                ?? found.Find(p => p != from);
        }
    }
}

internal static class WikiLinkExtensions
{
    /// <summary>Replaces the existing links by the wanted ones; a link that is still wanted keeps its row.</summary>
    public static async Task SyncWikiLinksAsync(this AppDbContext db, IReadOnlyList<WikiLink> existing, IEnumerable<WikiLink> wanted, CancellationToken ct)
    {
        var current = existing.ToDictionary(l => (l.FromPageId, l.ToPageId, l.Kind));
        foreach (var link in wanted)
        {
            if (current.Remove((link.FromPageId, link.ToPageId, link.Kind), out var known)) (known.Note, known.Evidence, known.Origin) = (link.Note, link.Evidence, link.Origin);
            else db.WikiLinks.Add(link);
        }
        db.WikiLinks.RemoveRange(current.Values);
        await db.SaveChangesAsync(ct);
    }
}
