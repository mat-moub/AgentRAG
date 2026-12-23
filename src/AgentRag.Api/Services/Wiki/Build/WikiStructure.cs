using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>First half of the fifth stage: the links that need no model.</summary>
internal sealed class WikiStructure(AppDbContext db)
{
    /// <summary>Links that follow from the extraction rather than from the text: related subjects, module membership, dependencies.</summary>
    public async Task LinkStructureAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        var names = PagePlan.ByName(plans);
        var modules = plans.Where(p => p.Family == PageFamilies.Module).ToList();
        var wanted = new HashSet<(int From, int To, string Kind)>();
        foreach (var plan in plans.Where(p => p.Page is not null))
        {
            foreach (var module in plan.Modules.Where(m => m.Page is not null)) wanted.Add((plan.Page!.Id, module.Page!.Id, WikiLinkKinds.PartOf));
            foreach (var related in plan.Related)
                if (names.GetValueOrDefault(related) is { Page: { } target } && target.Id != plan.Page!.Id) wanted.Add((plan.Page.Id, target.Id, WikiLinkKinds.Related));
            foreach (var dependency in plan.DependsOn.Where(d => !string.IsNullOrWhiteSpace(d)))
            {
                var key = WikiText.Slug(dependency);
                // A dependency is named loosely: by title, by directory, or by the last part of a directory.
                var target = modules.FirstOrDefault(m => WikiText.Slug(m.Title) == key || m.Aliases.Any(a => WikiText.Slug(a.Split(": ")[^1]) == key || WikiText.Slug(a.Split('/')[^1]) == key))
                             ?? names.GetValueOrDefault(key);
                if (target is { Page: { } page } && page.Id != plan.Page!.Id && target.Family != PageFamilies.Functional) wanted.Add((plan.Page.Id, page.Id, WikiLinkKinds.DependsOn));
            }
        }
        await db.SyncWikiLinksAsync(run.Wiki.Id, wanted, [WikiLinkKinds.PartOf, WikiLinkKinds.Related, WikiLinkKinds.DependsOn], ct);
    }
}

internal static class WikiLinkExtensions
{
    /// <summary>Makes the links of these kinds exactly the wanted ones. Links already there are removed from the set.</summary>
    public static async Task SyncWikiLinksAsync(this AppDbContext db, int wikiId, HashSet<(int From, int To, string Kind)> wanted, string[] kinds, CancellationToken ct)
    {
        var existing = await db.WikiLinks.Where(l => l.WikiId == wikiId && kinds.Contains(l.Kind)).ToListAsync(ct);
        foreach (var link in existing)
            if (!wanted.Remove((link.FromPageId, link.ToPageId, link.Kind))) db.WikiLinks.Remove(link);
        db.WikiLinks.AddRange(wanted.Select(l => new WikiLink { WikiId = wikiId, FromPageId = l.From, ToPageId = l.To, Kind = l.Kind }));
        await db.SaveChangesAsync(ct);
    }
}
