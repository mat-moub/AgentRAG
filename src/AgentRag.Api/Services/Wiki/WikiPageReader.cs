using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public record WikiPageSummary(string Slug, string Title, string Kind, string Summary, bool Stale, DateTime UpdatedUtc);
/// <param name="Link">Kind of the link; for "implements" the code page is the origin and the functional page the target.</param>
/// <param name="Evidence">Citation of the text or line that shows the link.</param>
/// <param name="Origin">"code" when a line of the source code shows the link, "model" when the model stated it.</param>
public record WikiLinkDto(string Slug, string Title, string Kind, string Link, string? Note, string? Evidence = null, string Origin = WikiLinkOrigins.Model);
/// <param name="Citations">Citations of the content, resolved to readable documents and passages; unresolved ones are left out.</param>
public record WikiPageDetail(int WikiId, string Slug, string Title, string Kind, string[] Aliases, string Summary, string Content,
    bool Stale, DateTime UpdatedUtc, IReadOnlyList<WikiLinkDto> Links, IReadOnlyList<WikiLinkDto> Backlinks, IReadOnlyList<WikiSourceDto> Sources,
    IReadOnlyList<WikiCitationDto>? Citations = null);

/// <summary>Lists and reads the pages of a wiki.</summary>
public class WikiPageReader(AppDbContext db, LibraryAccess access, WikiAccess wikiAccess, WikiCitations citations)
{
    public async Task<IReadOnlyList<WikiPageSummary>> ListAsync(string userId, int wikiId, CancellationToken ct,
        string? kind = null, string? query = null, int offset = 0, int limit = 500)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var pages = wikiAccess.VisiblePages(snapshot, wikiId);
        if (!string.IsNullOrWhiteSpace(kind)) pages = pages.Where(p => p.Kind == kind);
        if (!string.IsNullOrWhiteSpace(query)) pages = pages.Containing(db, query.Trim(), content: false);
        return await pages.OrderBy(p => p.Kind).ThenBy(p => p.Title).Skip(offset).Take(limit)
            .Select(p => new WikiPageSummary(p.Slug, p.Title, p.Kind, p.Summary, p.Stale, p.UpdatedUtc)).ToListAsync(ct);
    }

    public async Task<WikiPageDetail> ReadAsync(string userId, int wikiId, string slug, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        var visible = wikiAccess.VisiblePages(snapshot, wikiId);
        var wanted = WikiText.Slug(slug);
        var page = await visible.SingleOrDefaultAsync(p => p.Slug == slug || p.Slug == wanted, ct)
            ?? throw new LibraryException(404, "This page is unavailable.");
        var links = await db.WikiLinks.AsNoTracking().Where(l => l.FromPageId == page.Id && visible.Any(p => p.Id == l.ToPageId))
            .Select(l => new WikiLinkDto(l.ToPage!.Slug, l.ToPage.Title, l.ToPage.Kind, l.Kind, l.Note, l.Evidence, l.Origin)).ToListAsync(ct);
        var backlinks = await db.WikiLinks.AsNoTracking().Where(l => l.ToPageId == page.Id && visible.Any(p => p.Id == l.FromPageId))
            .Select(l => new WikiLinkDto(l.FromPage!.Slug, l.FromPage.Title, l.FromPage.Kind, l.Kind, l.Note, l.Evidence, l.Origin)).ToListAsync(ct);
        return new(wikiId, page.Slug, page.Title, page.Kind, page.Aliases, page.Summary, page.Content, page.Stale, page.UpdatedUtc,
            Order(links), Order(backlinks), await citations.SourcesAsync([page.Id], ct), await citations.ResolveAsync(snapshot, [page.Content], ct));
    }

    /// <summary>
    /// The entry document as a file to keep next to the code: its links to pages become plain text, and its citations
    /// links to the files of the repository.
    /// </summary>
    public async Task<string> ExportOverviewAsync(string userId, int wikiId, CancellationToken ct)
    {
        var page = await ReadAsync(userId, wikiId, WikiBuilder.OverviewSlug, ct);
        return $"""
            <!-- Generated on {page.UpdatedUtc:yyyy-MM-dd} from the documents and code of the project. It describes the project; check it before relying on it. -->
            # {page.Title}

            {page.Summary}

            {WikiText.ToPlainMarkdown(page.Content)}

            """;
    }

    /// <summary>Document that currently holds a repository file, so a repo: citation can be opened.</summary>
    public async Task<int> ResolveRepositoryFileAsync(string userId, int repositoryId, string path, CancellationToken ct)
    {
        var documents = await access.ReadableDocumentsAsync(userId, ct: ct);
        var id = await documents.Where(d => d.RepositoryId == repositoryId && d.SourcePath == path).Select(d => (int?)d.Id).FirstOrDefaultAsync(ct);
        return id ?? throw new LibraryException(404, "This file is no longer in the synchronised repository.");
    }

    /// <summary>Links between documentation and code first: they are what a reader comes for.</summary>
    internal static IReadOnlyList<WikiLinkDto> Order(List<WikiLinkDto> links) =>
        links.OrderBy(l => l.Link != WikiLinkKinds.Implements).ThenBy(l => l.Kind).ThenBy(l => l.Title, StringComparer.OrdinalIgnoreCase).ToList();
}
