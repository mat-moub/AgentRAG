using Microsoft.AspNetCore.Identity;
using Pgvector;

namespace AgentRag.Api.Data;

public class ApplicationUser : IdentityUser
{
    public string? DisplayName { get; set; }
    /// <summary>One of <see cref="AccountTypes"/>: test and admin accounts have no quota; admins also manage the others.</summary>
    public string AccountType { get; set; } = AccountTypes.Standard;
    /// <summary>Name of the plan in the Usage:Plans configuration that sets the account's limits.</summary>
    public string Plan { get; set; } = UsagePlans.Free;
    /// <summary>AI budget in US dollars over the rolling window, set by an admin in place of the plan's.</summary>
    public decimal? AiBudgetUsdOverride { get; set; }
}

public static class AccountTypes
{
    public const string Standard = "standard";
    /// <summary>Demonstration and QA accounts: no quota, their costs are still logged.</summary>
    public const string Test = "test";
    public const string Admin = "admin";
    public static readonly string[] All = [Standard, Test, Admin];
}

public static class UsagePlans
{
    public const string Free = "free";
}

/// <summary>One call to an AI model: who it was for, what it cost. Prompts and answers are never stored.</summary>
public class AiUsageEntry
{
    public long Id { get; set; }
    /// <summary>Null for work done for no one in particular.</summary>
    public string? UserId { get; set; }
    /// <summary>One of <see cref="AiFeatures"/>.</summary>
    public string Feature { get; set; } = default!;
    public string Model { get; set; } = default!;
    public long InputTokens { get; set; }
    /// <summary>Part of the input tokens read from the provider's prompt cache, billed at a lower price.</summary>
    public long CachedInputTokens { get; set; }
    public long OutputTokens { get; set; }
    public decimal CostUsd { get; set; }
    public int? WikiRunId { get; set; }
    public int? BenchmarkRunId { get; set; }
    public DateTime CreatedUtc { get; set; }
}

public static class AiFeatures
{
    /// <summary>Questions answered by the agent, on the web or through MCP ask_rag. Counts against the budget.</summary>
    public const string Ask = "ask";
    /// <summary>Wiki builds. Counts against the budget.</summary>
    public const string Wiki = "wiki";
    /// <summary>Embedding of documents and repository files. Logged, not budgeted.</summary>
    public const string Indexing = "indexing";
    /// <summary>Query embeddings of searches outside a question (Explore, wiki and MCP search). Logged, not budgeted.</summary>
    public const string Search = "search";
    /// <summary>Reading of scanned pages. Counts against the budget.</summary>
    public const string Ocr = "ocr";
    /// <summary>Questions of a wiki benchmark and the checks of their answers. Counts against the budget, and has limits of its own.</summary>
    public const string Benchmark = "benchmark";
    public static readonly string[] All = [Ask, Wiki, Ocr, Benchmark, Indexing, Search];
    public static readonly string[] Budgeted = [Ask, Wiki, Ocr, Benchmark];
}

public class KnowledgeDocument
{
    public int Id { get; set; }
    public string OwnerId { get; set; } = default!;
    public ApplicationUser? Owner { get; set; }
    public int? FolderId { get; set; }
    public KnowledgeFolder? Folder { get; set; }
    public string? AddedById { get; set; }
    public string Title { get; set; } = default!;
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
    /// <summary>False when the document's passages carry no embeddings: it can be read and grepped, not searched by similarity.</summary>
    public bool Indexed { get; set; } = true;
    /// <summary>
    /// Where the background embedding of an indexed document stands, one of <see cref="DocumentIndexing"/>: ready once every
    /// passage has its vector, pending while the worker embeds them, failed when it gave up.
    /// </summary>
    public string IndexingStatus { get; set; } = DocumentIndexing.Ready;
    /// <summary>Passages embedded so far, in passage order; the worker resumes from here after a restart.</summary>
    public int IndexedChunks { get; set; }
    /// <summary>Why indexing is waiting or failed, as an English message localized when returned.</summary>
    public string? IndexingError { get; set; }
    /// <summary>Scanned pages of the uploaded file, read by OCR; 0 for a document that needed none.</summary>
    public int OcrPages { get; set; }
    /// <summary>Scanned pages read so far; the OCR worker resumes from there.</summary>
    public int OcrPagesRead { get; set; }
    /// <summary>One-based scanned pages left out: blank or too poor to read.</summary>
    public int[]? UnreadablePages { get; set; }
    /// <summary>One-based scanned pages kept although OCR is unsure of their text.</summary>
    public int[]? DoubtfulPages { get; set; }
    /// <summary>When reading resumes, for a document that waits for the OCR service or for budget.</summary>
    public DateTime? OcrRetryUtc { get; set; }
    /// <summary>The uploaded file, kept only until its scanned pages are read.</summary>
    public DocumentScan? Scan { get; set; }
    /// <summary>Full extracted text; null for documents ingested before full text was stored.</summary>
    public DocumentText? Text { get; set; }
    public List<DocumentChunk> Chunks { get; set; } = [];
    /// <summary>Set when the document is a file synchronised from a connected repository.</summary>
    public int? RepositoryId { get; set; }
    public RepositoryConnection? Repository { get; set; }
    /// <summary>Path of the file inside its repository. The title holds the same path, shortened if needed.</summary>
    public string? SourcePath { get; set; }
    /// <summary>Git blob SHA of the synchronised content; an unchanged SHA means the file is not fetched again.</summary>
    public string? SourceSha { get; set; }
    /// <summary>Characters repeated between consecutive passages: 100 for prose, 0 for files split on line ends.</summary>
    public int PassageOverlap { get; set; } = 100;
}

