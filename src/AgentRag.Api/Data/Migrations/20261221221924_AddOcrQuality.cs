using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddOcrQuality : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "Doubtful",
                table: "DocumentScanPages",
                type: "boolean",
                nullable: false,
                defaultValue: false);

            migrationBuilder.AddColumn<int[]>(
                name: "DoubtfulPages",
                table: "Documents",
                type: "integer[]",
                nullable: true);

            migrationBuilder.AddColumn<bool>(
                name: "Doubtful",
                table: "Chunks",
                type: "boolean",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "Doubtful",
                table: "DocumentScanPages");

            migrationBuilder.DropColumn(
                name: "DoubtfulPages",
                table: "Documents");

            migrationBuilder.DropColumn(
                name: "Doubtful",
                table: "Chunks");
        }
    }
}
