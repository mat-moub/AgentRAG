using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace AgentRag.Api.Services;

/// <summary>
/// Reads the scanned pages of uploaded documents outside HTTP requests, then hands each document to
/// <see cref="DocumentIndexWorker"/>. Every call is saved, so a restart, a spent budget or a busy service never pays
/// twice for a page. The file is deleted with the last page: only the text is kept.
/// </summary>
public sealed class DocumentOcrWorker(IServiceScopeFactory scopes, DocumentOcrQueue queue, DocumentIndexQueue indexQueue, IOcrClient ocr,
    AiUsageRecorder usageRecorder, IOptions<OcrOptions> options, ILogger<DocumentOcrWorker> logger, TimeProvider? timeProvider = null) : BackgroundService
{
    internal const string BusyMessage = "The OCR service is busy. Reading will resume automatically in a few minutes.";
    internal const string BudgetMessage = "Your AI budget is used up. The pages already read are kept, and reading resumes automatically once budget frees up.";
    internal const string FailedMessage = "The scanned pages could not be read. Retry to continue from the pages already read.";
    internal const string EmptyMessage = "No readable text was found in this document. Delete it, then add a sharper scan.";

    /// <summary>Budget frees up slowly, so a paused document is not checked again at once.</summary>
    internal static readonly TimeSpan BudgetPause = TimeSpan.FromHours(1);

    private DateTime UtcNow => (timeProvider ?? TimeProvider.System).GetUtcNow().UtcDateTime;

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await Task.Yield();
        // Documents wait, untouched, while no OCR model is configured.
        if (!options.Value.Available) return;
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                if (await NextAsync(stoppingToken) is { } documentId) await ReadAsync(documentId, stoppingToken);
                else await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
            }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { }
            catch (Exception ex)
            {
                logger.LogError(ex, "The OCR worker could not read or update its queue");
                await queue.WaitAsync(TimeSpan.FromSeconds(30), stoppingToken);
            }
        }
    }

    /// <summary>The oldest document to read; one that waits for the service or for budget does not hold up the others.</summary>
    internal async Task<int?> NextAsync(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = UtcNow;
        return await db.Documents.Where(d => d.IndexingStatus == DocumentIndexing.Reading && (d.OcrRetryUtc == null || d.OcrRetryUtc <= now))
            .OrderBy(d => d.Id).Select(d => (int?)d.Id).FirstOrDefaultAsync(ct);
    }

    internal async Task ReadAsync(int documentId, CancellationToken stopping)
    {
        using var cancellation = queue.Begin(documentId, stopping);
        var ct = cancellation.Token;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var document = await db.Documents.SingleOrDefaultAsync(d => d.Id == documentId && d.IndexingStatus == DocumentIndexing.Reading, ct);
            if (document is null) return;
            using var usage = AiUsageScope.Begin(new(document.AddedById ?? document.OwnerId, AiFeatures.Ocr, Enforce: true));
            var file = await db.DocumentScans.AsNoTracking().SingleAsync(s => s.DocumentId == documentId, ct);
            var pages = await db.DocumentScanPages.Where(p => p.DocumentId == documentId).OrderBy(p => p.Number).ToListAsync(ct);
            foreach (var batch in pages.Where(p => p.Text is null).Chunk(options.Value.PagesPerRequest))
            {
                await usageRecorder.EnsureBudgetAsync(ct);
                var read = await ocr.ReadAsync(file.Content, file.MediaType, [.. batch.Select(p => p.Number)], ct);
                await usageRecorder.RecordPagesAsync(options.Value.Model, batch.Length);
                for (var i = 0; i < batch.Length; i++)
                {
                    var quality = ScanQuality.Judge(read[i], options.Value);
                    // An invented text would be searched and cited as if it were in the document.
                    batch[i].Text = quality == PageQuality.Unreadable ? "" : read[i].Text;
                    batch[i].Doubtful = quality == PageQuality.Doubtful;
                }
                document.UnreadablePages = [.. document.UnreadablePages ?? [], .. batch.Where(p => p.Text!.Length == 0).Select(p => p.Number)];
                document.DoubtfulPages = [.. document.DoubtfulPages ?? [], .. batch.Where(p => p.Doubtful).Select(p => p.Number)];
                document.OcrPagesRead += batch.Length;
                (document.OcrRetryUtc, document.IndexingError) = (null, null);
                await db.SaveChangesAsync(ct);
            }
            var (text, passages) = ScannedDocuments.Assemble(pages.Select(p => (p.Number, p.Text ?? "", p.Doubtful)));
            foreach (var passage in passages) passage.DocumentId = documentId;
            db.Chunks.AddRange(passages);
            if (text.Length > 0) db.DocumentTexts.Add(new DocumentText { DocumentId = documentId, Content = text });
            db.DocumentScanPages.RemoveRange(pages);
            db.DocumentScans.Remove(new DocumentScan { DocumentId = documentId });
            if (text.Length == 0) (document.IndexingStatus, document.IndexingError) = (DocumentIndexing.Failed, EmptyMessage);
            else document.IndexingStatus = document.Indexed ? DocumentIndexing.Pending : DocumentIndexing.Ready;
            await db.SaveChangesAsync(ct);
            logger.LogInformation("Document {DocumentId} read by OCR: {Pages} pages, {Passages} passages", documentId, document.OcrPages, passages.Count);
            indexQueue.Signal();
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            // The application is stopping, and reading resumes at the next start; or the document was deleted.
        }
        catch (DbUpdateConcurrencyException)
        {
            // The document was deleted between two calls.
        }
        catch (OcrBusyException ex)
        {
            logger.LogWarning("OCR of document {DocumentId} paused: the service is busy", documentId);
            await RecordAsync(documentId, DocumentIndexing.Reading, BusyMessage, UtcNow + ex.RetryAfter);
        }
        catch (LibraryException ex) when (LibraryException.IsAiBudgetExhausted(ex))
        {
            await RecordAsync(documentId, DocumentIndexing.Reading, BudgetMessage, UtcNow + BudgetPause);
        }
        catch (Exception ex)
        {
            logger.LogError(ex, "OCR of document {DocumentId} failed", documentId);
            await RecordAsync(documentId, DocumentIndexing.Failed, FailedMessage, null);
        }
        finally { queue.End(documentId); }
    }

    private async Task RecordAsync(int documentId, string status, string error, DateTime? retryUtc)
    {
        // A fresh context: the reading one may hold the changes that failed to save.
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        if (await db.Documents.SingleOrDefaultAsync(d => d.Id == documentId, CancellationToken.None) is not { } document) return;
        (document.IndexingStatus, document.IndexingError, document.OcrRetryUtc) = (status, error, retryUtc);
        await db.SaveChangesAsync(CancellationToken.None);
    }
}
