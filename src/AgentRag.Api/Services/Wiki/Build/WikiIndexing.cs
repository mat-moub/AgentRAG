using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Last stage: the overview, the links found in the text, page embeddings and the checks. The only one of a lint run.</summary>
internal sealed class WikiIndexing(AppDbContext db, EmbeddingService embeddings, WikiOverviewWriter overviews, WikiRunTracker tracker)
{
    /// <summary>Most pages named as examples in the outcome of a run.</summary>
    private const int MaxExamples = 30;

    public async Task RunAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        await tracker.EnterAsync(run, WikiStages.Indexing, 0, 0, ct);
        var pages = await db.WikiPages.Where(p => p.WikiId == run.Wiki.Id).ToListAsync(ct);
        if (run.Row.Mode != WikiRunModes.Lint) pages = await overviews.WriteAsync(run, pages, ct);
        await LinkMentionsAsync(run, pages, ct);
        if (db.Database.IsRelational()) await EmbedAsync(pages, ct);
        await CheckAsync(run, scope, pages, ct);
    }

    private async Task LinkMentionsAsync(WikiBuild run, List<WikiPage> pages, CancellationToken ct)
    {
        var targets = new Dictionary<string, WikiPage>(StringComparer.Ordinal);
        foreach (var page in pages) targets[page.Slug] = page;
        foreach (var page in pages)
        {
            foreach (var key in page.Aliases.Select(a => WikiText.Slug(a)).Prepend(WikiText.Slug(page.Title)))
                targets.TryAdd(key, page);
        }

        var stronger = (await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == run.Wiki.Id && l.Kind != WikiLinkKinds.Mentions)
            .Select(l => new { l.FromPageId, l.ToPageId }).ToListAsync(ct)).Select(l => (l.FromPageId, l.ToPageId)).ToHashSet();
        var mentions = new HashSet<(int From, int To, string Kind)>();
        foreach (var page in pages)
        {
            foreach (var slug in WikiText.LinkedSlugs(page.Content))
            {
                if (!targets.TryGetValue(slug, out var target)) run.Stats.BrokenLinks++;
                // A typed link between two pages already says more than a mention.
                else if (target.Id != page.Id && !stronger.Contains((page.Id, target.Id))) mentions.Add((page.Id, target.Id, WikiLinkKinds.Mentions));
            }
        }

        await db.SyncWikiLinksAsync(run.Wiki.Id, mentions, [WikiLinkKinds.Mentions], ct);
    }

    private async Task EmbedAsync(List<WikiPage> pages, CancellationToken ct)
    {
        foreach (var batch in pages.Where(p => p.Embedding is null).Chunk(embeddings.BatchSize))
        {
            var vectors = await embeddings.GenerateAsync(batch.Select(p => $"{p.Title}\n{string.Join(", ", p.Aliases)}\n{p.Summary}").ToArray(), ct: ct);
            for (var i = 0; i < batch.Length; i++) batch[i].Embedding = EmbeddingService.ToHalfVector(vectors[i].Vector);
            await db.SaveChangesAsync(ct);
        }
    }

    /// <summary>Counts what the wiki holds and names what looks wrong, for the outcome shown to the user.</summary>
    private async Task CheckAsync(WikiBuild run, WikiScope scope, List<WikiPage> pages, CancellationToken ct)
    {
        var links = await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == run.Wiki.Id).Select(l => new { l.FromPageId, l.ToPageId, l.Kind }).ToListAsync(ct);
        var overview = pages.FirstOrDefault(p => p.Kind == WikiPageKinds.Overview)?.Id;
        var connected = links.Where(l => l.FromPageId != overview).SelectMany(l => new[] { l.FromPageId, l.ToPageId }).ToHashSet();
        var keys = scope.Documents.Values.Select(WikiDelta.Key).ToHashSet(StringComparer.Ordinal);
        run.Stats.OrphanPages = pages.Where(p => p.Kind != WikiPageKinds.Overview && !connected.Contains(p.Id)).Select(p => p.Title).Take(MaxExamples).ToList();
        run.Stats.UnresolvedCitations = pages.SelectMany(p => WikiText.Citations(p.Content)).Count(c => c.DocumentId is { } id
            ? !scope.Documents.ContainsKey(id)
            : !keys.Contains($"repo:{c.RepositoryId}:{c.Path}"));
        var implemented = links.Where(l => l.Kind == WikiLinkKinds.Implements).Select(l => l.ToPageId).ToHashSet();
        if (pages.Any(p => WikiPageKinds.Technical.Contains(p.Kind)))
        {
            run.Stats.WithoutImplementation = pages.Where(p => p.Kind is WikiPageKinds.Feature or WikiPageKinds.Rule && !implemented.Contains(p.Id))
                .Select(p => p.Title).Take(MaxExamples).ToList();
        }

        (run.Stats.Pages, run.Stats.Links, run.Stats.ImplementationLinks) = (pages.Count, links.Count, links.Count(l => l.Kind == WikiLinkKinds.Implements));
    }
}
