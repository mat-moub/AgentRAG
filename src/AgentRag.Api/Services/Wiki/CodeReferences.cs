using System.Text.RegularExpressions;

namespace AgentRag.Api.Services;

/// <summary>A repository file, as code citations name it.</summary>
public readonly record struct CodeLocation(int RepositoryId, string Path);

/// <param name="Line">One-based line of the declaration.</param>
public sealed record CodeDeclaration(string Name, CodeLocation File, int Line);

/// <summary>One name used in a file, kept once per enclosing declaration.</summary>
/// <param name="Owner">The declaration the use is written in; null at the top of a file.</param>
/// <param name="Line">One-based line of the first use.</param>
public sealed record CodeUse(CodeDeclaration? Owner, CodeDeclaration Target, int Line);

/// <summary>
/// Finds which code uses which, without a model: declarations are read first, then every line that names one of them.
/// It reads names, not types, so it only keeps what a name settles: one declared in several files is left out, and so
/// is a use in another repository or language, and a member used in a file that never names its type: "users.UpdateAsync("
/// is not the UpdateAsync of another class. A missing link is preferred to a wrong one.
/// </summary>
public sealed partial class CodeReferences
{
    private const int MinNameLength = 3;

    /// <summary>Languages whose files can name each other's declarations. Data, markup and styles are not searched.</summary>
    private static readonly Dictionary<string, string> Languages = new(StringComparer.OrdinalIgnoreCase)
    {
        [".cs"] = "dotnet", [".csx"] = "dotnet", [".razor"] = "dotnet", [".cshtml"] = "dotnet", [".vb"] = "dotnet", [".fs"] = "dotnet",
        [".ts"] = "js", [".tsx"] = "js", [".js"] = "js", [".jsx"] = "js", [".mjs"] = "js", [".cjs"] = "js", [".vue"] = "js", [".svelte"] = "js", [".astro"] = "js",
        [".java"] = "jvm", [".kt"] = "jvm", [".kts"] = "jvm", [".scala"] = "jvm", [".groovy"] = "jvm",
        [".c"] = "c", [".h"] = "c", [".cc"] = "c", [".cpp"] = "c", [".cxx"] = "c", [".hpp"] = "c", [".m"] = "c", [".mm"] = "c",
        [".py"] = "python", [".rb"] = "ruby", [".go"] = "go", [".rs"] = "rust", [".php"] = "php", [".swift"] = "swift", [".dart"] = "dart",
        [".ex"] = "elixir", [".exs"] = "elixir", [".lua"] = "lua", [".hs"] = "haskell", [".clj"] = "clojure"
    };

    /// <summary>What a name means depends on its repository and language.</summary>
    private readonly record struct Symbol(int RepositoryId, string Language, string Name);

    /// <param name="Callable">A function or method, which may be called on something ("service.Total("); a type is named alone.</param>
    /// <param name="Container">Name of the declaration this one is a member of; null at the top of a file.</param>
    private sealed record Entry(CodeDeclaration Declaration, bool Callable, string? Container);

    /// <summary>
    /// Follows the indentation: a declaration holds the deeper lines after it, up to a line at its own level that closes it
    /// or declares something else.
    /// </summary>
    private sealed class Enclosing<T>
        where T : class
    {
        private readonly Stack<(int Indent, T? Value)> open = [];

        /// <summary>The innermost declaration with a value; null at the top of a file.</summary>
        public T? Innermost => open.FirstOrDefault(e => e.Value is not null).Value;

        /// <summary>Leaves the declarations this line is no longer part of.</summary>
        public void MoveTo(string line, bool declares)
        {
            var indent = Indent(line);
            // "}" ends a declaration; "}) {" ends the parameters of one.
            var closes = line[indent] == '}' && line.AsSpan(indent + 1).Trim(" ;,)").IsEmpty;
            while (open.TryPeek(out var top) && (indent < top.Indent || (indent == top.Indent && (closes || declares)))) open.Pop();
        }

        public void Enter(string line, T? value) => open.Push((Indent(line), value));

        private static int Indent(string line) => line.Length - line.AsSpan().TrimStart().Length;
    }

