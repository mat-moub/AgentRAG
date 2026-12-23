using AgentRag.Api.Services;

public class BackgroundWorkQueueTests
{
    private readonly WikiRunQueue queue = new();

    [Fact]
    public async Task Wait_SignalledBefore_ReturnsAtOnce_AndSignalsDoNotAddUp()
    {
        queue.Signal();
        queue.Signal();

        await queue.WaitAsync(Timeout.InfiniteTimeSpan, default).WaitAsync(TimeSpan.FromSeconds(5));
        var second = queue.WaitAsync(Timeout.InfiniteTimeSpan, default);

        Assert.False(second.IsCompleted);
        queue.Signal();
        await second.WaitAsync(TimeSpan.FromSeconds(5));
    }

    [Fact]
    public async Task Wait_NoSignal_ReturnsAfterTheDelay()
    {
        await queue.WaitAsync(TimeSpan.FromMilliseconds(1), default).WaitAsync(TimeSpan.FromSeconds(5));
    }

    [Fact]
    public async Task Wait_ApplicationStopping_Throws()
    {
        using var stopping = new CancellationTokenSource();
        await stopping.CancelAsync();

        await Assert.ThrowsAnyAsync<OperationCanceledException>(() => queue.WaitAsync(Timeout.InfiniteTimeSpan, stopping.Token));
    }

    [Fact]
    public void Cancel_StopsOnlyTheItemInProgress()
    {
        using var first = queue.Begin(1, default);
        using var second = queue.Begin(2, default);

        Assert.True(queue.Cancel(1));
        Assert.False(queue.Cancel(3));

        Assert.True(first.IsCancellationRequested);
        Assert.False(second.IsCancellationRequested);
    }

    [Fact]
    public void Cancel_ItemEndedOrDisposed_ReturnsFalse()
    {
        using var ended = queue.Begin(1, default);
        queue.End(1);
        queue.Begin(2, default).Dispose();

        Assert.False(queue.Cancel(1));
        Assert.False(queue.Cancel(2));
        Assert.False(ended.IsCancellationRequested);
    }
}
