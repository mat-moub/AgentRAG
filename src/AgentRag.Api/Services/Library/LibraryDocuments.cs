using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using Microsoft.EntityFrameworkCore;

namespace AgentRag.Api.Services;

/// <param name="IndexingStatus">reading while OCR reads scanned pages, ready, pending while passages are being embedded in the background, or failed.</param>
/// <param name="IndexedChunks">Passages that already have a vector and are found by semantic search.</param>
/// <param name="IndexingError">Why indexing is waiting or failed, in the user's language.</param>
/// <param name="OcrPages">Scanned pages of the file, 0 when it needed no OCR.</param>
/// <param name="UnreadablePages">One-based scanned pages left out: blank or too poor to read.</param>
/// <param name="DoubtfulPages">One-based scanned pages kept although OCR is unsure of their text.</param>
public record DocumentDto(int Id, string Title, DateTime CreatedUtc, int Chunks, int? FolderId = null,
    bool CanWrite = true, string? AddedBy = null, bool Indexed = true,
    string IndexingStatus = DocumentIndexing.Ready, int IndexedChunks = 0, string? IndexingError = null,
    int OcrPages = 0, int OcrPagesRead = 0, IReadOnlyList<int>? UnreadablePages = null, IReadOnlyList<int>? DoubtfulPages = null)
{
    public static DocumentDto From(KnowledgeDocument document, int chunks, bool canWrite, string? addedBy = null) =>
        new(document.Id, document.Title, document.CreatedUtc, chunks, document.FolderId, canWrite, addedBy, document.Indexed,
            document.IndexingStatus,
            // Documents indexed before background indexing, and repository files, keep 0 here although they are complete.
            document.IndexingStatus == DocumentIndexing.Ready ? (document.Indexed ? chunks : 0) : Math.Min(document.IndexedChunks, chunks),
            document.IndexingError is { } error ? ServerMessages.Localize(error) : null,
            document.OcrPages, document.OcrPagesRead, document.UnreadablePages, document.DoubtfulPages);
}

/// <summary>The documents of the library and the changes made to them once they are added.</summary>
public sealed class LibraryDocuments(AppDbContext db, LibraryAccess access, DocumentIndexQueue indexQueue, DocumentOcrQueue ocrQueue)
{
    /// <summary>Documents the user can read, newest first.</summary>
    public async Task<IReadOnlyList<DocumentDto>> ListAsync(string userId, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        var rows = await snapshot.Documents(db).OrderByDescending(d => d.CreatedUtc)
            .Select(d => new { Document = d, Chunks = d.Chunks.Count }).ToListAsync(ct);
        return rows.Select(d => DocumentDto.From(d.Document, d.Chunks, snapshot.CanWriteDocument(d.Document))).ToList();
    }

    public async Task RenameAsync(string userId, int id, string? newTitle, CancellationToken ct)
    {
        var title = LibraryName.Require(newTitle);
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var doc = await RequireAsync(snapshot, id, "Read access does not allow editing documents.", ct);
        db.Attach(doc);
        doc.Title = title;
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <param name="folderId">New folder; null moves the document to the root of the library.</param>
    /// <param name="confirmed">True when the user accepted that other people will see, or stop seeing, the document.</param>
    public async Task MoveAsync(string userId, int id, int? folderId, bool confirmed, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var doc = await RequireAsync(snapshot, id, "Read access does not allow moving documents.", ct);
        snapshot.RequireMove(doc.OwnerId, folderId);
        var from = doc.FolderId is { } source ? snapshot.ShareRoot(source) : null;
        var to = folderId is { } destination ? snapshot.ShareRoot(destination) : null;
        snapshot.RequirePerimeterChange(doc.OwnerId, from, to, confirmed);
        db.Attach(doc);
        doc.FolderId = folderId;
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
    }

    /// <summary>Deletes a document and stops its reading or indexing; returns false when the user cannot see it.</summary>
    public async Task<bool> DeleteAsync(string userId, int id, CancellationToken ct)
    {
        await using var mutation = await access.BeginMutationAsync(ct);
        var snapshot = await access.LoadAsync(userId, ct);
        var doc = await snapshot.Documents(db).SingleOrDefaultAsync(d => d.Id == id, ct);
        if (doc is null) return false;
        if (!snapshot.CanWriteDocument(doc)) throw new LibraryException(403, "Read access does not allow deleting documents.");
        indexQueue.Cancel(id);
        ocrQueue.Cancel(id);
        db.Documents.Remove(doc);
        await db.SaveChangesAsync(ct);
        await mutation.CommitAsync(ct);
        return true;
    }

    /// <summary>Queues again a document whose reading or indexing failed; it resumes from the pages read or the passages embedded.</summary>
    public async Task<DocumentDto> RetryIndexingAsync(string userId, int id, CancellationToken ct)
    {
        var snapshot = await access.LoadAsync(userId, ct);
        var doc = await RequireAsync(snapshot, id, "Read access does not allow editing documents.", ct);
        if (doc.IndexingStatus != DocumentIndexing.Failed) throw new LibraryException(409, "This document is not waiting for a new indexing attempt.");
        db.Attach(doc);
        var reading = await db.DocumentScans.AnyAsync(s => s.DocumentId == id, ct);
        var passages = await db.Chunks.CountAsync(c => c.DocumentId == id, ct);
        if (!reading && passages == 0) throw new LibraryException(409, DocumentOcrWorker.EmptyMessage);
        (doc.IndexingStatus, doc.IndexingError, doc.OcrRetryUtc) = (reading ? DocumentIndexing.Reading : DocumentIndexing.Pending, null, null);
        await db.SaveChangesAsync(ct);
        if (reading) ocrQueue.Signal();
        else indexQueue.Signal();
        return DocumentDto.From(doc, passages, true);
    }

    /// <param name="refusal">Why a reader may not make this change.</param>
    private async Task<KnowledgeDocument> RequireAsync(LibrarySnapshot snapshot, int id, string refusal, CancellationToken ct)
    {
        var doc = await snapshot.Documents(db).SingleOrDefaultAsync(d => d.Id == id, ct)
            ?? throw new LibraryException(404, "This document is unavailable.");
        return snapshot.CanWriteDocument(doc) ? doc : throw new LibraryException(403, refusal);
    }
}
