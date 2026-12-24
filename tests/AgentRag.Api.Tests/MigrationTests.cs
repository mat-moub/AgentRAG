using AgentRag.Api.Data;
using Microsoft.EntityFrameworkCore;

public class MigrationTests
{
    /// <summary>
    /// The API migrates its database when it starts, and EF Core refuses to when the model has changed without a migration.
    /// </summary>
    [Fact]
    public void Model_HasNoChangeWithoutMigration()
    {
        using var db = new AppDbContext(new DbContextOptionsBuilder<AppDbContext>()
            .UseNpgsql("Host=localhost;Database=unused", o => o.UseVector()).Options);

        Assert.False(db.Database.HasPendingModelChanges(), "Run: dotnet ef migrations add <Name> --project src/AgentRag.Api");
    }
}
