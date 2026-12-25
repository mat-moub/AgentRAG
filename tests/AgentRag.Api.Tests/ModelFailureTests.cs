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

        var detail = await lab.RunThroughWaitsAsync();

        Assert.Equal((WikiRunStatus.Completed, 2), (detail.Run.Status, detail.Questions.Count));
        Assert.Equal(6, refusals);
        // An answer takes 10 seconds without the graph and 4 with it. The clock of the test runs meanwhile, but far less than the 67 seconds waited.
        Assert.InRange(detail.Questions[0].WithGraph.DurationMs, 4_000, 30_000);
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

        var detail = await lab.RunThroughWaitsAsync();

        Assert.Equal((WikiRunStatus.Failed, "The AI service is rate-limited. Please wait a minute and try again."), (detail.Run.Status, detail.Run.Error));
        Assert.Equal("Question 1?", Assert.Single(detail.Questions).Text);
        // Later questions are not tried in vain.
        Assert.Equal(Enumerable.Repeat("Question 2?", PatientChatClient.MaxWaits + 1), refused);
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
