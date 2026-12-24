using AgentRag.Api.Services;

public class CodeReferencesTests
{
    /// <summary>"Owner>Target:line" for each use found in the last file, once all of them are declared.</summary>
    private static string[] Uses(params (string Path, string Text)[] files)
    {
        var references = new CodeReferences();
        foreach (var (path, text) in files) references.Declare(new(1, path), text);
        return references.Uses(new(1, files[^1].Path), files[^1].Text).Select(u => $"{u.Owner?.Name}>{u.Target.Name}:{u.Line}").ToArray();
    }

    private const string Invoice = "public class InvoiceService\n{\n}\n";

    [Fact]
    public void Uses_TypeNamedInAnotherClass_IsFoundOnceWithItsFirstLine() =>
        Assert.Equal(["OrderService>InvoiceService:3"], Uses(("Invoice.cs", Invoice), ("Order.cs", """
            namespace Shop;

            public class OrderService(InvoiceService invoices)
            {
                private readonly InvoiceService invoices = invoices;
            }
            """)));

    [Fact]
    public void Uses_AfterADeclarationEnds_BelongToTheNextOne() =>
        Assert.Equal(["OrderService>InvoiceService:3", ">InvoiceService:6", "BillingJob>InvoiceService:9"], Uses(("Invoice.cs", Invoice), ("Order.cs", """
            public class OrderService
            {
                public InvoiceService Get() => null;
            }

            [Uses(typeof(InvoiceService))]
            public class BillingJob
            {
                private InvoiceService invoices;
            }
            """)).Select(u => u.Replace("Get>", "OrderService>")));

    [Fact]
    public void Uses_TypeScriptComponentWithParametersOverSeveralLines_KeepsItsBody() =>
        Assert.Equal([">useWiki:1", "WikiHome>useWiki:6"], Uses(("useWiki.ts", "export function useWiki(id: number) {\n}\n"), ("WikiHome.tsx", """
            import { useWiki } from './useWiki'
            export function WikiHome({ id }: {
              id: number
            }) {
              // useWiki in a comment is not a use
              const state = useWiki(id)
            }
            """)));

    [Theory]
    [InlineData("// InvoiceService is mentioned", "a comment")]
    [InlineData("var x = \"InvoiceService\";", "a string")]
    [InlineData("var x = order.InvoiceService;", "a property of the same name")]
    [InlineData("/*\n InvoiceService\n*/", "a block comment")]
    [InlineData("var x = \"\"\"\n    InvoiceService\n    \"\"\";", "a raw string")]
    public void Uses_NameThatIsNotAUse_IsIgnored(string line, string because) =>
        Assert.True(Uses(("Invoice.cs", Invoice), ("Order.cs", $"public class OrderService\n{{\n{line}\n}}\n")).Length == 0, because);

    [Fact]
    public void Uses_NameDeclaredTwice_OrInAnotherLanguageOrRepository_IsLeftOut()
    {
        const string order = "public class OrderService\n{\n    InvoiceService x;\n}\n";
        Assert.Empty(Uses(("a/Invoice.cs", Invoice), ("b/Invoice.cs", Invoice), ("Order.cs", order)));
        Assert.Empty(Uses(("InvoiceService.tsx", "export function InvoiceService() {\n}\n"), ("Order.cs", order)));

        var references = new CodeReferences();
        references.Declare(new(1, "Invoice.cs"), Invoice);
        Assert.Empty(references.Uses(new(2, "Order.cs"), order));
    }

    [Fact]
    public void Uses_FunctionCalledOnAnObject_IsAUse_AndACommonWordIsNot() =>
        Assert.Equal(["Report>computeTotal:2"], Uses(("math.ts", "export function computeTotal() {\n}\nexport function run() {\n}\n"),
            ("report.ts", "export class Report {\n  total = math.computeTotal()\n  go() { return run() }\n}\n")));

    [Fact]
    public void Uses_MethodOfAClass_CountsOnlyInAFileThatNamesTheClass()
    {
        const string wikis = "public class WikiService\n{\n    public Task UpdateAsync() => null;\n}\n";
        // UserManager.UpdateAsync belongs to a library, but nothing in the name says so.
        Assert.Empty(Uses(("Wikis.cs", wikis), ("Users.cs", "public class SignIn(UserManager users)\n{\n    void Save() => users.UpdateAsync();\n}\n")));
        Assert.Equal(["Controller>WikiService:1", "Controller>UpdateAsync:3"],
            Uses(("Wikis.cs", wikis), ("Controller.cs", "public class Controller(WikiService wikis)\n{\n    void Save() => wikis.UpdateAsync();\n}\n")));
    }

    [Fact]
    public void Find_ReturnsTheOnlyDeclaration_ConstantsIncluded()
    {
        var references = new CodeReferences();
        references.Declare(new(1, "Limits.cs"), "public static class Limits\n{\n    public const int MaxPages = 3;\n}\n");
        references.Declare(new(1, "data.json"), "{ \"class Fake\": 1 }");

        Assert.Equal(new CodeDeclaration("MaxPages", new(1, "Limits.cs"), 3), references.Find(1, "MaxPages"));
        Assert.Null(references.Find(2, "MaxPages"));
        Assert.Null(references.Find(1, "Fake"));
    }
}
