using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddDocumentOcr : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "OcrPages",
                table: "Documents",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<int>(
                name: "OcrPagesRead",
                table: "Documents",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddColumn<DateTime>(
                name: "OcrRetryUtc",
                table: "Documents",
                type: "timestamp with time zone",
                nullable: true);

            migrationBuilder.AddColumn<int[]>(
                name: "UnreadablePages",
                table: "Documents",
                type: "integer[]",
                nullable: true);

            migrationBuilder.AddColumn<int>(
                name: "Page",
                table: "Chunks",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "DocumentScans",
                columns: table => new
                {
                    DocumentId = table.Column<int>(type: "integer", nullable: false),
                    Content = table.Column<byte[]>(type: "bytea", nullable: false),
                    MediaType = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DocumentScans", x => x.DocumentId);
                    table.ForeignKey(
                        name: "FK_DocumentScans_Documents_DocumentId",
                        column: x => x.DocumentId,
                        principalTable: "Documents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "DocumentScanPages",
                columns: table => new
                {
                    DocumentId = table.Column<int>(type: "integer", nullable: false),
                    Number = table.Column<int>(type: "integer", nullable: false),
                    Text = table.Column<string>(type: "text", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DocumentScanPages", x => new { x.DocumentId, x.Number });
                    table.ForeignKey(
                        name: "FK_DocumentScanPages_DocumentScans_DocumentId",
                        column: x => x.DocumentId,
                        principalTable: "DocumentScans",
                        principalColumn: "DocumentId",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Documents_OcrPending",
                table: "Documents",
                columns: new[] { "IndexingStatus", "OcrRetryUtc" },
                filter: "\"IndexingStatus\" = 'reading'");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DocumentScanPages");

            migrationBuilder.DropTable(
                name: "DocumentScans");

            migrationBuilder.DropIndex(
                name: "IX_Documents_OcrPending",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "OcrPages",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "OcrPagesRead",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "OcrRetryUtc",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "UnreadablePages",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "Page",
                table: "Chunks");
        }
    }
}
