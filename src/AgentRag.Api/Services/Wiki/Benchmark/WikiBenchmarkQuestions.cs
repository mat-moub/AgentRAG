using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

public sealed record WikiBenchmarkQuestionDto(int Id, string Text, IReadOnlyList<string> ExpectedFacts, int? SourceDocumentId, bool Enabled)
{
    public static WikiBenchmarkQuestionDto From(WikiBenchmarkQuestion question) => new(question.Id, question.Text, question.ExpectedFacts, question.SourceDocumentId, question.Enabled);
}

/// <summary>The questions of a wiki's benchmark: whoever reads the wiki sees them, whoever writes to its folder changes them.</summary>
public sealed class WikiBenchmarkQuestions(AppDbContext db, WikiAccess wikiAccess)
{
    /// <summary>Questions asked in one benchmark: with <see cref="MaxQuestions"/>, bounds what one can cost.</summary>
    public const int MaxEnabled = 12;
    public const int MaxQuestions = 50;
    public const int MaxTextLength = 500;
    public const int MaxFacts = 8;
    public const int MaxFactLength = 300;
    internal const string TooMany = "A benchmark holds at most 50 questions. Delete one to add another.";

    /// <summary>A question tells what its source says: it is hidden from those who cannot read it.</summary>
    internal static IQueryable<WikiBenchmarkQuestion> Visible(AppDbContext db, LibrarySnapshot snapshot, int wikiId)
    {
        var readable = snapshot.Documents(db).Select(d => d.Id);
        return db.WikiBenchmarkQuestions.Where(q => q.WikiId == wikiId && (q.SourceDocumentId == null || readable.Contains(q.SourceDocumentId.Value)));
    }

    /// <summary>The questions a benchmark started now would ask.</summary>
    internal static Task<BenchmarkQuestion[]> ActiveAsync(AppDbContext db, LibrarySnapshot snapshot, int wikiId, CancellationToken ct) =>
        Visible(db, snapshot, wikiId).Where(q => q.Enabled).OrderBy(q => q.Id)
            .Select(q => new BenchmarkQuestion(q.Text, q.ExpectedFacts, q.SourceDocumentId)).ToArrayAsync(ct);

    public async Task<IReadOnlyList<WikiBenchmarkQuestionDto>> ListAsync(string userId, int wikiId, CancellationToken ct)
    {
        var (_, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct);
        return (await Visible(db, snapshot, wikiId).AsNoTracking().OrderBy(q => q.Id).ToListAsync(ct))
            .Select(WikiBenchmarkQuestionDto.From).ToList();
    }

    public async Task<WikiBenchmarkQuestionDto> AddAsync(string userId, int wikiId, string? text, IReadOnlyList<string>? facts,
        int? sourceDocumentId, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        var question = new WikiBenchmarkQuestion { WikiId = wikiId, Text = CleanText(text), ExpectedFacts = CleanFacts(facts) };
        question.SourceDocumentId = await SourceAsync(wiki, snapshot, sourceDocumentId, ct);
        if (await db.WikiBenchmarkQuestions.CountAsync(q => q.WikiId == wikiId, ct) >= MaxQuestions)
            throw new LibraryException(400, TooMany);
        // Past the limit of active questions, a new one is kept aside rather than refused.
        question.Enabled = await EnabledAsync(wikiId, ct) < MaxEnabled;
        db.WikiBenchmarkQuestions.Add(question);
        await db.SaveChangesAsync(ct);
        return WikiBenchmarkQuestionDto.From(question);
    }

    /// <summary>Changes what is given; null leaves a value as it is, and 0 removes the source document.</summary>
    public async Task<WikiBenchmarkQuestionDto> UpdateAsync(string userId, int wikiId, int questionId, string? text, IReadOnlyList<string>? facts,
        int? sourceDocumentId, bool? enabled, CancellationToken ct)
    {
        var (question, wiki, snapshot) = await RequireAsync(userId, wikiId, questionId, ct);
        if (text is not null) question.Text = CleanText(text);
        if (facts is not null) question.ExpectedFacts = CleanFacts(facts);
        if (sourceDocumentId is not null) question.SourceDocumentId = await SourceAsync(wiki, snapshot, sourceDocumentId, ct);
        if (enabled is { } wanted)
        {
            if (wanted && !question.Enabled && await EnabledAsync(wikiId, ct) >= MaxEnabled)
                throw new LibraryException(400, "At most 12 questions can be active. Turn one off first.");
            question.Enabled = wanted;
        }
        await db.SaveChangesAsync(ct);
        return WikiBenchmarkQuestionDto.From(question);
    }

    public async Task DeleteAsync(string userId, int wikiId, int questionId, CancellationToken ct)
    {
        db.WikiBenchmarkQuestions.Remove((await RequireAsync(userId, wikiId, questionId, ct)).Question);
        await db.SaveChangesAsync(ct);
    }

    private Task<int> EnabledAsync(int wikiId, CancellationToken ct) => db.WikiBenchmarkQuestions.CountAsync(q => q.WikiId == wikiId && q.Enabled, ct);

    private async Task<(WikiBenchmarkQuestion Question, Wiki Wiki, LibrarySnapshot Snapshot)> RequireAsync(string userId, int wikiId, int questionId, CancellationToken ct)
    {
        var (wiki, snapshot) = await wikiAccess.RequireAsync(userId, wikiId, ct, write: true);
        // The access check reads without tracking, which would lose the change: the question is loaded apart.
        if (!await Visible(db, snapshot, wikiId).AnyAsync(q => q.Id == questionId, ct)) throw new LibraryException(404, "This question is unavailable.");
        return (await db.WikiBenchmarkQuestions.SingleAsync(q => q.Id == questionId, ct), wiki, snapshot);
    }

    /// <summary>The source has to be a document of the wiki, or neither side of the benchmark could cite it.</summary>
    private async Task<int?> SourceAsync(Wiki wiki, LibrarySnapshot snapshot, int? documentId, CancellationToken ct)
    {
        if (documentId is null or 0) return null;
        return await WikiAccess.ScopeDocuments(db, snapshot, wiki.FolderId).AnyAsync(d => d.Id == documentId, ct)
            ? documentId
            : throw new LibraryException(404, "This item is unavailable or you no longer have access.");
    }

    /// <summary>The trimmed question; null when it breaks the rules.</summary>
    internal static string? Text(string? text) => text?.Trim() is { Length: > 0 and <= MaxTextLength } clean ? clean : null;

    /// <summary>The trimmed facts without repetition; null when they break the rules.</summary>
    internal static string[]? Facts(IReadOnlyList<string>? facts)
    {
        var clean = (facts ?? []).Where(f => !string.IsNullOrWhiteSpace(f)).Select(f => f.Trim()).Distinct(StringComparer.Ordinal).ToArray();
        return clean.Length is > 0 and <= MaxFacts && clean.All(f => f.Length <= MaxFactLength) ? clean : null;
    }

    private static string CleanText(string? text) => Text(text)
        ?? throw new LibraryException(400, "Enter a question of at most 500 characters.");

    private static string[] CleanFacts(IReadOnlyList<string>? facts) => Facts(facts)
        ?? throw new LibraryException(400, "Give 1 to 8 facts the answer must state, of at most 300 characters each.");
}
