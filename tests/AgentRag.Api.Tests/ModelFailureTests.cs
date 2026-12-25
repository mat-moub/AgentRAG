using System.Net;
using System.Text;
using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.Extensions.AI;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;

/// <summary>Failures the provider reports inside a stream it had answered 200 to, read by the application's own client.</summary>
public class ModelFailureTests
{
    private const string Response = """
        "id":"resp_1","object":"response","created_at":1766600000,"model":"m","output":[],"parallel_tool_calls":true,"tool_choice":"auto","tools":[]
        """;
    private const string Text = """{"type":"response.output_text.delta","sequence_number":2,"item_id":"i","output_index":0,"content_index":0,"delta":"I will look"}""";

    [Theory]
    [InlineData("rate_limit_exceeded", "Rate limit reached. Please try again in 12.5s.", true, 12.5)]
    [InlineData("rate_limit_exceeded", "Please retry after 26 seconds.", true, 26.0)]
    [InlineData("server_error", "Something went wrong.", false, null)]
    public async Task FailedResponse_IsAnException_EvenAfterSomeText(string code, string message, bool rateLimited, double? wait)
    {
        var failed = $$$$"""{"type":"response.failed","sequence_number":3,"response":{ {{{{Response}}}},"status":"failed","error":{"code":"{{{{code}}}}","message":"{{{{message}}}}"}}}""";

        var failure = await Assert.ThrowsAsync<ModelResponseException>(() => ReadAsync(("response.output_text.delta", Text), ("response.failed", failed)));

        Assert.Equal((rateLimited, wait), (failure.RateLimited, failure.RetryAfter?.TotalSeconds));
        Assert.Equal(rateLimited, ModelFailures.IsRateLimit(failure));
    }

    [Fact]
    public async Task ErrorEvent_IsAnException()
    {
        var failure = await Assert.ThrowsAsync<ModelResponseException>(() =>
            ReadAsync(("error", """{"type":"error","sequence_number":1,"code":"too_many_requests","message":"Too Many Requests","param":null}""")));

        Assert.True(failure.RateLimited);
    }

    [Fact]
    public void SpentQuota_IsNotWorthWaitingFor() =>
        Assert.False(ModelFailures.IsRateLimit(ModelFailures.From("insufficient_quota", "Rate limit: you exceeded your current quota.")));

    [Fact]
    public async Task Benchmark_WaitsForASaturatedModel_WithoutCountingTheWait()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 2);
        var refusals = 0;
        lab.Chat.OnAsk = _ => { if (refusals++ is 1 or 2) throw ModelFailures.From("rate_limit_exceeded", "Try again in 30s."); };

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Completed, 2), (detail.Run.Status, detail.Questions.Count));
        Assert.Equal(6, refusals);
        // The two waits, of more than a minute together, are in neither answer.
        Assert.Equal((10_000, 4_000), (detail.Questions[0].WithoutGraph.DurationMs, detail.Questions[0].WithGraph.DurationMs));
    }

    [Fact]
    public async Task Benchmark_OfAModelThatStaysSaturated_StopsAndKeepsWhatItMeasured()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 4);
        var refused = new List<string>();
        lab.Chat.OnAsk = question =>
        {
            if (question == "Question 1?") return;
            refused.Add(question);
            throw ModelFailures.From("rate_limit_exceeded", null);
        };

        var detail = await lab.RunAsync();

        Assert.Equal((WikiRunStatus.Failed, "The AI service is rate-limited. Please wait a minute and try again."), (detail.Run.Status, detail.Run.Error));
        Assert.Equal("Question 1?", Assert.Single(detail.Questions).Text);
        // Later questions are not tried in vain.
        Assert.Equal(Enumerable.Repeat("Question 2?", PatientChatClient.MaxWaits + 1), refused);
    }

    [Fact]
    public async Task Benchmark_ShowsWhereItsQuestionHasGot()
    {
        using var lab = await WikiBenchmarkLab.StartAsync(questions: 1);
        var id = (await lab.QueueAsync()).Id;
        var seen = new List<WikiBenchmarkLiveDto>();
        WikiBenchmarkLiveDto Look(string user) =>
            lab.UseAsync((WikiBenchmarkService s) => s.GetAsync(user, lab.Library.WikiId, id, default)).GetAwaiter().GetResult().Live!;
        lab.Chat.OnAsk = _ => seen.Add(Look(seen.Count == 0 ? WikiLibrary.Reader : WikiLibrary.Owner));

        await lab.Worker.RunAsync(id, default);

        Assert.Equal([WikiBenchmarkStages.WithoutGraph, WikiBenchmarkStages.WithGraph, WikiBenchmarkStages.Checking], seen[0].Stages);
        Assert.Equal([0, 1], seen.Select(s => s.Current));
        // Only the user who asked for the benchmark reads the question.
        Assert.Equal([null, "Question 1?"], seen.Select(s => s.Question));
        Assert.Null((await lab.GetAsync(id)).Live);
    }

    [Fact]
    public void Live_CountsSearchesAndWaits_ForEachStage()
    {
        var clock = new Microsoft.Extensions.Time.Testing.FakeTimeProvider();
        var live = new WikiBenchmarkLive("Question?", graphFirst: true, clock);
        live.Searched();
        live.Wait(clock.GetUtcNow().AddSeconds(30));
        clock.Advance(TimeSpan.FromSeconds(10));

        var waiting = live.Read(withQuestion: true);
        live.Next();
        var next = live.Read(withQuestion: true);

        Assert.Equal((WikiBenchmarkStages.WithGraph, 1, 10, 20), (waiting.Stages[waiting.Current], waiting.Searches, waiting.ElapsedSeconds, waiting.WaitSeconds));
        Assert.Equal((WikiBenchmarkStages.WithoutGraph, 0, 0, null), (next.Stages[next.Current], next.Searches, next.ElapsedSeconds, next.WaitSeconds));
    }

    [Fact]
    public async Task PatientClient_TellsUntilWhenItWaits()
    {
        using var lab = await WikiBenchmarkLab.StartAsync();
        var refused = false;
        lab.Chat.OnAsk = _ =>
        {
            if (refused) return;
            refused = true;
            throw ModelFailures.From("rate_limit_exceeded", "Try again in 30s.");
        };
        var told = new List<DateTimeOffset?>();
        var start = lab.Clock.GetUtcNow();
        using var client = new PatientChatClient(lab.Chat, lab.Clock);
        using (AiUsageScope.Begin(new("user", AiFeatures.Benchmark, Waiting: told.Add)))
            await foreach (var _ in client.GetStreamingResponseAsync("Question")) { }

        Assert.Equal([start.AddSeconds(31), null], told);
    }

    private static async Task ReadAsync(params (string Type, string Data)[] events)
    {
        var body = string.Concat(events.Select(e => $"event: {e.Type}\ndata: {e.Data.ReplaceLineEndings("")}\n\n"));
        var services = new ServiceCollection().AddLogging().AddSingleton<AiUsageRecorder>();
        services.AddOptions<UsageOptions>();
        services.AddModelClients(new ConfigurationBuilder().Build());
        services.AddHttpClient("OpenAI").ConfigurePrimaryHttpMessageHandler(() => new StreamHandler(body));
        await using var provider = services.BuildServiceProvider();
        await foreach (var _ in provider.GetRequiredService<IChatClient>().GetStreamingResponseAsync("Question")) { }
    }

    private sealed class StreamHandler(string body) : HttpMessageHandler
    {
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(body, Encoding.UTF8, "text/event-stream") });
    }
}
