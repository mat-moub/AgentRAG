using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <summary>
    /// Links say where they come from and what shows them. Extractions made before relations had a kind are forgotten, so the
    /// next refresh of each wiki, incremental or full, reads every source again; until then its pages stay readable and are
    /// marked stale.
    /// </summary>
    public partial class TurnWikisIntoGraphs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "Evidence",
                table: "WikiLinks",
                type: "text",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Origin",
                table: "WikiLinks",
                type: "character varying(10)",
                maxLength: 10,
                nullable: false,
                defaultValue: "model");

            migrationBuilder.Sql("""UPDATE "WikiSources" SET "Extraction" = NULL WHERE "Extraction" IS NOT NULL;""");
            migrationBuilder.Sql("""UPDATE "WikiPages" SET "Stale" = TRUE WHERE NOT "Stale";""");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Evidence",
                table: "WikiLinks");

            migrationBuilder.DropColumn(
                name: "Origin",
                table: "WikiLinks");
        }
    }
}
