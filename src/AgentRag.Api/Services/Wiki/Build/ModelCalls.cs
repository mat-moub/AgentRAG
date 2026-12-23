using System.Runtime.CompilerServices;

namespace AgentRag.Api.Services;

/// <summary>How the stages call the model: a failed call costs one source or page, not the run.</summary>
internal static class ModelCalls
{
    /// <summary>False for a cancelled run and a spent budget, which stop the run instead of failing one item after the other.</summary>
    public static bool CanContinue(Exception ex) => ex is not OperationCanceledException && !LibraryException.IsAiBudgetExhausted(ex);

    /// <summary>
    /// Calls the model for every item at once and returns the outcomes as they come, so progress moves with each item and
    /// not once per batch. The result is null when the call failed.
    /// </summary>
    public static async IAsyncEnumerable<(TItem Item, TResult? Result, Exception? Error)> InParallelAsync<TItem, TResult>(
        IEnumerable<TItem> items, Func<TItem, Task<TResult>> call, [EnumeratorCancellation] CancellationToken ct)
        where TResult : class
    {
        var calls = items.Select(TryAsync).ToList();
        await foreach (var finished in Task.WhenEach(calls).WithCancellation(ct)) yield return await finished;

        async Task<(TItem Item, TResult? Result, Exception? Error)> TryAsync(TItem item)
        {
            try { return (item, await call(item), null); }
            catch (Exception ex) when (CanContinue(ex)) { return (item, null, ex); }
        }
    }
}