    /// <summary>Null for a name declared in several files, which says nothing about which one is used.</summary>
    private readonly Dictionary<Symbol, Entry?> entries = [];

    /// <summary>True for a file whose language is known.</summary>
    public static bool IsSearchable(string path) => LanguageOf(path) is not null;

    /// <summary>First pass, over every file: notes what the file declares.</summary>
    public void Declare(CodeLocation file, string text)
    {
        if (LanguageOf(file.Path) is not { } language) return;
        var enclosing = new Enclosing<string>();
        foreach (var (number, line) in CodeLines(text))
        {
            var declared = Declared(line);
            enclosing.MoveTo(line, declared is not null);
            if (declared is not var (name, callable)) continue;
            var container = enclosing.Innermost;
            enclosing.Enter(line, name);
            if (!IsDistinctive(name, container is not null)) continue;
            var symbol = new Symbol(file.RepositoryId, language, name);
            // Overloads in one file are one declaration, the first.
            if (!entries.TryGetValue(symbol, out var known)) entries[symbol] = new(new(name, file, number), callable, container);
            else if (known is not null && known.Declaration.File != file) entries[symbol] = null;
        }
    }

    /// <summary>The only declaration of a name in a repository; null when there is none, several, or one per language.</summary>
    public CodeDeclaration? Find(int repositoryId, string name)
    {
        var found = Languages.Values.Distinct().Where(l => entries.ContainsKey(new(repositoryId, l, name))).ToList();
        return found.Count == 1 ? entries[new(repositoryId, found[0], name)]?.Declaration : null;
    }

    /// <summary>Second pass, once every file was declared: the names of other declarations a file uses.</summary>
    public IReadOnlyList<CodeUse> Uses(CodeLocation file, string text)
    {
        if (LanguageOf(file.Path) is not { } language) return [];
        var lines = CodeLines(text).ToList();
        var named = lines.SelectMany(l => Identifiers().Matches(l.Line).Select(m => m.Value)).ToHashSet(StringComparer.Ordinal);
        var uses = new List<CodeUse>();
        var seen = new HashSet<(CodeDeclaration? Owner, CodeDeclaration Target)>();
        var enclosing = new Enclosing<CodeDeclaration>();
        foreach (var (number, line) in lines)
        {
            var declared = Declared(line);
            enclosing.MoveTo(line, declared is not null);
            if (declared is var (own, _))
            {
                var known = entries.GetValueOrDefault(new(file.RepositoryId, language, own))?.Declaration;
                enclosing.Enter(line, known?.File == file ? known : null);
            }
            var owner = enclosing.Innermost;
            foreach (var match in Identifiers().EnumerateMatches(line))
            {
                var name = line.Substring(match.Index, match.Length);
                if (!entries.TryGetValue(new(file.RepositoryId, language, name), out var entry) || entry is null) continue;
                var target = entry.Declaration;
                if (target == owner || (target.File == file && target.Line == number)) continue;
                if (entry.Container is { } container && !named.Contains(container)) continue;
                if (IsMember(line, match.Index, match.Length, entry.Callable)) continue;
                if (seen.Add((owner, target))) uses.Add(new(owner, target, number));
            }
        }
        return uses;
    }

    private static string? LanguageOf(string path) => Languages.GetValueOrDefault(Path.GetExtension(path));

    /// <summary>
    /// A name specific enough to be recognised by itself: with a capital or an underscore, so that "run" or "total" in
    /// a sentence or a variable is not taken for the function of that name. A member needs several words: every library
    /// has its "Split" and its "Count".
    /// </summary>
    private static bool IsDistinctive(string name, bool member) =>
        name.Length >= MinNameLength && (WikiText.IsCodeIdentifier(name) || (!member && name.Length > MinNameLength && char.IsUpper(name[0])));

