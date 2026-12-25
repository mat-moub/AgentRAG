using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;

public class WikiBenchmarkRunTests
{
    [Fact]
    public async Task Run_AsksEveryQuestionWithAndWithoutTheGraph_AlternatingWhichGoesFirst()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 4);

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Completed, (string?)null, 4, 4), (detail.Run.Status, detail.Run.StopReason, detail.Run.Completed, detail.Run.Total));
        Assert.Equal([("Question 1?", false), ("Question 1?", true), ("Question 2?", true), ("Question 2?", false)], lab.Chat.Asked.Take(4));
        Assert.Equal(8, lab.Chat.Asked.Count);
        Assert.Equal(4, detail.Questions.Count);
        Assert.All(detail.Questions, q => Assert.Equal((10_000, 4_000), (q.WithoutGraph.DurationMs, q.WithGraph.DurationMs)));
        Assert.Equal((WikiBenchmarkVerdict.Faster, 4, 0), (detail.Run.Summary!.Verdict, detail.Run.Summary.Faster, detail.Run.Summary.Slower));
    }

    [Fact]
    public async Task Run_TheSideWithoutTheGraph_HasNeitherItsToolsNorItsInstructions()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);

        await lab.RunAsync();

        Assert.DoesNotContain("wiki", lab.Chat.Instructions[0], StringComparison.OrdinalIgnoreCase);
        Assert.Contains("wiki_search", lab.Chat.Instructions[1]);
        // Everything else is the same.
        Assert.StartsWith(lab.Chat.Instructions[0], lab.Chat.Instructions[1]);
    }

    [Fact]
    public async Task Run_RecordsWhatEachAnswerCostAndFound()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        await lab.AddAsync("When is shipping free?", lab.Library.SpecId);

        var detail = await lab.RunAsync();

        var question = Assert.Single(detail.Questions);
        Assert.All([question.WithGraph, question.WithoutGraph], answer =>
        {
            Assert.Equal((1, 20_000L, 0.01m), (answer.ToolCalls, answer.OutputTokens, answer.CostUsd));
            Assert.Equal([0], answer.FoundFacts);
            Assert.True(answer.SourceCited);
            Assert.Equal(("read_passages", "done", "Order spec"), (answer.Steps[0].Step.Tool, answer.Steps[0].Step.Status, answer.Steps[0].Step.Document));
        });
        // The two answers, and their two checks at $0.001.
        Assert.Equal(0.022m, detail.Run.CostUsd);
        Assert.Equal((2, 1), (detail.Run.Summary!.ExpectedFacts, detail.Run.Summary.ExpectedSources));
        await using var db = lab.Library.Open();
        Assert.All(await db.AiUsage.ToListAsync(), entry =>
            Assert.Equal((WikiLibrary.Owner, AiFeatures.Benchmark, detail.Run.Id), (entry.UserId, entry.Feature, entry.BenchmarkRunId)));
    }

    [Fact]
    public async Task Run_AnAnswerWithoutTheSource_IsNotCounted()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        await lab.AddAsync("When is shipping free?", lab.Library.SpecId);
        lab.Chat.Answer = "Above 100 euros [Some other guide · passage 2].";

        var detail = await lab.RunAsync();

        Assert.False(Assert.Single(detail.Questions).WithGraph.SourceCited);
        Assert.Equal((0, 0), (detail.Run.Summary!.With.SourcesCited, detail.Run.Summary.Without.SourcesCited));
    }

    [Fact]
    public async Task Run_TheCheckIsNotToldWhichSideWroteTheAnswer()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);

        await lab.RunAsync();

        Assert.Equal(2, lab.Chat.Checks.Count);
        Assert.Equal(lab.Chat.Checks[0], lab.Chat.Checks[1]);
        Assert.DoesNotContain("wiki", lab.Chat.Checks[0], StringComparison.OrdinalIgnoreCase);
        Assert.DoesNotContain("graph", lab.Chat.Checks[0], StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public async Task Run_FactNumbersTheModelInvents_AreIgnored()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        lab.Chat.Verdict = """{"found":[2,2,0,9,-1]}""";

        var detail = await lab.RunAsync();

        Assert.Equal([1], detail.Questions[0].WithGraph.FoundFacts);
    }

    [Fact]
    public async Task Run_ReadsOnlyTheDocumentsTheWikiIsBuiltFrom()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        // The owner can read the Finance folder, but it has another audience and the wiki leaves it out.
        lab.Chat.Reads = [lab.Library.SecretId, lab.Library.SpecId];

        await lab.RunAsync();

        Assert.NotEmpty(lab.Chat.ToolResults);
        Assert.DoesNotContain(lab.Chat.ToolResults, r => r.Contains("Salaries"));
        Assert.Contains(lab.Chat.ToolResults, r => r.Contains("Customers place an order"));
    }

    [Fact]
    public async Task Run_AModelThatNeverStopsSearching_IsMadeToAnswer()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        lab.Chat.Endless = true;

        var detail = await lab.RunAsync();

        Assert.Equal(RagAgentFactory.BenchmarkToolRounds, detail.Questions[0].WithGraph.ToolCalls);
        Assert.Equal(2 * (RagAgentFactory.BenchmarkToolRounds + 1), lab.Chat.Rounds);
    }

    [Fact]
    public async Task Run_StopsBeforeItsOwnLimit_AndKeepsWhatItMeasured()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 5);
        lab.Usage.Benchmarks.MaxRunUsd = 0.05m;

        var detail = await lab.RunAsync();

        // $0.022 a question: a third one would end at $0.066.
        Assert.Equal((WikiRunStatus.Completed, WikiBenchmarkStops.RunLimit, 2, 5), (detail.Run.Status, detail.Run.StopReason, detail.Run.Completed, detail.Run.Total));
        Assert.Equal(2, detail.Questions.Count);
        Assert.Equal(0.044m, detail.Run.CostUsd);
    }

    [Fact]
    public async Task Run_StopsAtTheLimitOfAllBenchmarks()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 5);
        await lab.SpendAsync(0.97m, AiFeatures.Benchmark);

        var detail = await lab.RunAsync();

        Assert.Equal((WikiBenchmarkStops.WindowLimit, 1), (detail.Run.StopReason, detail.Run.Completed));
    }

    [Fact]
    public async Task Run_StopsAtTheAiBudget_WhateverSpentIt()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 5);
        await lab.SpendAsync(4.95m, AiFeatures.Ask);

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Completed, WikiBenchmarkStops.Budget, 2), (detail.Run.Status, detail.Run.StopReason, detail.Run.Completed));
    }

    [Fact]
    public async Task Run_BudgetSpentDuringAQuestion_StopsAndDropsItsHalfPair()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 3);
        lab.Chat.OnAsk = question =>
        {
            if (question == "Question 2?" && lab.Chat.Asked.Count == 2) lab.SpendAsync(5, AiFeatures.Ask).GetAwaiter().GetResult();
        };

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Completed, WikiBenchmarkStops.Budget, 1), (detail.Run.Status, detail.Run.StopReason, detail.Run.Completed));
        Assert.Equal("Question 1?", Assert.Single(detail.Questions).Text);
    }

    [Fact]
    public async Task Run_AQuestionThatFails_DoesNotLoseTheOthers()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 3);
        lab.Chat.OnAsk = question =>
        {
            if (question == "Question 2?") throw new InvalidOperationException("secret provider details");
        };

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Completed, 3), (detail.Run.Status, detail.Run.Completed));
        Assert.Equal([0, 2], detail.Questions.Select(q => q.Position));
    }

    [Fact]
    public async Task Run_NothingMeasured_FailsWithoutLeakingTheExceptionText()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2);
        lab.Chat.OnAsk = _ => throw new InvalidOperationException("secret provider details");

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Failed, "The benchmark failed. Try again later."), (detail.Run.Status, detail.Run.Error));
        Assert.Null(detail.Run.Summary);
        // A failed benchmark no longer blocks the next one.
        Assert.Equal(WikiRunStatus.Queued, (await lab.QueueAsync()).Status);
    }

    [Fact]
    public async Task Run_AccessLostMeanwhile_Fails()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 3);
        lab.Chat.OnAsk = _ =>
        {
            using var db = lab.Library.Open();
            db.FolderMembers.RemoveRange(db.FolderMembers.Where(m => m.UserId == WikiLibrary.Writer));
            db.SaveChanges();
        };

        var detail = await lab.RunAsync(WikiLibrary.Writer);

        Assert.Equal((WikiRunStatus.Failed, 1), (detail.Run.Status, detail.Run.Completed));
        Assert.Equal(2, lab.Chat.Asked.Count);
    }

    [Fact]
    public async Task Run_Cancelled_KeepsTheQuestionsMeasured()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 3);
        var id = (await lab.QueueAsync()).Id;
        lab.Chat.OnAsk = question =>
        {
            if (question == "Question 2?") lab.UseAsync((WikiBenchmarkService s) => s.CancelAsync(WikiLibrary.Owner, lab.Library.WikiId, id, default)).GetAwaiter().GetResult();
        };

        await lab.Worker.RunAsync(id, default);

        var detail = await lab.GetAsync(id);
        Assert.Equal((WikiRunStatus.Cancelled, 1), (detail.Run.Status, detail.Questions.Count));
        Assert.NotNull(detail.Run.FinishedUtc);
    }

    [Fact]
    public async Task Run_InterruptedByARestart_ResumesAtTheNextQuestion()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 3);
        var id = (await lab.QueueAsync()).Id;
        using var stopping = new CancellationTokenSource();
        lab.Chat.OnAsk = question =>
        {
            if (question == "Question 2?") stopping.Cancel();
        };
        await lab.Worker.RunAsync(id, stopping.Token);
        Assert.Equal(WikiRunStatus.Running, (await lab.GetAsync(id)).Run.Status);

        lab.Chat.OnAsk = null;
        lab.Chat.Asked.Clear();
        await lab.Worker.RecoverAsync(default);
        Assert.Equal(id, await lab.Worker.NextAsync(default));
        await lab.Worker.RunAsync(id, default);

        Assert.Equal((WikiRunStatus.Completed, 3), ((await lab.GetAsync(id)).Run.Status, (await lab.GetAsync(id)).Questions.Count));
        Assert.DoesNotContain(lab.Chat.Asked, a => a.Question == "Question 1?");
    }

    [Fact]
    public async Task Run_GivesWayToABuild_AndContinuesAfterIt()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2);
        var id = (await lab.QueueAsync()).Id;
        var build = 0;
        lab.Chat.OnAsk = _ =>
        {
            if (build != 0) return;
            using var db = lab.Library.Open();
            build = lab.Library.Services(db).Runs.StartAsync(WikiLibrary.Owner, lab.Library.WikiId, null, default).GetAwaiter().GetResult().Id;
        };

        await lab.Worker.RunAsync(id, default);

        Assert.Equal((WikiRunStatus.Queued, 1), ((await lab.GetAsync(id)).Run.Status, (await lab.GetAsync(id)).Run.Completed));
        Assert.Null(await lab.Worker.NextAsync(default));
        await lab.Library.Worker.RunAsync(build, default);
        Assert.Equal(id, await lab.Worker.NextAsync(default));
        await lab.Worker.RunAsync(id, default);
        Assert.Equal((WikiRunStatus.Completed, 2), ((await lab.GetAsync(id)).Run.Status, (await lab.GetAsync(id)).Questions.Count));
    }

    [Fact]
    public async Task Start_AsksOnlyTheActiveQuestions_AsTheyWereThen()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2);
        var aside = await lab.AddAsync("Not now?");
        await lab.UseAsync((WikiBenchmarkQuestions q) => q.UpdateAsync(WikiLibrary.Owner, lab.Library.WikiId, aside.Id, null, null, null, false, default));
        var run = await lab.QueueAsync();
        await lab.AddAsync("Too late?");

        await lab.Worker.RunAsync(run.Id, default);

        Assert.Equal(["Question 1?", "Question 2?"], (await lab.GetAsync(run.Id)).Questions.Select(q => q.Text));
    }

    [Fact]
    public async Task Start_IsRefusedWhileOneIsActive_WithoutQuestions_AndBeforeTheFirstBuild()
    {
        using var empty = await WikiBenchmarkLab.StartAsync();
        Assert.Equal(400, (await Assert.ThrowsAsync<LibraryException>(() => empty.QueueAsync())).Status);

        using var unbuilt = await WikiBenchmarkLab.StartAsync(questions: 1, built: false);
        Assert.Equal(409, (await Assert.ThrowsAsync<LibraryException>(() => unbuilt.QueueAsync())).Status);

        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        await lab.QueueAsync();
        Assert.Equal(409, (await Assert.ThrowsAsync<LibraryException>(() => lab.QueueAsync())).Status);
    }

    [Fact]
    public async Task Start_LimitOfAllBenchmarks_HoldsForTestAccountsToo_AndFreesUpWithTime()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        await using (var db = lab.Library.Open())
        {
            (await db.Users.SingleAsync(u => u.Id == WikiLibrary.Owner)).AccountType = AccountTypes.Test;
            await db.SaveChangesAsync();
        }
        await lab.SpendAsync(1, AiFeatures.Benchmark);

        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.QueueAsync());

        Assert.Equal((429, LibraryException.BenchmarkLimitReached), (error.Status, error.Code));
        lab.Clock.Advance(TimeSpan.FromDays(31));
        Assert.Equal(WikiRunStatus.Queued, (await lab.QueueAsync()).Status);
    }

    [Fact]
    public async Task Start_BudgetSpent_IsRefused_ButNotForTestAccounts()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        await lab.SpendAsync(5, AiFeatures.Ask);

        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.QueueAsync());
        Assert.Equal((402, LibraryException.AiBudgetExhausted), (error.Status, error.Code));

        await using var db = lab.Library.Open();
        (await db.Users.SingleAsync(u => u.Id == WikiLibrary.Owner)).AccountType = AccountTypes.Test;
        await db.SaveChangesAsync();
        Assert.Equal(WikiRunStatus.Completed, (await lab.RunAsync()).Run.Status);
    }

    [Fact]
    public async Task Estimate_UsesTheConfiguredGuess_ThenWhatTheLastBenchmarkCost()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2);
        Task<WikiBenchmarkEstimateDto> EstimateAsync() =>
            lab.UseAsync((WikiBenchmarkService s) => s.EstimateAsync(WikiLibrary.Owner, lab.Library.WikiId, default));

        Assert.Equal(new(2, 0.022m, 0.25m, WikiBenchmarkStops.RunLimit), await EstimateAsync());

        await lab.RunAsync();
        await lab.AddAsync("One more?");
        Assert.Equal(new(3, 0.066m, 0.25m, WikiBenchmarkStops.RunLimit), await EstimateAsync());

        await lab.SpendAsync(0.9m, AiFeatures.Benchmark);
        Assert.Equal(new(3, 0.066m, 0.056m, WikiBenchmarkStops.WindowLimit), await EstimateAsync());
    }

    [Fact]
    public async Task Get_HidesAnswersThatRestOnDocumentsTheReaderCannotRead()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        var run = (await lab.RunAsync()).Run;
        Assert.Single((await lab.GetAsync(run.Id, WikiLibrary.Reader)).Questions);

        // The document moves to a folder the reader has no access to.
        await using (var db = lab.Library.Open())
        {
            (await db.Documents.SingleAsync(d => d.Id == lab.Library.SpecId)).FolderId = lab.Library.HiddenFolderId;
            await db.SaveChangesAsync();
        }

        var hidden = await lab.GetAsync(run.Id, WikiLibrary.Reader);
        Assert.Empty(hidden.Questions);
        Assert.Equal((1, null), (hidden.Run.HiddenQuestions, hidden.Run.Summary));
        var listed = await lab.UseAsync((WikiBenchmarkService s) => s.ListAsync(WikiLibrary.Reader, lab.Library.WikiId, default));
        Assert.Null(Assert.Single(listed).Summary);
        Assert.Single((await lab.GetAsync(run.Id)).Questions);
    }

    [Fact]
    public async Task Questions_AreHiddenWithTheirSource()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        var question = await lab.AddAsync("When is shipping free?", lab.Library.SpecId);
        await using (var db = lab.Library.Open())
        {
            (await db.Documents.SingleAsync(d => d.Id == lab.Library.SpecId)).FolderId = lab.Library.HiddenFolderId;
            await db.SaveChangesAsync();
        }

        Assert.Empty(await lab.UseAsync((WikiBenchmarkQuestions q) => q.ListAsync(WikiLibrary.Reader, lab.Library.WikiId, default)));
        Assert.Single(await lab.UseAsync((WikiBenchmarkQuestions q) => q.ListAsync(WikiLibrary.Owner, lab.Library.WikiId, default)));
        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.UseAsync((WikiBenchmarkQuestions q) =>
            q.UpdateAsync(WikiLibrary.Writer, lab.Library.WikiId, question.Id, "Changed?", null, null, null, default)));
        Assert.Equal(404, error.Status);
    }

    [Fact]
    public async Task Questions_SourceMustBelongToTheWiki()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();

        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.AddAsync("What do people earn?", lab.Library.SecretId));

        Assert.Equal(404, error.Status);
    }

    [Fact]
    public async Task Questions_PastTheActiveLimit_AreKeptAside()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: WikiBenchmarkQuestions.MaxEnabled);

        var extra = await lab.AddAsync("One too many?");

        Assert.False(extra.Enabled);
        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.UseAsync((WikiBenchmarkQuestions q) =>
            q.UpdateAsync(WikiLibrary.Owner, lab.Library.WikiId, extra.Id, null, null, null, true, default)));
        Assert.Equal(400, error.Status);
    }

    [Theory]
    [InlineData("", "fact")]
    [InlineData("Question?", " ")]
    public async Task Questions_NeedATextAndAFact(string text, string fact)
    {
        using var lab = await WikiBenchmarkLab.StartAsync();

        var error = await Assert.ThrowsAsync<LibraryException>(() => lab.UseAsync((WikiBenchmarkQuestions q) =>
            q.AddAsync(WikiLibrary.Owner, lab.Library.WikiId, text, [fact], null, default)));

        Assert.Equal(400, error.Status);
    }
}
