using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>First stage: what the wiki covers and what changed since its last run.</summary>
internal sealed class WikiListing(AppDbContext db, LibraryAccess access, WikiRunTracker tracker, IOptions<WikiOptions> options)
{
    /// <summary>Reads what the folder holds today.</summary>
    public async Task<WikiScope> ScopeAsync(WikiBuild run, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(run.Row.RequestedById, ct);
        var listed = await WikiAccess.ScopeDocuments(db, snapshot, run.Wiki.FolderId)
            .Select(d => new ScopeDocument(d.Id, d.Title, d.RepositoryId, d.SourcePath, d.SourceSha)).ToListAsync(ct);
        var folders = snapshot.Descendants(run.Wiki.FolderId).ToArray();
        run.Stats.SourcesExcluded = await db.Documents.CountAsync(d => d.FolderId != null && folders.Contains(d.FolderId.Value), ct) - listed.Count;
        var documents = listed.GroupBy(WikiDelta.Key, StringComparer.Ordinal).Select(g => g.MaxBy(d => d.Id)!).ToDictionary(d => d.Id);

        var code = documents.Values.Where(d => WikiDelta.Type(d) == WikiDelta.Code).ToList();
        var codeIds = code.Select(d => d.Id).ToArray();
        var lengths = await db.DocumentTexts.AsNoTracking().Where(t => codeIds.Contains(t.DocumentId))
            .Select(t => new { t.DocumentId, t.Content.Length }).ToDictionaryAsync(t => t.DocumentId, t => t.Length, ct);
        var modules = new Dictionary<string, CodeModule>(StringComparer.Ordinal);
        foreach (var repository in code.GroupBy(d => d.RepositoryId!.Value))
        {
            foreach (var module in CodeMap.Modules(repository.Select(d =>
                         new CodeFile(d.SourcePath!, d.Id, WikiDelta.Fingerprint(d), lengths.GetValueOrDefault(d.Id))), options.Value.ModuleCharacters))
                modules[$"module:{repository.Key}:{module.Key}"] = module;
        }

        var repositoryIds = documents.Values.Where(d => d.RepositoryId is not null).Select(d => d.RepositoryId!.Value).Distinct().ToArray();
        var repositories = (await db.Repositories.AsNoTracking().Where(r => repositoryIds.Contains(r.Id)).ToListAsync(ct))
            .ToDictionary(r => r.Id, r => RepositoryAddress.From(r).DisplayName);
        return new(documents, modules, repositories);
    }

    /// <summary>Brings the manifest of the wiki in line with its sources, and marks the pages of touched sources stale.</summary>
    public async Task UpdateManifestAsync(WikiBuild run, WikiScope scope, CancellationToken ct)
    {
        // Read without the extractions, which weigh far more than the rest of the manifest and are not compared.
        var manifest = await db.WikiSources.Where(s => s.WikiId == run.Wiki.Id).Select(s => new WikiSource
        {
            Id = s.Id, WikiId = s.WikiId, SourceKey = s.SourceKey, DocumentId = s.DocumentId, Fingerprint = s.Fingerprint, Type = s.Type, ProcessedUtc = s.ProcessedUtc
        }).ToListAsync(ct);
        var delta = WikiDelta.Compute(scope.Documents.Values, manifest.Where(s => s.Type != WikiDelta.Module));
        (run.Stats.SourcesAdded, run.Stats.SourcesChanged, run.Stats.SourcesRemoved) = (delta.Added.Count, delta.Changed.Count, delta.Removed.Count);

        await FollowTouchedSourcesAsync(run.Wiki.Id, UpdateSources(run.Wiki.Id, delta), ct);
        UpdateModules(run.Wiki.Id, scope, manifest);
        await tracker.EnterAsync(run, WikiStages.Listing, 0, 0, ct);
    }

    /// <returns>Key of each touched source and the document that now holds it; null when it is gone.</returns>
    private Dictionary<string, (int? DocumentId, bool Stale)> UpdateSources(int wikiId, WikiDeltaResult delta)
    {
        var touched = new Dictionary<string, (int? DocumentId, bool Stale)>(StringComparer.Ordinal);
        foreach (var source in delta.Removed)
        {
            db.WikiSources.Remove(source);
            touched[source.SourceKey] = (null, true);
        }
        foreach (var (source, document) in delta.Changed)
        {
            ExtractAgain(source, WikiDelta.Fingerprint(document));
            (source.DocumentId, source.Type) = (document.Id, WikiDelta.Type(document));
            touched[source.SourceKey] = (document.Id, true);
        }
        foreach (var (source, document) in delta.Relinked)
        {
            db.WikiSources.Attach(source);
            source.DocumentId = document.Id;
            touched[source.SourceKey] = (document.Id, false);
        }
        foreach (var document in delta.Added)
        {
            db.WikiSources.Add(new WikiSource
            {
                WikiId = wikiId, SourceKey = WikiDelta.Key(document), DocumentId = document.Id,
                Fingerprint = WikiDelta.Fingerprint(document), Type = WikiDelta.Type(document)
            });
        }
        return touched;
    }

    /// <summary>Pages written from a touched source follow it to its new document and are marked until rewritten.</summary>
    private async Task FollowTouchedSourcesAsync(int wikiId, Dictionary<string, (int? DocumentId, bool Stale)> touched, CancellationToken ct)
    {
        foreach (var keys in touched.Keys.Chunk(1000))
        {
            foreach (var source in await db.WikiPageSources.Include(s => s.Page)
                         .Where(s => s.Page!.WikiId == wikiId && keys.Contains(s.SourceKey)).ToListAsync(ct))
            {
                var (documentId, stale) = touched[source.SourceKey];
                if (documentId is null) db.WikiPageSources.Remove(source);
                else source.DocumentId = documentId;
                if (stale) source.Page!.Stale = true;
            }
        }
    }

    /// <summary>Module rows are derived from the code files: a module is extracted again when any of its files changed.</summary>
    private void UpdateModules(int wikiId, WikiScope scope, List<WikiSource> manifest)
    {
        var moduleRows = manifest.Where(s => s.Type == WikiDelta.Module).ToDictionary(s => s.SourceKey, StringComparer.Ordinal);
        foreach (var (key, module) in scope.Modules)
        {
            var fingerprint = CodeMap.Fingerprint(module);
            if (!moduleRows.TryGetValue(key, out var source))
                db.WikiSources.Add(new WikiSource { WikiId = wikiId, SourceKey = key, Type = WikiDelta.Module, Fingerprint = fingerprint });
            else if (source.Fingerprint != fingerprint)
                ExtractAgain(source, fingerprint);
        }
        db.WikiSources.RemoveRange(moduleRows.Values.Where(s => !scope.Modules.ContainsKey(s.SourceKey)));
    }

    /// <summary>Drops the extraction of a manifest row whose source has a new version.</summary>
    private void ExtractAgain(WikiSource source, string fingerprint)
    {
        db.ForgetExtraction(source);
        (source.Fingerprint, source.ProcessedUtc) = (fingerprint, DateTime.UtcNow);
    }
}

internal static class WikiSourceExtensions
{
    /// <summary>Clears the extraction of a manifest row, so the next build reads its source again; the caller saves.</summary>
    /// <param name="source">A row read without its extraction, or only its id: the extractions of a wiki are too large to load for this.</param>
    public static void ForgetExtraction(this AppDbContext db, WikiSource source)
    {
        var entry = db.WikiSources.Attach(source);
        source.Extraction = null;
        // Entity Framework cannot see that a value it did not read changes.
        entry.Property(s => s.Extraction).IsModified = true;
    }
}
