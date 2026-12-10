using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddUsageQuotas : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "CreatedById",
                table: "Wikis",
                type: "text",
                nullable: true);

            // Existing wikis count in the quota of the owner of their folder.
            migrationBuilder.Sql("""
                UPDATE "Wikis" AS w SET "CreatedById" = f."OwnerId"
                FROM "Folders" AS f WHERE f."Id" = w."FolderId" AND w."CreatedById" IS NULL;
                """);

            migrationBuilder.AddColumn<string>(
                name: "AccountType",
                table: "AspNetUsers",
                type: "character varying(20)",
                maxLength: 20,
                nullable: false,
                defaultValue: "standard");

            migrationBuilder.AddColumn<decimal>(
                name: "AiBudgetUsdOverride",
                table: "AspNetUsers",
                type: "numeric(12,2)",
                precision: 12,
                scale: 2,
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "Plan",
                table: "AspNetUsers",
                type: "character varying(50)",
                maxLength: 50,
                nullable: false,
                defaultValue: "free");

            migrationBuilder.CreateTable(
                name: "AiUsage",
                columns: table => new
                {
                    Id = table.Column<long>(type: "bigint", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    UserId = table.Column<string>(type: "text", nullable: true),
                    Feature = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    Model = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: false),
                    InputTokens = table.Column<long>(type: "bigint", nullable: false),
                    CachedInputTokens = table.Column<long>(type: "bigint", nullable: false),
                    OutputTokens = table.Column<long>(type: "bigint", nullable: false),
                    CostUsd = table.Column<decimal>(type: "numeric(12,6)", precision: 12, scale: 6, nullable: false),
                    WikiRunId = table.Column<int>(type: "integer", nullable: true),
                    CreatedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_AiUsage", x => x.Id);
                    table.ForeignKey(
                        name: "FK_AiUsage_AspNetUsers_UserId",
                        column: x => x.UserId,
                        principalTable: "AspNetUsers",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateIndex(
                name: "IX_Wikis_CreatedById",
                table: "Wikis",
                column: "CreatedById");

            migrationBuilder.AddCheckConstraint(
                name: "CK_AspNetUsers_AccountType",
                table: "AspNetUsers",
                sql: "\"AccountType\" IN ('standard', 'test', 'admin')");

            migrationBuilder.CreateIndex(
                name: "IX_AiUsage_CreatedUtc",
                table: "AiUsage",
                column: "CreatedUtc");

            migrationBuilder.CreateIndex(
                name: "IX_AiUsage_UserId_CreatedUtc",
                table: "AiUsage",
                columns: new[] { "UserId", "CreatedUtc" });

            migrationBuilder.CreateIndex(
                name: "IX_AiUsage_WikiRunId",
                table: "AiUsage",
                column: "WikiRunId");

            migrationBuilder.AddForeignKey(
                name: "FK_Wikis_AspNetUsers_CreatedById",
                table: "Wikis",
                column: "CreatedById",
                principalTable: "AspNetUsers",
                principalColumn: "Id",
                onDelete: ReferentialAction.SetNull);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_Wikis_AspNetUsers_CreatedById",
                table: "Wikis");

            migrationBuilder.DropTable(
                name: "AiUsage");

            migrationBuilder.DropIndex(
                name: "IX_Wikis_CreatedById",
                table: "Wikis");

            migrationBuilder.DropCheckConstraint(
                name: "CK_AspNetUsers_AccountType",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "CreatedById",
                table: "Wikis");

            migrationBuilder.DropColumn(
                name: "AccountType",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "AiBudgetUsdOverride",
                table: "AspNetUsers");

            migrationBuilder.DropColumn(
                name: "Plan",
                table: "AspNetUsers");
        }
    }
}