    /// <summary>The name a line declares; null for a line that declares nothing.</summary>
    private static (string Name, bool Callable)? Declared(string line)
    {
        if (!CodeMap.IsDeclaration(line)) return null;
        if (TypedConstant().Match(line) is { Success: true } constant) return (constant.Groups[1].Value, false);
        if (TypeName().Match(line) is { Success: true } type) return (type.Groups[1].Value, Function().IsMatch(line));
        return MethodName().Match(line) is { Success: true } method ? (method.Groups[1].Value, true) : null;
    }

    /// <summary>
    /// "order.Total" is a property that happens to be named like a type; "orders.Total(" is a call when Total is a function.
    /// </summary>
    private static bool IsMember(string line, int index, int length, bool callable)
    {
        if (index == 0 || line[index - 1] != '.') return false;
        var spread = index >= 3 && line[index - 2] == '.' && line[index - 3] == '.';
        var called = index + length < line.Length && line[index + length] is '(' or '<';
        return !spread && !(callable && called);
    }

    /// <summary>
    /// The lines that hold code, with their one-based number. Comments are left out and strings emptied: the names in them
    /// are prose, or another program such as the sample of a test.
    /// </summary>
    private static IEnumerable<(int Number, string Line)> CodeLines(string text)
    {
        using var reader = new StringReader(text);
        string? block = null;
        for (var number = 1; reader.ReadLine() is { } raw; number++)
        {
            if (block is not null)
            {
                if (raw.Contains(block, StringComparison.Ordinal)) block = null;
                continue;
            }
            var code = raw.AsSpan().TrimStart();
            // A line this long is generated or minified.
            if (code.IsEmpty || raw.Length > 2000) continue;
            if (code.StartsWith("/*") || code.StartsWith("<!--"))
            {
                var end = code[0] == '/' ? "*/" : "-->";
                if (!code.Contains(end, StringComparison.Ordinal)) block = end;
                continue;
            }
            if (code.StartsWith("//") || code.StartsWith("*") || code.StartsWith("#") || code.StartsWith("--")) continue;
            // A raw string or a documentation string that goes on over the next lines.
            if (raw.AsSpan().Count(TripleQuote) % 2 == 1) block = TripleQuote;
            var line = Strings().Replace(raw, "\"\"");
            var comment = line.IndexOf("//", StringComparison.Ordinal);
            if (comment > 0) line = line[..comment];
            if (!string.IsNullOrWhiteSpace(line)) yield return (number, line);
        }
    }

    private const string TripleQuote = "\"\"\"";

    [GeneratedRegex(@"[A-Za-z_$][\w$]*")]
    private static partial Regex Identifiers();

    // Interpolated strings are emptied too: a name used only there is missed, which is better than prose taken for code.
    [GeneratedRegex(@"""(?:\\.|[^""\\])*""|'(?:\\.|[^'\\])*'")]
    private static partial Regex Strings();

    [GeneratedRegex(@"(?:^|\s)(?:record\s+(?:struct|class)|enum\s+class|class|interface|record|struct|enum|module|trait|type|func|function\*?|def|fn|object|const|let|var|val)\s+(?:\([^)]*\)\s*)?([A-Za-z_$][\w$]*)")]
    private static partial Regex TypeName();

    // C#: "const int MaxPages =", "static readonly TimeSpan Delay =".
    [GeneratedRegex(@"\b(?:const|readonly)\s+[\w<>\[\],.?]+\s+([A-Za-z_]\w*)\s*=")]
    private static partial Regex TypedConstant();

    [GeneratedRegex(@"(?:^|\s)(?:function\*?|def|fn|func)\s|(?:const|let|var|val)\s+[\w$]+\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\(|function|[\w$]+\s*=>)")]
    private static partial Regex Function();

    [GeneratedRegex(@"\s([A-Za-z_]\w*)\s*(?:<[^()]*>)?\s*\(")]
    private static partial Regex MethodName();
}
