using System.Text;
using System.Text.Json;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>Fourth stage: writes the pages whose facts changed and removes those that lost their subject.</summary>
internal sealed class WikiWriting(AppDbContext db, WikiModel model, WikiRunTracker tracker, IOptions<WikiOptions> options, ILogger<WikiWriting> logger)
{
    private const int MaxFactsPerPage = 60;

    /// <param name="Hash">Hash of everything the page is written from; an unchanged hash means nothing to rewrite.</param>
    /// <param name="Brief">Gathers what the model writes the page from, when its turn comes; null for pages composed without it.</param>
    private sealed record Job(PagePlan Plan, string Hash, Func<PageBrief>? Brief);

    public async Task RunAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        await RemoveObsoleteAsync(run, plans, ct);
        var byName = PagePlan.ByName(plans);
        var jobs = Prepare(run.Wiki, plans, byName);
        var parallelism = options.Value.Parallelism;
        var done = 0;
        Exception? failure = null;
        foreach (var batch in jobs.Chunk(parallelism))
        {
            await tracker.EnterAsync(run, WikiStages.Writing, done, jobs.Count, ct);
            await foreach (var (job, written, error) in ModelCalls.InParallelAsync(batch, j => WritePageAsync(j, ct), ct))
            {
                done++;
                if (written is null)
                {
                    run.Stats.PagesFailed++;
                    job.Plan.Failed = true;
                    failure ??= error;
                    logger.LogWarning(error, "Wiki {WikiId}: page {Slug} could not be written", run.Wiki.Id, job.Plan.Slug);
                }
                else
                {
                    Apply(run, job, written, byName);
                }
                await tracker.ProgressAsync(run, WikiStages.Writing, done, jobs.Count, ct);
            }
            if (failure is not null && run.Stats.PagesCreated + run.Stats.PagesUpdated == 0 && done >= Math.Min(jobs.Count, parallelism * 2))
                throw new InvalidOperationException("The model could not write any page.", failure);
        }
        await tracker.EnterAsync(run, WikiStages.Writing, jobs.Count, jobs.Count, ct);
        await SyncProvenanceAsync(run, plans, ct);
    }

    private async Task RemoveObsoleteAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        var planned = plans.Where(p => p.Page is not null).Select(p => p.Page!).ToHashSet();
        var obsolete = await db.WikiPages.Where(p => p.WikiId == run.Wiki.Id && p.Kind != WikiPageKinds.Overview).ToListAsync(ct);
        obsolete.RemoveAll(planned.Contains);
        db.WikiPages.RemoveRange(obsolete);
        run.Stats.PagesRemoved = obsolete.Count;
    }

    /// <summary>The pages to write: those whose input is not the one they were last written from.</summary>
    private static List<Job> Prepare(Wiki wiki, List<PagePlan> plans, Dictionary<string, PagePlan> byName)
    {
        var bySource = plans.SelectMany(p => p.Sources.Keys.Select(k => (Key: k, Plan: p))).ToLookup(x => x.Key, x => x.Plan, StringComparer.Ordinal);
        return plans.Select(plan => plan.FixedSummary is { } summary ? ComposedJob(plan, summary) : WrittenJob(wiki, plan, byName, bySource))
            .Where(job => job.Plan.Page?.InputHash != job.Hash).ToList();
    }

    private static Job ComposedJob(PagePlan plan, string summary) =>
        new(plan, WikiText.Hash($"{plan.Title}\n{summary}\n{SourceContent(plan)}"), null);

    private static Job WrittenJob(Wiki wiki, PagePlan plan, Dictionary<string, PagePlan> byName, ILookup<string, PagePlan> bySource)
    {
        var descriptions = plan.Descriptions.Distinct().Take(8).ToList();
        var facts = plan.Facts.DistinctBy(f => (f.Text, f.Citation)).Take(MaxFactsPerPage).ToList();
        var hash = WikiText.Hash(JsonSerializer.Serialize(new
        {
            plan.Title, plan.Kind, Aliases = plan.Aliases.Order(StringComparer.Ordinal), descriptions, facts, wiki.Language, wiki.Guidelines
        }));
        return new(plan, hash, () => new(plan.Title, plan.Kind, plan.Aliases.Order(StringComparer.Ordinal).ToList(), descriptions, facts,
            LinkCandidates(plan, byName, bySource), plan.Page?.Content, wiki.Language, wiki.Guidelines));
    }

    /// <summary>Pages the text may link to: named relations first, then the module, then pages written from the same sources.</summary>
    private static List<PageReference> LinkCandidates(PagePlan plan, Dictionary<string, PagePlan> byName, ILookup<string, PagePlan> bySource) =>
        plan.Related.Select(k => byName.GetValueOrDefault(k)).Concat(plan.Modules)
            .Concat(plan.Sources.Keys.Take(20).SelectMany(k => bySource[k]))
            .Where(p => p is not null && !ReferenceEquals(p, plan)).Distinct().Take(40)
            .Select(p => new PageReference(p!.Slug, p.Title, p.Kind, WikiText.Truncate(p.Page?.Summary is { Length: > 0 } s ? s : p.Descriptions.FirstOrDefault() ?? p.FixedSummary, 200)))
            .ToList();

    private Task<WrittenPage> WritePageAsync(Job job, CancellationToken ct) => job.Brief is { } brief
        ? model.WritePageAsync(brief(), ct)
        : Task.FromResult(new WrittenPage(job.Plan.FixedSummary!, SourceContent(job.Plan)));

    private void Apply(WikiBuild run, Job job, WrittenPage written, Dictionary<string, PagePlan> byName)
    {
        var plan = job.Plan;
        if (plan.Page is null)
        {
            db.WikiPages.Add(plan.Page = new WikiPage { WikiId = run.Wiki.Id, Slug = plan.Slug });
            run.Stats.PagesCreated++;
        }
        else
        {
            run.Stats.PagesUpdated++;
        }

        var page = plan.Page;
        (page.Title, page.Kind, page.Aliases) = (plan.Title, plan.Kind, plan.Aliases.Order(StringComparer.Ordinal).Take(20).ToArray());
        page.Summary = WikiText.Truncate(written.Summary?.Trim(), 1000);
        // Only links to pages that exist are kept as links; the others stay as plain text.
        page.Content = WikiText.ReplaceLinks(written.Content?.Trim() ?? "", (slug, label) =>
            byName.GetValueOrDefault(slug) is { } target ? $"[[{target.Slug}|{label}]]" : null);
        (page.InputHash, page.Stale, page.UpdatedUtc, page.Embedding) = (job.Hash, false, DateTime.UtcNow, null);
        plan.Written = true;
    }

    /// <summary>Provenance is brought in line for every page, rewritten or not: it decides who may read the page.</summary>
    private async Task SyncProvenanceAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        var existing = (await db.WikiPageSources.Where(s => s.Page!.WikiId == run.Wiki.Id).ToListAsync(ct)).ToLookup(s => s.PageId);
        foreach (var plan in plans.Where(p => p.Page is not null))
        {
            var current = existing[plan.Page!.Id].ToDictionary(s => s.SourceKey, StringComparer.Ordinal);
            foreach (var (key, documentId) in plan.Sources)
                if (current.Remove(key, out var source)) source.DocumentId = documentId;
                else db.WikiPageSources.Add(new WikiPageSource { PageId = plan.Page.Id, SourceKey = key, DocumentId = documentId });
            db.WikiPageSources.RemoveRange(current.Values);
        }
        // What is still marked was not rewritten because its content did not need to change, unless a source failed
        // or the page itself could not be written.
        if (run.Stats.SourcesFailed == 0)
            foreach (var plan in plans.Where(p => p.Page is { Stale: true } && !p.Failed)) plan.Page!.Stale = false;
        await db.SaveChangesAsync(ct);
    }

    /// <summary>The page of a document lists its subjects; it is composed without the model.</summary>
    private static string SourceContent(PagePlan plan)
    {
        var content = new StringBuilder(plan.FixedSummary);
        if (plan.Items.Count == 0) return content.ToString();
        content.AppendLine().AppendLine().AppendLine("## Subjects");
        foreach (var item in plan.Items.OrderBy(i => PagePlan.Rank(i.Kind)).ThenBy(i => i.Title, StringComparer.OrdinalIgnoreCase))
            content.Append("- [[").Append(item.Slug).Append('|').Append(item.Title.Replace("]", ")").Replace("|", "/")).Append("]] (").Append(item.Kind).AppendLine(")");
        return content.ToString().TrimEnd();
    }
}
