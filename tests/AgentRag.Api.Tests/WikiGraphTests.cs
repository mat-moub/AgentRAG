using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;

public class WikiGraphTests
{
    /// <summary>
    /// index -related-> order-checkout, index -related-> loose;
    /// order-checkout -related-> free-shipping -related-> pricing;
    /// orders-module -implements-> order-checkout; orders-service -part-of-> orders-module.
    /// </summary>
    private static async Task<WikiLibrary> GraphLibraryAsync()
    {
        var library = new WikiLibrary();
        await using var db = library.Open();
        WikiPage Page(string slug, string kind, params int[] documents) => new()
        {
            WikiId = library.WikiId, Slug = slug, Title = slug, Kind = kind, Summary = slug + " summary",
            Sources = [.. documents.Select(d => new WikiPageSource { DocumentId = d, SourceKey = "doc:" + d })]
        };
        var code = await library.DocumentIdAsync(WikiLibrary.OrderServicePath);
        var pages = new[]
        {
            Page("index", WikiPageKinds.Overview), Page("order-checkout", WikiPageKinds.Feature, library.SpecId),
            Page("free-shipping", WikiPageKinds.Rule, library.SpecId), Page("pricing", WikiPageKinds.Concept),
            Page("orders-module", WikiPageKinds.Module, code), Page("orders-service", WikiPageKinds.Component, code), Page("loose", WikiPageKinds.Concept)
        };
        db.WikiPages.AddRange(pages);
        await db.SaveChangesAsync();
        int Id(string slug) => pages.Single(p => p.Slug == slug).Id;
        void Link(string from, string to, string kind) => db.WikiLinks.Add(new WikiLink { WikiId = library.WikiId, FromPageId = Id(from), ToPageId = Id(to), Kind = kind });
        Link("index", "order-checkout", WikiLinkKinds.Related);
        Link("index", "loose", WikiLinkKinds.Related);
        Link("order-checkout", "free-shipping", WikiLinkKinds.Related);
        Link("free-shipping", "pricing", WikiLinkKinds.Related);
        Link("orders-module", "order-checkout", WikiLinkKinds.Implements);
        Link("orders-service", "orders-module", WikiLinkKinds.PartOf);
        await db.SaveChangesAsync();
        return library;
    }

    private static async Task<WikiGraph> GraphAsync(WikiLibrary library, string? center = null, int depth = 1, string[]? kinds = null, bool sources = false)
    {
        await using var db = library.Open();
        return await library.Services(db).Graphs.GraphAsync(WikiLibrary.Reader, library.WikiId, default, center, depth, kinds, sources);
    }

    private static string[] Slugs(WikiGraph graph) => graph.Nodes.Select(n => n.Id).Order(StringComparer.Ordinal).ToArray();
    private static string[] Edges(WikiGraph graph) => graph.Edges.Select(e => $"{e.Source}>{e.Target}:{e.Kind}").Order(StringComparer.Ordinal).ToArray();

    [Fact]
    public async Task Graph_WholeWiki_ReturnsEveryPageAndLinkWithDegrees()
    {
        using var library = await GraphLibraryAsync();

        var graph = await GraphAsync(library);

        Assert.Equal(["free-shipping", "index", "loose", "order-checkout", "orders-module", "orders-service", "pricing"], Slugs(graph));
        Assert.Equal(["free-shipping>pricing:related", "index>loose:related", "index>order-checkout:related", "order-checkout>free-shipping:related",
            "orders-module>order-checkout:implements", "orders-service>orders-module:part-of"], Edges(graph));
        Assert.False(graph.Truncated);
        Assert.Equal(3, graph.Nodes.Single(n => n.Id == "order-checkout").Degree);
        Assert.Equal("feature", graph.Nodes.Single(n => n.Id == "order-checkout").Kind);
    }

    [Fact]
    public async Task Graph_CenterWithDepthOne_ReturnsDirectNeighboursInBothDirections()
    {
        using var library = await GraphLibraryAsync();

        var graph = await GraphAsync(library, "order-checkout", depth: 1);

        Assert.Equal(["free-shipping", "index", "order-checkout", "orders-module"], Slugs(graph));
        Assert.Equal(["index>order-checkout:related", "order-checkout>free-shipping:related", "orders-module>order-checkout:implements"], Edges(graph));
    }

    [Fact]
    public async Task Graph_CenterWithDepthTwo_WalksFurtherButNeverThroughTheOverview()
    {
        using var library = await GraphLibraryAsync();

        var graph = await GraphAsync(library, "Order Checkout", depth: 2);

        Assert.Equal(["free-shipping", "index", "order-checkout", "orders-module", "orders-service", "pricing"], Slugs(graph));
        Assert.DoesNotContain("loose", Slugs(graph));
        Assert.Equal(["free-shipping>pricing:related", "index>order-checkout:related", "order-checkout>free-shipping:related",
            "orders-module>order-checkout:implements", "orders-service>orders-module:part-of"], Edges(graph));
    }

