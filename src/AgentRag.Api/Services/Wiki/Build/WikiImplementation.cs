using System.Globalization;
using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>
/// Second half of the fifth stage, and the link the wiki exists for: which code implements each functional subject. The
/// model searches the repositories with the same tools as the chat agent and confirms what it finds before linking.
/// </summary>
internal sealed class WikiImplementation(AppDbContext db, WikiModel model, WikiRunTracker tracker, IServiceScopeFactory scopes,
    IOptions<WikiOptions> options, ILogger<WikiImplementation> logger)
{
    public async Task LinkAsync(WikiBuild run, List<PagePlan> plans, CancellationToken ct)
    {
        var code = plans.Where(p => p.Page is not null && WikiPageKinds.Technical.Contains(p.Kind)).ToList();
        var existing = (await db.WikiLinks.Where(l => l.WikiId == run.Wiki.Id && l.Kind == WikiLinkKinds.Implements).ToListAsync(ct)).ToLookup(l => l.ToPageId);
        var subjects = Targets(run, plans, code, existing);
        if (subjects.Count == 0) return;

        var index = new CodePageIndex(code);
        var tools = new WikiCodeTools(scopes, run.Row.RequestedById, run.Wiki.FolderId, ct).All;
        var done = 0;
        foreach (var batch in subjects.Chunk(options.Value.Parallelism))
        {
            await tracker.EnterAsync(run, WikiStages.Linking, done, subjects.Count, ct);
            var searches = ModelCalls.InParallelAsync(batch, plan => model.FindImplementationAsync(
                new(plan.Slug, plan.Title, plan.Kind, plan.Page!.Summary), plan.Page.Content, index.CandidatesFor(plan), tools, ct), ct);
            await foreach (var (plan, found, error) in searches)
            {
                done++;
                if (found is null)
                {
                    logger.LogWarning(error, "Wiki {WikiId}: implementation search failed for {Slug}", run.Wiki.Id, plan.Slug);
                }
                else
                {
                    run.Stats.PagesLinkedToCode++;
                    db.WikiLinks.RemoveRange(existing[plan.Page!.Id]);
                    db.WikiLinks.AddRange(index.Resolve(found).Select(l => new WikiLink
                    {
                        WikiId = run.Wiki.Id, FromPageId = l.Key, ToPageId = plan.Page.Id, Kind = WikiLinkKinds.Implements,
                        Note = l.Value.Note, Evidence = l.Value.Evidence, Origin = WikiLinkOrigins.Model
                    }));
                }
                await tracker.ProgressAsync(run, WikiStages.Linking, done, subjects.Count, ct);
            }
        }
        await tracker.EnterAsync(run, WikiStages.Linking, subjects.Count, subjects.Count, ct);
    }

    /// <summary>
    /// Functional pages to search in the code: the rewritten ones and, when the code changed, those still without an
    /// implementation.
    /// </summary>
    private List<PagePlan> Targets(WikiBuild run, List<PagePlan> plans, List<PagePlan> code, ILookup<int, WikiLink> existing)
    {
        if (code.Count == 0) return [];
        var codeChanged = code.Any(p => p.Written);
        return plans.Where(p => p.Page is not null && p.Family == PageFamilies.Functional)
            .Where(p => p.Written || run.Row.Mode == WikiRunModes.Full || (codeChanged && !existing[p.Page!.Id].Any()))
            .OrderBy(p => PagePlan.Rank(p.Kind)).ThenByDescending(p => p.Facts.Count).Take(options.Value.MaxLinkedPages).ToList();
    }

    /// <summary>The pages about code, found by the words they share with a subject, by slug or by file path.</summary>
    private sealed class CodePageIndex
    {
        private readonly List<PagePlan> modules;
        private readonly Dictionary<string, PagePlan> bySlug;
        private readonly Dictionary<PagePlan, HashSet<string>> words;
        /// <summary>File path to the module page that covers it, for links the model found by reading a file.</summary>
        private readonly Dictionary<string, (int RepositoryId, PagePlan Module)> byPath = new(StringComparer.Ordinal);

        public CodePageIndex(List<PagePlan> code)
        {
            modules = code.Where(p => p.Family == PageFamilies.Module).ToList();
            bySlug = code.ToDictionary(p => p.Slug, StringComparer.Ordinal);
            words = code.ToDictionary(p => p, Words);
            foreach (var module in modules)
            {
                foreach (var key in module.Sources.Keys)
                {
                    if (key.Split(':', 3) is ["repo", var repository, var path] && int.TryParse(repository, CultureInfo.InvariantCulture, out var repositoryId))
                        byPath.TryAdd(path, (repositoryId, module));
                }
            }
        }

        /// <summary>Code pages sharing words with the subject, then a few modules, as leads for the model.</summary>
        public List<PageReference> CandidatesFor(PagePlan subject)
        {
            var own = Words(subject);
            return words.Select(w => (Plan: w.Key, Score: w.Value.Count(own.Contains))).Where(c => c.Score > 0)
                .OrderByDescending(c => c.Score).Take(12).Select(c => c.Plan)
                .Concat(modules.Take(8)).Distinct()
                .Select(p => new PageReference(p.Slug, p.Title, p.Kind, WikiText.Truncate(p.Page!.Summary, 200))).ToList();
        }

        /// <summary>The code pages the model named, by page id, each with its note and the line that proves it.</summary>
        public Dictionary<int, (string? Note, string? Evidence)> Resolve(ImplementationLinks found)
        {
            var links = new Dictionary<int, (string? Note, string? Evidence)>();
            foreach (var link in found.Links ?? [])
            {
                var path = link.Path?.Trim().TrimStart('/') ?? "";
                var file = byPath.GetValueOrDefault(path);
                var page = (link.Slug is { Length: > 0 } slug ? bySlug.GetValueOrDefault(WikiText.Slug(slug)) ?? bySlug.GetValueOrDefault(slug) : null) ?? file.Module;
                if (page?.Page is null) continue;
                var evidence = file.Module is null ? null : WikiText.CodeCitation(file.RepositoryId, path, link.Line is > 0 ? link.Line : null);
                links.TryAdd(page.Page.Id, (string.IsNullOrWhiteSpace(link.Note) ? null : WikiText.Truncate(link.Note.Trim(), 1000), evidence));
            }
            return links;
        }

        private static HashSet<string> Words(PagePlan plan) =>
            WikiText.Slug($"{plan.Title} {string.Join(' ', plan.Aliases)} {plan.Page!.Summary}", 2000).Split('-').Where(w => w.Length >= 4).ToHashSet(StringComparer.Ordinal);
    }
}
