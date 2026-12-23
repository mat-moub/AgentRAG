using AgentRag.Api.Data;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;

public class PassageSamplingTests
{
    [Fact]
    public void SelectAccessibleIds_ProducesABoundedQueryRankedPerDocument()
    {
        using var db = Postgres();

        var query = PassageSampling.SelectAccessibleIds(db, [11, 12]).ToQueryString();

        Assert.Contains("PARTITION BY c.\"DocumentId\"", query);
        Assert.Contains("ORDER BY c.\"Index\", c.\"Id\"", query);
        Assert.Contains("c.\"DocumentId\" = ANY(", query);
        Assert.Contains("LIMIT", query);
        Assert.Contains("500", query);
        Assert.DoesNotContain("Embedding", query);
    }

    [Fact]
    public void SelectAccessibleIds_ComposesWithTheChunkQuery()
    {
        using var db = Postgres();
        var ids = PassageSampling.SelectAccessibleIds(db, [11, 12]);

        var query = db.Chunks.Where(c => c.Document!.Indexed && ids.Contains(c.Id))
            .Select(c => new { c.Id, c.Embedding }).ToQueryString();

        Assert.Contains("IN (", query);
        Assert.Contains("ROW_NUMBER() OVER", query);
        Assert.Contains("\"Indexed\"", query);
    }

    private static AppDbContext Postgres() => new(new DbContextOptionsBuilder<AppDbContext>()
        .UseNpgsql("Host=localhost;Database=unused;Username=unused;Password=unused", postgres => postgres.UseVector()).Options);
}
