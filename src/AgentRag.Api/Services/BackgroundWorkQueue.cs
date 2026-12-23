using System.Collections.Concurrent;
using System.Threading.Channels;

namespace AgentRag.Api.Services;

/// <summary>
/// Wakes a background worker when an item is waiting, and lets a request stop the item in progress. The database table
/// is the queue: this only avoids waiting for the next look at it, and assumes a single API instance.
/// </summary>
public abstract class BackgroundWorkQueue
{
    private readonly Channel<bool> wake = Channel.CreateBounded<bool>(new BoundedChannelOptions(1) { FullMode = BoundedChannelFullMode.DropWrite });
    private readonly ConcurrentDictionary<int, CancellationTokenSource> running = new();

    public void Signal() => wake.Writer.TryWrite(true);

    /// <summary>Returns when an item was queued, or after the delay.</summary>
    public async Task WaitAsync(TimeSpan delay, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(delay);
        try { await wake.Reader.ReadAsync(timeout.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested) { }
    }

    /// <summary>Marks an item as in progress; its work runs with the returned source, which the caller disposes.</summary>
    public CancellationTokenSource Begin(int id, CancellationToken stopping)
    {
        var source = CancellationTokenSource.CreateLinkedTokenSource(stopping);
        running[id] = source;
        return source;
    }

    public void End(int id) => running.TryRemove(id, out _);

    /// <summary>Stops an item in progress. False when it is not running.</summary>
    public bool Cancel(int id)
    {
        if (!running.TryGetValue(id, out var source)) return false;
        try { source.Cancel(); }
        catch (ObjectDisposedException) { return false; }
        return true;
    }
}
