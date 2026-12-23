using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>Third stage: decides which pages the wiki has, and which existing page each of them continues.</summary>
internal sealed class WikiResolution(AppDbContext db, WikiModel model, WikiRunTracker tracker, IOptions<WikiOptions> options, ILogger<WikiResolution> logger)
{
    public async Task<List<PagePlan>> RunAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        await tracker.EnterAsync(run, WikiStages.Resolving, 0, 0, ct);
        var planner = new PagePlanner(scope, await LineCountsAsync(scope, ct));
        // One extraction at a time: together they are the largest thing a run reads.
        await foreach (var source in db.WikiSources.AsNoTracking().Where(s => s.WikiId == run.Wiki.Id && s.Extraction != null && s.Type != WikiDelta.Code)
                           .OrderBy(s => s.Id).AsAsyncEnumerable().WithCancellation(ct))
            planner.Add(source);

        var pages = await db.WikiPages.Where(p => p.WikiId == run.Wiki.Id).ToListAsync(ct);
        Claim(planner.SubjectPlans(), pages);
        await MergeDuplicatesAsync(run.Wiki.Id, planner, ct);
        var subjects = planner.SubjectPlans().OrderByDescending(p => p.Page is not null).ThenByDescending(p => p.Facts.Count)
            .Take(Math.Max(options.Value.MaxPages - planner.SourcePlans.Count, 0)).ToList();
        Claim(subjects, pages);
        AssignSlugs(planner.SourcePlans, subjects, pages);
        return
        [
            .. planner.SourcePlans.Where(p => p.Family == PageFamilies.Module || subjects.Count > 0 || p.FixedSummary is { Length: > 0 }),
            .. subjects
        ];
    }

    private async Task<Dictionary<int, int>> LineCountsAsync(WikiScope scope, CancellationToken ct)
    {
        var codeIds = scope.Modules.Values.SelectMany(m => m.Files).Select(f => f.DocumentId).Distinct().ToArray();
        return await db.DocumentTexts.AsNoTracking().Where(t => codeIds.Contains(t.DocumentId))
            .Select(t => new { t.DocumentId, Lines = t.Content.Length - t.Content.Replace("\n", "").Length + 1 })
            .ToDictionaryAsync(t => t.DocumentId, t => t.Lines, ct);
    }

    /// <summary>Gives each plan the existing page that already covers its subject, so the page keeps its slug.</summary>
    private static void Claim(List<PagePlan> plans, List<WikiPage> pages)
    {
        var claimed = plans.Where(p => p.Page is not null).Select(p => p.Page!).ToHashSet();
        foreach (var plan in plans.Where(p => p.Page is null))
        {
            var functional = plan.Family == PageFamilies.Functional;
            plan.Page = pages.FirstOrDefault(p => !claimed.Contains(p) && p.Kind is not (WikiPageKinds.Overview or WikiPageKinds.Source or WikiPageKinds.Module) &&
                WikiPageKinds.Functional.Contains(p.Kind) == functional &&
                (plan.Keys.Contains(p.Slug) || plan.Keys.Contains(WikiText.Slug(p.Title)) || p.Aliases.Any(a => plan.Keys.Contains(WikiText.Slug(a)))));
            if (plan.Page is not null) claimed.Add(plan.Page);
        }
    }

    /// <summary>Asks the model which new titles name a subject that already has a page or another new title.</summary>
    private async Task MergeDuplicatesAsync(int wikiId, PagePlanner planner, CancellationToken ct)
    {
        foreach (var family in planner.SubjectPlans().GroupBy(p => p.Family))
        {
            if (family.All(p => p.Page is not null) || family.Count() < 2) continue;
            // New titles first: they are the ones that may duplicate something.
            foreach (var names in family.OrderBy(p => p.Page is not null).Select(p => p.Title).Distinct().Chunk(400))
            {
                string[][] groups;
                try { groups = await model.FindDuplicatesAsync(names, ct); }
                catch (Exception ex) when (ModelCalls.CanContinue(ex))
                {
                    // Deduplication is an improvement, not a requirement: duplicates can still be merged at a later refresh.
                    logger.LogWarning(ex, "Wiki {WikiId}: duplicate detection failed", wikiId);
                    continue;
                }
                foreach (var group in groups)
                {
                    var plans = (group ?? []).Select(n => planner.Find(family.Key, n)).Where(p => p is not null).Distinct().ToList();
                    if (plans.Count < 2) continue;
                    var keep = plans.OrderByDescending(p => p!.Page is not null).ThenByDescending(p => p!.Facts.Count).First()!;
                    foreach (var other in plans.Where(p => !ReferenceEquals(p, keep))) planner.Merge(keep, other!);
                }
            }
        }
    }

    /// <summary>Existing pages keep their slug; new ones get a free one.</summary>
    private static void AssignSlugs(IReadOnlyList<PagePlan> sourcePlans, List<PagePlan> subjects, List<WikiPage> pages)
    {
        var taken = new HashSet<string>(StringComparer.Ordinal) { WikiBuilder.OverviewSlug };
        foreach (var plan in sourcePlans)
        {
            while (!taken.Add(plan.Slug)) plan.Slug += "-2";
            plan.Page = pages.FirstOrDefault(p => p.Slug == plan.Slug && p.Kind == plan.Kind);
        }
        foreach (var plan in subjects.Where(p => p.Page is not null)) taken.Add(plan.Slug = plan.Page!.Slug);
        foreach (var plan in subjects.Where(p => p.Page is null))
        {
            var slug = WikiText.Slug(plan.Title);
            if (!taken.Add(slug) && !taken.Add(slug = $"{slug}-{plan.Kind}"))
                for (var n = 2; !taken.Add(slug = $"{WikiText.Slug(plan.Title)}-{n}"); n++) { }
            plan.Slug = slug;
        }
    }
}
