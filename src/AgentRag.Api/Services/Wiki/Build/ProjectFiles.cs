namespace AgentRag.Api.Services;

/// <summary>Picks the repository files that say how a project is built and worked on: its guides, then its build manifests.</summary>
internal static class ProjectFiles
{
    public const int MaxFiles = 12;
    /// <summary>Directories a file may be under: "src/Api/Api.csproj" is two deep. Deeper ones describe a part, not the project.</summary>
    private const int MaxDepth = 2;

    private static readonly string[] Guides = ["AGENTS.md", "CLAUDE.md", "README.md", "CONTRIBUTING.md", "ARCHITECTURE.md", "README"];

    private static readonly HashSet<string> Manifests = new(StringComparer.OrdinalIgnoreCase)
    {
        "package.json", "pyproject.toml", "requirements.txt", "go.mod", "Cargo.toml", "pom.xml", "build.gradle", "build.gradle.kts", "composer.json",
        "Gemfile", "Makefile", "Dockerfile", "docker-compose.yml", "docker-compose.yaml", "compose.yaml", "pubspec.yaml", "Directory.Build.props"
    };

    private static readonly HashSet<string> ManifestExtensions = new(StringComparer.OrdinalIgnoreCase) { ".sln", ".slnx", ".csproj", ".fsproj", ".vbproj" };

    /// <summary>Guides first, those of the root before those of a subdirectory.</summary>
    public static IReadOnlyList<ScopeDocument> Choose(IEnumerable<ScopeDocument> documents) =>
        documents.Where(d => d is { RepositoryId: not null, SourcePath: not null })
            .Select(d => (Document: d, Guide: GuideRank(d.SourcePath!), Depth: d.SourcePath!.Count(c => c == '/')))
            .Where(d => d.Depth <= MaxDepth && (d.Guide >= 0 || IsManifest(d.Document.SourcePath!)))
            .OrderBy(d => d.Guide < 0).ThenBy(d => d.Depth).ThenBy(d => d.Guide).ThenBy(d => d.Document.SourcePath, StringComparer.Ordinal).ThenBy(d => d.Document.Id)
            .Take(MaxFiles).Select(d => d.Document).ToList();

    /// <summary>A guide is read further than a manifest, whose first lines name the stack.</summary>
    public static int MaxCharacters(ScopeDocument file) => GuideRank(file.SourcePath!) >= 0 ? 12_000 : 3_000;

    private static int GuideRank(string path) => Array.FindIndex(Guides, g => g.Equals(Path.GetFileName(path), StringComparison.OrdinalIgnoreCase));

    private static bool IsManifest(string path) => Manifests.Contains(Path.GetFileName(path)) || ManifestExtensions.Contains(Path.GetExtension(path));
}
