using System.Text;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>
/// Fourth stage: writes the pages whose facts changed and removes those that lost their subject. A page is a card made of
/// what was extracted, word for word: its description, then its facts with their citations. No model call.
/// </summary>
internal sealed class WikiWriting(AppDbContext db, WikiRunTracker tracker)
{
    private const int MaxFactsPerPage = 60;
    private const int MaxSummaryLength = 1000;
    /// <summary>Pages saved at once, so progress moves on a large graph.</summary>
    private const int BatchSize = 200;

    public async Task RunAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        await RemoveObsoleteAsync(run, plans, ct);
        var done = 0;
        foreach (var batch in plans.Chunk(BatchSize))
        {
            await tracker.EnterAsync(run, WikiStages.Writing, done, plans.Count, ct);
            foreach (var plan in batch) Write(run, plan);
            done += batch.Length;
        }
        await tracker.EnterAsync(run, WikiStages.Writing, plans.Count, plans.Count, ct);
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

    /// <summary>Writes the card of a page, unless it already says the same thing.</summary>
    private void Write(WikiBuild run, PagePlan plan)
    {
        var aliases = plan.Aliases.Order(StringComparer.Ordinal).Take(20).ToArray();
        var (summary, content) = Card(plan);
        var hash = WikiText.Hash(string.Join('\n', [plan.Title, plan.Kind, string.Join('|', aliases), summary, content]));
        if (plan.Page?.InputHash == hash) return;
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
        (page.Title, page.Kind, page.Aliases, page.Summary, page.Content) = (plan.Title, plan.Kind, aliases, summary, content);
        (page.InputHash, page.Stale, page.UpdatedUtc, page.Embedding) = (hash, false, DateTime.UtcNow, null);
        plan.Written = true;
    }

    /// <summary>
    /// The fullest description is the summary; the content holds the other ones, then the facts. No headings: the card is
    /// in the language of the sources, which is not known here.
    /// </summary>
    internal static (string Summary, string Content) Card(PagePlan plan)
    {
        // Text of the sources, never links: "[[x]]" found in it is not a page of this graph.
        var descriptions = plan.Descriptions.Select(PlainText).Distinct(StringComparer.OrdinalIgnoreCase).OrderByDescending(d => d.Length).ToList();
        var content = new StringBuilder();
        foreach (var description in descriptions.Skip(1).Take(4)) content.AppendLine(description).AppendLine();
        // Several sources often state the same fact: it is said once, with every citation.
        foreach (var fact in plan.Facts.GroupBy(f => PlainText(f.Text).TrimEnd('.', ' '), StringComparer.OrdinalIgnoreCase).Take(MaxFactsPerPage))
        {
            content.Append("- ").Append(PlainText(fact.First().Text));
            foreach (var citation in fact.Select(f => f.Citation).Where(c => c is not null).Distinct()) content.Append(' ').Append(citation);
            content.AppendLine();
        }
        return (WikiText.Truncate(descriptions.FirstOrDefault(), MaxSummaryLength), content.ToString().TrimEnd());
    }

    /// <summary>One line without wiki links.</summary>
    private static string PlainText(string text) => WikiText.ReplaceLinks(string.Join(' ', text.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries)), (_, _) => null);

    /// <summary>Provenance is brought in line for every page, rewritten or not: it decides who may read the page.</summary>
    private async Task SyncProvenanceAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        var existing = (await db.WikiPageSources.Where(s => s.Page!.WikiId == run.Wiki.Id).ToListAsync(ct)).ToLookup(s => s.PageId);
        foreach (var plan in plans) db.SyncWikiPageSources(plan.Page!.Id, existing[plan.Page.Id], plan.Sources);
        // What is still marked was not rewritten because its content did not need to change, unless a source failed.
        if (run.Stats.SourcesFailed == 0)
            foreach (var plan in plans.Where(p => p.Page is { Stale: true })) plan.Page!.Stale = false;
        await db.SaveChangesAsync(ct);
    }
}

internal static class WikiPageSourceExtensions
{
    /// <summary>Makes the sources of a page exactly the given ones; the caller saves.</summary>
    public static void SyncWikiPageSources(this AppDbContext db, int pageId, IEnumerable<WikiPageSource> existing, IReadOnlyDictionary<string, int?> sources)
    {
        var current = existing.ToDictionary(s => s.SourceKey, StringComparer.Ordinal);
        foreach (var (key, documentId) in sources)
        {
            if (current.Remove(key, out var source)) source.DocumentId = documentId;
            else db.WikiPageSources.Add(new WikiPageSource { PageId = pageId, SourceKey = key, DocumentId = documentId });
        }
        db.WikiPageSources.RemoveRange(current.Values);
    }
}
