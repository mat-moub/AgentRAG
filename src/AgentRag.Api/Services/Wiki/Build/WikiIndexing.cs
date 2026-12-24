using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <summary>Last stage: the overview and its links, page embeddings and the checks. The only one of a lint run.</summary>
internal sealed class WikiIndexing(AppDbContext db, EmbeddingService embeddings, WikiOverviewWriter overviews, WikiRunTracker tracker)
{
    /// <summary>Most pages named as examples in the outcome of a run.</summary>
    private const int MaxExamples = 30;

    public async Task RunAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        await tracker.EnterAsync(run, WikiStages.Indexing, 0, 0, ct);
        var pages = await db.WikiPages.Where(p => p.WikiId == run.Wiki.Id).ToListAsync(ct);
        if (run.Row.Mode != WikiRunModes.Lint) pages = await overviews.WriteAsync(run, scope, pages, ct);
        await LinkOverviewAsync(run, pages, ct);
        if (db.Database.IsRelational()) await EmbedAsync(pages, ct);
        await CheckAsync(run, scope, pages, ct);
    }

    /// <summary>Links the overview to the pages it names, so the graph can be entered from it, and counts the links that lead nowhere.</summary>
    private async Task LinkOverviewAsync(WikiBuild run, List<WikiPage> pages, CancellationToken ct)
    {
        var bySlug = pages.ToDictionary(p => p.Slug, StringComparer.Ordinal);
        foreach (var page in pages) run.Stats.BrokenLinks += WikiText.LinkedSlugs(page.Content).Count(slug => !bySlug.ContainsKey(slug));
        if (pages.FirstOrDefault(p => p.Kind == WikiPageKinds.Overview) is not { } overview) return;
        var named = WikiText.LinkedSlugs(overview.Content).Select(slug => bySlug.GetValueOrDefault(slug)).Where(p => p is not null && p != overview)
            .Select(p => new WikiLink { WikiId = run.Wiki.Id, FromPageId = overview.Id, ToPageId = p!.Id, Kind = WikiLinkKinds.Related });
        await db.SyncWikiLinksAsync(await db.WikiLinks.Where(l => l.FromPageId == overview.Id).ToListAsync(ct), named, ct);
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
        var links = await db.WikiLinks.AsNoTracking().Where(l => l.WikiId == run.Wiki.Id).Select(l => new { l.FromPageId, l.ToPageId, l.Kind, l.Origin }).ToListAsync(ct);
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
        run.Stats.CodeLinks = links.Count(l => l.Origin == WikiLinkOrigins.Code);
    }
}