    [Fact]
    public async Task Graph_DepthBelowOne_IsTreatedAsOne_AndUnknownCenterIsNotFound()
    {
        using var library = await GraphLibraryAsync();

        Assert.Equal(Slugs(await GraphAsync(library, "order-checkout", depth: 1)), Slugs(await GraphAsync(library, "order-checkout", depth: 0)));
        var error = await Assert.ThrowsAsync<LibraryException>(() => GraphAsync(library, "unknown-page"));
        Assert.Equal(404, error.Status);
    }

    [Fact]
    public async Task Graph_KindsFilter_KeepsOnlyThoseKindsAndTheLinksBetweenThem()
    {
        using var library = await GraphLibraryAsync();

        var graph = await GraphAsync(library, kinds: [WikiPageKinds.Feature, WikiPageKinds.Rule]);

        Assert.Equal(["free-shipping", "order-checkout"], Slugs(graph));
        Assert.Equal(["order-checkout>free-shipping:related"], Edges(graph));
        var technical = await GraphAsync(library, "order-checkout", depth: 2, kinds: [WikiPageKinds.Module, WikiPageKinds.Component]);
        Assert.Equal(["orders-module", "orders-service"], Slugs(technical));
    }

    [Fact]
    public async Task Graph_LinkKindsFilter_FollowsOnlyThoseLinks_AndDropsThePagesTheyLeaveAlone()
    {
        using var library = await GraphLibraryAsync();
        await using var db = library.Open();
        var graphs = library.Services(db).Graphs;

        var whole = await graphs.GraphAsync(WikiLibrary.Reader, library.WikiId, default, linkKinds: [WikiLinkKinds.PartOf]);
        var around = await graphs.GraphAsync(WikiLibrary.Reader, library.WikiId, default, "order-checkout", 4, linkKinds: [WikiLinkKinds.Implements, WikiLinkKinds.PartOf]);
        var alone = await graphs.GraphAsync(WikiLibrary.Reader, library.WikiId, default, "loose", 2, linkKinds: [WikiLinkKinds.Uses]);

        Assert.Equal(["orders-module", "orders-service"], Slugs(whole));
        Assert.All(whole.Nodes, n => Assert.Equal(1, n.Degree));
        Assert.Equal(["order-checkout", "orders-module", "orders-service"], Slugs(around));
        Assert.Equal(["loose"], Slugs(alone));
    }

    [Fact]
    public async Task Graph_IncludeEvidence_ResolvesWhatShowsEachLink_AndIsSilentOtherwise()
    {
        using var library = await GraphLibraryAsync();
        await using var db = library.Open();
        var link = await db.WikiLinks.SingleAsync(l => l.Kind == WikiLinkKinds.Implements);
        (link.Note, link.Evidence, link.Origin) = ("Creates the order.", WikiText.CodeCitation(library.RepositoryId, WikiLibrary.OrderServicePath, 5), WikiLinkOrigins.Code);
        await db.SaveChangesAsync();
        var graphs = library.Services(db).Graphs;

        var graph = await graphs.GraphAsync(WikiLibrary.Reader, library.WikiId, default, "order-checkout", linkKinds: [WikiLinkKinds.Implements], includeEvidence: true);
        var silent = await GraphAsync(library, "order-checkout");

        Assert.Equal(new WikiGraphEdge("orders-module", "order-checkout", WikiLinkKinds.Implements, link.Note, link.Evidence, WikiLinkOrigins.Code), Assert.Single(graph.Edges));
        var citation = Assert.Single(graph.Citations!);
        Assert.Equal((WikiLibrary.OrderServicePath, 5), (citation.Path, citation.Line));
        Assert.All(silent.Edges, e => Assert.Equal((null, null, null), (e.Note, e.Evidence, e.Origin)));
        Assert.Null(silent.Citations);
    }

    [Fact]
    public async Task Graph_IncludeSources_AddsDocumentNodesWithSourceEdges()
    {
        using var library = await GraphLibraryAsync();
        var code = await library.DocumentIdAsync(WikiLibrary.OrderServicePath);

        var graph = await GraphAsync(library, sources: true);

        var spec = graph.Nodes.Single(n => n.Id == $"doc:{library.SpecId}");
        Assert.Equal(("Order spec", "document", 2), (spec.Label, spec.Kind, spec.Degree));
        Assert.Equal(("code-file", 2), (graph.Nodes.Single(n => n.Id == $"doc:{code}").Kind, graph.Nodes.Single(n => n.Id == $"doc:{code}").Degree));
        Assert.Equal(["free-shipping>doc:" + library.SpecId + ":source", "order-checkout>doc:" + library.SpecId + ":source",
            "orders-module>doc:" + code + ":source", "orders-service>doc:" + code + ":source"], Edges(graph).Where(e => e.EndsWith(":source", StringComparison.Ordinal)));
        Assert.DoesNotContain((await GraphAsync(library)).Nodes, n => n.Id.StartsWith("doc:", StringComparison.Ordinal));
    }

