namespace AgentRag.Api.Services;

/// <summary>Gives memory back to the system once a background worker has nothing left to do.</summary>
internal static class IdleMemory
{
    /// <summary>
    /// Indexing a document or building a wiki allocates far more than the application keeps. The garbage collector has no
    /// reason to return that memory while the application is idle, and the hosting plan counts it against its limit for
    /// hours. This is the case the aggressive mode is made for; do not call it while work is in progress.
    /// </summary>
    public static void Release() => GC.Collect(GC.MaxGeneration, GCCollectionMode.Aggressive, blocking: true, compacting: true);
}
