namespace AgentRag.Api.Services;

/// <summary>The rule for names of folders and titles of documents.</summary>
public static class LibraryName
{
    /// <summary>The trimmed name; refuses an empty or too long one.</summary>
    public static string Require(string? value)
    {
        var name = value?.Trim();
        if (string.IsNullOrEmpty(name) || name.Length > 256) throw new LibraryException(400, "Enter a name of 1 to 256 characters.");
        return name;
    }
}