    [Fact]
    public async Task Trace_ByFilePath_ReturnsTheModulePageAndTheFeaturesItImplements()
    {
        using var library = new WikiLibrary();
        await library.BuildAsync();
        await using var db = library.Open();

        var trace = await library.Services(db).Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, null, "\\" + WikiLibrary.OrderServicePath.Replace('/', '\\'), default);

        Assert.Contains(trace.Pages, p => p.Slug == "module-shop-src-orders");
        Assert.Contains(trace.Pages, p => p.Slug == "orderservice");
        var functional = trace.Functional.ToDictionary(l => l.Slug);
        Assert.Equal(["free-shipping", "order-checkout"], functional.Keys.Order(StringComparer.Ordinal));
        Assert.All(functional.Values, l => Assert.Equal(WikiLinkKinds.Implements, l.Link));
        Assert.Contains("repo:", functional["free-shipping"].Evidence);
        Assert.Contains(trace.Sources, s => s.Path == WikiLibrary.OrderServicePath);
    }

    [Fact]
    public async Task ReadPage_ResolvesCodeCitationsToTheDocumentAndPassageHoldingTheLine()
    {
        using var library = new WikiLibrary();
        await library.BuildAsync();
        await using var db = library.Open();
        var code = await library.DocumentIdAsync(WikiLibrary.OrderServicePath);

        var page = await library.Services(db).Pages.ReadAsync(WikiLibrary.Reader, library.WikiId, "orderservice", default);
        var trace = await library.Services(db).Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, null, WikiLibrary.OrderServicePath, default);

        Assert.Contains(new WikiCitationDto(code, WikiLibrary.OrderServicePath, 1, WikiLibrary.OrderServicePath, 5), page.Citations!);
        Assert.Contains(trace.Citations!, c => c.DocumentId == code && c.Line == 12 && c.Passage == 1);
        // Each page appears once among the code and functional neighbours, whatever the number of links to it.
        Assert.Equal(trace.Code.Count, trace.Code.Select(l => l.Slug).Distinct().Count());
    }

    [Fact]
    public async Task Search_QueryNotFoundAsAWhole_FindsPagesHoldingMostOfItsWords()
    {
        using var library = new WikiLibrary();
        await library.BuildAsync();
        await using var db = library.Open();

        var hits = await library.Services(db).Search.SearchAsync(WikiLibrary.Reader, library.WikiId, "How does OrderService return the amount?", 5, default);

        var hit = Assert.Single(hits, h => h.Slug == "orderservice");
        Assert.Equal("terms", hit.Match);
        Assert.Contains("OrderService", hit.Excerpt);
        Assert.Equal(["OrderService", "return", "amount"], WikiSearch.Terms("How does OrderService return the amount?"));
    }

    [Fact]
    public async Task Trace_ByFeature_ReturnsTheCodeThatImplementsIt()
    {
        using var library = new WikiLibrary();
        await library.BuildAsync();
        await using var db = library.Open();

        var trace = await library.Services(db).Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, "Order checkout", null, null, default);

        Assert.Equal("order-checkout", Assert.Single(trace.Pages).Slug);
        var module = Assert.Single(trace.Code, l => l.Link == WikiLinkKinds.Implements);
        Assert.Equal(("module-shop-src-orders", WikiPageKinds.Module, "Orders are created here."), (module.Slug, module.Kind, module.Note));
        Assert.Contains(trace.Functional, l => l.Slug == "free-shipping");
    }

    [Fact]
    public async Task Trace_ByDocumentOrWithoutAnyStart_ReturnsItsPagesOrIsRejected()
    {
        using var library = new WikiLibrary();
        await library.BuildAsync();
        await using var db = library.Open();
        var service = library.Services(db);

        var bySpec = await service.Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, library.SpecId, null, default);
        var error = await Assert.ThrowsAsync<LibraryException>(() => service.Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, null, null, default));
        var other = await service.Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, null, "Service.cs", default);
        var bySuffix = await service.Graphs.TraceAsync(WikiLibrary.Reader, library.WikiId, null, null, "Orders/OrderService.cs", default);

        Assert.Equal(new[] { "order-checkout", "free-shipping", "source-order-spec" }.Order(StringComparer.Ordinal), bySpec.Pages.Select(p => p.Slug).Order(StringComparer.Ordinal));
        Assert.Equal(400, error.Status);
        // A file name cut in the middle matches nothing; the end of the path at a folder boundary is enough.
        Assert.Empty(other.Pages);
        Assert.Contains(bySuffix.Pages, p => p.Slug == "module-shop-src-orders");
    }
}