/// <summary>A file whose scanned pages are still to be read. It is deleted once they are: only the text is kept.</summary>
public class DocumentScan
{
    public int DocumentId { get; set; }
    public KnowledgeDocument? Document { get; set; }
    public byte[] Content { get; set; } = [];
    public string MediaType { get; set; } = "";
    public List<DocumentScanPage> Pages { get; set; } = [];
}

/// <summary>One page of a <see cref="DocumentScan"/>.</summary>
public class DocumentScanPage
{
    public int DocumentId { get; set; }
    /// <summary>One-based page number.</summary>
    public int Number { get; set; }
    /// <summary>Null until the page is read; empty when no readable text was found.</summary>
    public string? Text { get; set; }
    /// <summary>OCR is unsure of this text.</summary>
    public bool Doubtful { get; set; }
}

/// <summary>Values of <see cref="KnowledgeDocument.IndexingStatus"/>.</summary>
public static class DocumentIndexing
{
    public const string Ready = "ready";
    /// <summary>Scanned pages are being read; the document has no passage yet.</summary>
    public const string Reading = "reading";
    public const string Pending = "pending";
    public const string Failed = "failed";
}

/// <summary>A repository on a Git host (GitHub, Azure DevOps) whose text files are mirrored as documents of one folder.</summary>
public class RepositoryConnection
{
    public int Id { get; set; }
    public int FolderId { get; set; }
    public KnowledgeFolder? Folder { get; set; }
    /// <summary>Git host, one of the <c>RepositoryAddress</c> provider names.</summary>
    public string Provider { get; set; } = "github";
    /// <summary>GitHub owner, or Azure DevOps organization.</summary>
    public string RepositoryOwner { get; set; } = default!;
    /// <summary>Azure DevOps project; null on GitHub.</summary>
    public string? Project { get; set; }
    public string RepositoryName { get; set; } = default!;
    public string Branch { get; set; } = default!;
    /// <summary>Access token encrypted with Data Protection. Never returned by the API or MCP tools.</summary>
    public string ProtectedToken { get; set; } = default!;
    public string? LastSyncedCommit { get; set; }
    public DateTime? LastSyncedUtc { get; set; }
    public string? LastError { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>Full document text, kept in its own table so document listings never load it.</summary>
public class DocumentText
{
    public int DocumentId { get; set; }
    public KnowledgeDocument? Document { get; set; }
    public string Content { get; set; } = default!;
}

public class KnowledgeFolder
{
    public int Id { get; set; }
    public string Name { get; set; } = default!;
    public string OwnerId { get; set; } = default!;
    public ApplicationUser? Owner { get; set; }
    public int? ParentId { get; set; }
    public KnowledgeFolder? Parent { get; set; }
    public DateTime CreatedUtc { get; set; } = DateTime.UtcNow;
}

/// <summary>What a user may do in a folder. Owner comes from the folder itself; the others are granted by sharing.</summary>
public static class FolderRoles
{
    public const string Owner = "owner";
    public const string Read = "read";
    public const string Write = "write";
}

public class FolderMember
{
    public int FolderId { get; set; }
    public KnowledgeFolder Folder { get; set; } = default!;
    public string UserId { get; set; } = default!;
    public ApplicationUser User { get; set; } = default!;
    /// <summary><see cref="FolderRoles.Read"/> or <see cref="FolderRoles.Write"/>.</summary>
    public string Role { get; set; } = FolderRoles.Read;
}

public class DocumentChunk
{
    public int Id { get; set; }
    public int DocumentId { get; set; }
    public KnowledgeDocument? Document { get; set; }
    public int Index { get; set; }
    public string Content { get; set; } = default!;
    /// <summary>One-based line of the file where this passage starts; set for files split on line ends.</summary>
    public int? StartLine { get; set; }
    /// <summary>One-based page where this passage starts; set for documents read by OCR.</summary>
    public int? Page { get; set; }
    /// <summary>Holds text of a scanned page that OCR is unsure of.</summary>
    public bool Doubtful { get; set; }
    /// <summary>Embedding stored as a half-precision PostgreSQL vector; null for passages of documents that are not indexed.</summary>
    public HalfVector? Embedding { get; set; }
}

/// <summary>
/// A sign-in link sent by e-mail. Only the SHA-256 of its token is stored: a copy of the database cannot sign
/// anyone in. A link works once, until <see cref="ExpiresUtc"/>; used and expired rows are kept for a day so that
/// the number of links sent to an address can be capped.
/// </summary>
public class EmailSignInToken
{
    public int Id { get; set; }
    /// <summary>The address as typed, used for the account created by a first sign-in.</summary>
    public string Email { get; set; } = default!;
    public string NormalizedEmail { get; set; } = default!;
    public string TokenHash { get; set; } = default!;
    /// <summary>Where to go after signing in: the OAuth consent of an AI assistant, or null for the web app.</summary>
    public string? ReturnUrl { get; set; }
    public DateTime CreatedUtc { get; set; }
    public DateTime ExpiresUtc { get; set; }
    /// <summary>Set by the one sign-in the link allows; a concurrency token, so two clicks cannot both succeed.</summary>
    public DateTime? UsedUtc { get; set; }
}
