using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class DocumentBackgroundIndexing : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "IndexedChunks",
                table: "Documents",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<string>(
                name: "IndexingError",
                table: "Documents",
                type: "character varying(500)",
                maxLength: 500,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "IndexingStatus",
                table: "Documents",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "ready");

            migrationBuilder.CreateIndex(
                name: "IX_Documents_IndexingPending",
                table: "Documents",
                column: "IndexingStatus",
                filter: "\"IndexingStatus\" = 'pending'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_Documents_IndexingPending",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "IndexedChunks",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "IndexingError",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "IndexingStatus",
                table: "Documents");
        }
    }
}
