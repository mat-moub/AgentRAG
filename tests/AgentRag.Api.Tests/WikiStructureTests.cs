using AgentRag.Api.Data;
using AgentRag.Api.Services;

public class WikiStructureTests
{
    private static PagePlan Plan(string title, string kind, string family, params PageRelation[] relations)
    {
        var plan = new PagePlan { Title = title, Family = family, Slug = WikiText.Slug(title) + (family == PageFamilies.Technical ? "-code" : "") };
        plan.Kinds[kind] = 1;
        plan.Keys.Add(WikiText.Slug(title));
        plan.Relations.AddRange(relations);
        return plan;
    }

    private static PageRelation To(string target, string kind, string? evidence = null) => new(WikiText.Slug(target), kind, null, evidence);

    private static string[] Edges(CodeGraph code, params PagePlan[] plans) => WikiStructure.Edges([.. plans], code)
        .SelectMany(e => e.Value.Select(v => $"{e.Key.From.Slug} {v.Kind} {e.Key.To.Slug} {v.Origin}")).Order(StringComparer.Ordinal).ToArray();

    [Fact]
    public void Edges_KindThatDoesNotFitItsPages_BecomesRelated()
    {
        var service = Plan("OrderService", WikiPageKinds.Component, PageFamilies.Technical, To("Invoice", WikiLinkKinds.Stores), To("Mailer", WikiLinkKinds.Stores), To("Nowhere", WikiLinkKinds.Uses));
        var invoice = Plan("Invoice", WikiPageKinds.DataEntity, PageFamilies.Technical);
        var mailer = Plan("Mailer", WikiPageKinds.External, PageFamilies.Technical);

        Assert.Equal(["orderservice-code related mailer-code model", "orderservice-code stores invoice-code model"], Edges(new(), service, invoice, mailer));
    }

    [Fact]
    public void Edges_NameSharedByANotionAndItsCode_GoesToTheOneTheRelationMeans()
    {
        var rule = Plan("Late fee", WikiPageKinds.Rule, PageFamilies.Functional, To("Invoice", WikiLinkKinds.Governs));
        var service = Plan("BillingJob", WikiPageKinds.Component, PageFamilies.Technical, To("Invoice", WikiLinkKinds.Uses));
        var notion = Plan("Invoice", WikiPageKinds.Concept, PageFamilies.Functional);
        var entity = Plan("Invoice", WikiPageKinds.DataEntity, PageFamilies.Technical);

        Assert.Equal(["billingjob-code uses invoice-code model", "late-fee governs invoice model"], Edges(new(), rule, service, entity, notion));
    }

    [Fact]
    public void Edges_CodeConfirmsWhatTheModelStated_AndRelatedYieldsToABetterLink()
    {
        var service = Plan("OrderService", WikiPageKinds.Component, PageFamilies.Technical, To("Order", WikiLinkKinds.Stores, "[a](doc:1)"));
        var order = Plan("Order", WikiPageKinds.DataEntity, PageFamilies.Technical, To("OrderService", WikiLinkKinds.Related));
        var code = new CodeGraph();
        code.Uses[(service, order)] = "[b.cs:3](repo:1/b.cs#L3)";

        Assert.Equal(["orderservice-code stores order-code code"], Edges(code, service, order));
        Assert.Equal("[b.cs:3](repo:1/b.cs#L3)", Assert.Single(WikiStructure.Edges([service, order], code)[(service, order)]).Evidence);
    }

    [Fact]
    public void Card_SaysAFactOnceWithEveryCitation_AndKeepsNoLinkFoundInASource()
    {
        var plan = Plan("Late fee", WikiPageKinds.Rule, PageFamilies.Functional);
        plan.Descriptions.AddRange(["A fee.", "A fee charged after\n thirty days, see [[Invoice|the invoice]]."]);
        plan.Facts.AddRange([new("It is 5 %.", "[a](doc:1)"), new("it is 5 %", "[b](doc:2)"), new("It is 5 %.", "[a](doc:1)"), new("No citation.", null)]);

        var (summary, content) = WikiWriting.Card(plan);

        Assert.Equal("A fee charged after thirty days, see the invoice.", summary);
        Assert.Equal("A fee.\n\n- It is 5 %. [a](doc:1) [b](doc:2)\n- No citation.", content.ReplaceLineEndings("\n"));
    }

    [Fact]
    public void ProjectFiles_GuidesComeFirst_AndDeepOrOrdinaryFilesAreLeftOut()
    {
        ScopeDocument File(int id, string? path) => new(id, "x", path is null ? null : 1, path, "sha");

        var chosen = ProjectFiles.Choose([File(1, "web/package.json"), File(2, "src/Api/Api.csproj"), File(3, "README.md"), File(4, "AGENTS.md"),
            File(5, "a/b/c/README.md"), File(6, "src/Program.cs"), File(7, null), File(8, "web/README.md")]);

        Assert.Equal(["AGENTS.md", "README.md", "web/README.md", "web/package.json", "src/Api/Api.csproj"], chosen.Select(f => f.SourcePath!));
    }

    [Fact]
    public void ToPlainMarkdown_KeepsLabels_AndLinksFilesByPath() =>
        Assert.Equal("See Orders, the [b.cs:3](src/b.cs#L3), Spec · p.2 and [site](https://example.com).",
            WikiText.ToPlainMarkdown("See [[orders|Orders]], the [b.cs:3](repo:5/src/b.cs#L3), [Spec · p.2](doc:7#p2) and [site](https://example.com)."));
}
