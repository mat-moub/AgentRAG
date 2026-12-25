using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;

public class WikiBenchmarkAutomationTests
{
    [Fact]
    public async Task Propose_AddsActiveQuestions_WithTheDocumentTheyComeFrom()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();

        var added = await lab.ProposeAsync();

        Assert.Equal(4, added.Count);
        Assert.All(added, q => Assert.True(q.Enabled));
        Assert.All(added, q => Assert.NotNull(q.SourceDocumentId));
        Assert.Equal(["Above 100 euros"], added[0].ExpectedFacts);
        await using var db = lab.Library.Open();
        var entry = Assert.Single(await db.AiUsage.ToListAsync());
        Assert.Equal((WikiLibrary.Owner, AiFeatures.Benchmark, 0.001m), (entry.UserId, entry.Feature, entry.CostUsd));
    }

    [Fact]
    public async Task Propose_ReadsTheDocumentsOfTheWikiOnly_AndNeverItsPages()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();

        await lab.ProposeAsync();

        var given = Assert.Single(lab.Chat.Proposals);
        Assert.Contains("Orders above 100 euros ship free of charge.", given);
        // Another audience, and what only the pages say.
        Assert.DoesNotContain("Salaries", given);
        Assert.DoesNotContain("Places and lists orders.", given);
        Assert.DoesNotContain("wiki", given, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Excerpts_JoinTheTwoFilesOfALinkShownByCode()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        var (service, controller) = (await lab.Library.DocumentIdAsync(WikiLibrary.OrderServicePath), await lab.Library.DocumentIdAsync(WikiLibrary.ControllerPath));
        await using (var db = lab.Library.Open())
        {
            var target = await db.WikiPages.FirstAsync(p => p.WikiId == lab.Library.WikiId && p.Sources.Any(s => s.DocumentId == service));
            db.WikiPageSources.RemoveRange(await db.WikiPageSources.Where(s => s.PageId == target.Id && s.DocumentId != service).ToListAsync());
            db.WikiLinks.RemoveRange(await db.WikiLinks.ToListAsync());
            var other = await db.WikiPages.FirstAsync(p => p.WikiId == lab.Library.WikiId && p.Id != target.Id);
            db.WikiLinks.Add(new WikiLink
            {
                WikiId = lab.Library.WikiId, FromPageId = other.Id, ToPageId = target.Id, Kind = WikiLinkKinds.Uses, Origin = WikiLinkOrigins.Code,
                Evidence = WikiText.CodeCitation(lab.Library.RepositoryId, WikiLibrary.ControllerPath, 5)
            });
            await db.SaveChangesAsync();
        }

        await lab.ProposeAsync();

        var given = Assert.Single(lab.Chat.Proposals);
        var linked = given[given.IndexOf("=== Excerpt 1", StringComparison.Ordinal)..given.IndexOf("=== Excerpt 2", StringComparison.Ordinal)];
        Assert.Contains("public int List()", linked);
        Assert.Contains("public decimal Total", linked);
        Assert.Equal(controller, (await lab.QuestionsAsync())[0].SourceDocumentId);
    }

    [Fact]
    public async Task Propose_LeavesOutWhatBreaksTheRulesOrIsAlreadyThere()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        await lab.AddAsync("When is shipping free?");
        lab.Chat.Proposal = $$"""
            {"questions":[
                {"excerpt":1,"question":"when is shipping free?","facts":["Above 100 euros"]},
                {"excerpt":99,"question":"Unknown excerpt?","facts":["A"]},
                {"excerpt":1,"question":"No fact?","facts":[" "]},
                {"excerpt":1,"question":"Too long?","facts":["{{new string('x', 301)}}"]},
                {"excerpt":1,"question":"Who pays?","facts":["The shop","The shop"]}]}
            """;

        var added = Assert.Single(await lab.ProposeAsync());

        Assert.Equal("Who pays?", added.Text);
        Assert.Equal(["The shop"], added.ExpectedFacts);
    }

    [Fact]
    public async Task Propose_KeepsAsideTheQuestionsPastTheActiveLimit()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 10);

        Assert.Equal([true, true, false, false], (await lab.ProposeAsync()).Select(q => q.Enabled));
    }

    [Theory]
    [InlineData("""{"questions":[]}""")]
    [InlineData("not json")]
    public async Task Propose_WithoutAnyUsableQuestion_SaysSo(string answer)
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        lab.Chat.Proposal = answer;

        Assert.Equal(409, (await Assert.ThrowsAsync<LibraryException>(() => lab.ProposeAsync())).Status);
        Assert.Empty(await lab.QuestionsAsync());
    }

    [Fact]
    public async Task Propose_IsForWriters_AndWithinTheirBudget()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();

        Assert.Equal(403, (await Assert.ThrowsAsync<LibraryException>(() => lab.ProposeAsync(WikiLibrary.Reader))).Status);
        await lab.SpendAsync(5, AiFeatures.Ask);
        Assert.Equal(402, (await Assert.ThrowsAsync<LibraryException>(() => lab.ProposeAsync())).Status);
        Assert.Empty(lab.Chat.Proposals);
    }

    [Fact]
    public async Task FirstBuild_ProposesQuestionsThenMeasuresThem()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(built: false);

        Assert.True(await lab.BuildAsync());
        var detail = await lab.RunQueuedAsync();

        Assert.Equal((WikiRunStatus.Completed, 4, 4), (detail.Run.Status, detail.Run.Completed, detail.Run.Total));
        Assert.Equal(4, detail.Questions.Count);
        // Four questions at $0.022, and $0.001 to write them.
        Assert.Equal(0.089m, detail.Run.CostUsd);
        Assert.Equal(4, (await lab.QuestionsAsync()).Count);
    }

    [Fact]
    public async Task FirstBuild_AsksTheQuestionsAlreadyWritten()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2, built: false);

        await lab.BuildAsync();
        var detail = await lab.RunQueuedAsync();

        Assert.Equal(["Question 1?", "Question 2?"], detail.Questions.Select(q => q.Text));
        Assert.Empty(lab.Chat.Proposals);
    }

    [Fact]
    public async Task Refresh_IsMeasuredOnlyWhenAsked_AndWhenItChangedSomething()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 4);

        Assert.False(await lab.BuildAsync(WikiRunModes.Full));
        await lab.UseAsync((WikiBenchmarkService s) => s.ChangeSettingsAsync(WikiLibrary.Writer, lab.Library.WikiId, new(true), default));
        Assert.False(await lab.BuildAsync());
        Assert.False(await lab.BuildAsync(WikiRunModes.Lint));
        await lab.Library.ReplaceRepositoryFileAsync(WikiLibrary.InvoicePath, WikiLibrary.InvoiceCode + "\n// changed", "sha-new");
        lab.Library.Model.Modules["src/Billing"] = new SourceExtraction("Billing module", "Issues numbered invoices.", null, null, null);
        Assert.True(await lab.BuildAsync());
    }

    [Fact]
    public async Task Build_IsNotMeasured_WhenEveryQuestionIsOff()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1, built: false);
        var question = (await lab.QuestionsAsync())[0];
        await lab.UseAsync((WikiBenchmarkQuestions q) => q.UpdateAsync(WikiLibrary.Owner, lab.Library.WikiId, question.Id, null, null, null, false, default));

        Assert.False(await lab.BuildAsync());
    }

    [Theory]
    [InlineData(4.00, AiFeatures.Ask, true)]
    [InlineData(4.01, AiFeatures.Ask, false)]
    [InlineData(0.97, AiFeatures.Benchmark, false)]
    public async Task Build_IsNotMeasured_WhenTooLittleBudgetIsLeft(double spent, string feature, bool queued)
    {
        using var lab = await WikiBenchmarkLab.StartAsync(built: false);
        await lab.SpendAsync((decimal)spent, feature);

        Assert.Equal(queued, await lab.BuildAsync());
    }

    [Fact]
    public async Task AutomaticBenchmark_WithoutAnyQuestionToAsk_FailsAndSaysWhy()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(built: false);
        lab.Chat.Proposal = """{"questions":[]}""";
        await lab.BuildAsync();

        var detail = await lab.RunQueuedAsync();

        Assert.Equal((WikiRunStatus.Failed, "No question could be written from these documents. Write your own."), (detail.Run.Status, detail.Run.Error));
        // One attempt is enough: the next build does not try again by itself.
        Assert.False(await lab.BuildAsync(WikiRunModes.Full));
    }

    [Fact]
    public async Task AutomaticBenchmark_InterruptedAfterItsQuestionsWereWritten_DoesNotWriteThemAgain()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(built: false);
        await lab.BuildAsync();
        var id = (await lab.Worker.NextAsync(default))!.Value;
        using var stopping = new CancellationTokenSource();
        lab.Chat.OnAsk = _ => { stopping.Cancel(); stopping.Token.ThrowIfCancellationRequested(); };
        await lab.Worker.RunAsync(id, stopping.Token);
        lab.Chat.OnAsk = null;

        await lab.Worker.RecoverAsync(default);
        var detail = await lab.RunQueuedAsync();

        Assert.Equal(4, detail.Questions.Count);
        Assert.Single(lab.Chat.Proposals);
    }
}
