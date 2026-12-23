using System.Globalization;
using AgentRag.Api.Data;

namespace AgentRag.Api.Services;

/// <summary>The run in progress, shared by the stages of <see cref="WikiBuilder"/>.</summary>
internal sealed record WikiBuild(WikiRun Row, Wiki Wiki, WikiRunStats Stats);

/// <summary>What the wiki is built from: the documents its folder holds, and their code grouped into modules.</summary>
/// <param name="Modules">Code modules by the key of their manifest row.</param>
/// <param name="Repositories">Display name of each repository of the scope.</param>
internal sealed record WikiScope(Dictionary<int, ScopeDocument> Documents, Dictionary<string, CodeModule> Modules, Dictionary<int, string> Repositories)
{
    /// <summary>Repository of a module, read from its key.</summary>
    public static int RepositoryOf(string moduleKey) =>
        moduleKey.Split(':', 3) is [_, var repository, _] && int.TryParse(repository, CultureInfo.InvariantCulture, out var id) ? id : 0;

    public string RepositoryName(int repositoryId) => Repositories.GetValueOrDefault(repositoryId, "repository");
}

/// <summary>Stages of a run, in order. The web app shows them by these names.</summary>
internal static class WikiStages
{
    public const string Queued = "queued";
    public const string Listing = "listing";
    public const string Extracting = "extracting";
    public const string Resolving = "resolving";
    public const string Writing = "writing";
    public const string Linking = "linking";
    public const string Indexing = "indexing";
    public const string Completed = "completed";
}
