using System;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql.EntityFrameworkCore.PostgreSQL.Metadata;

#nullable disable

namespace AgentRag.Api.Data.Migrations
{
    /// <inheritdoc />
    public partial class AddWikiBenchmarks : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<int>(
                name: "BenchmarkRunId",
                table: "AiUsage",
                type: "integer",
                nullable: true);

            migrationBuilder.CreateTable(
                name: "WikiBenchmarkQuestions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    WikiId = table.Column<int>(type: "integer", nullable: false),
                    Text = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: false),
                    ExpectedFacts = table.Column<string[]>(type: "text[]", nullable: false),
                    SourceDocumentId = table.Column<int>(type: "integer", nullable: true),
                    Enabled = table.Column<bool>(type: "boolean", nullable: false),
                    CreatedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WikiBenchmarkQuestions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WikiBenchmarkQuestions_Documents_SourceDocumentId",
                        column: x => x.SourceDocumentId,
                        principalTable: "Documents",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_WikiBenchmarkQuestions_Wikis_WikiId",
                        column: x => x.WikiId,
                        principalTable: "Wikis",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WikiBenchmarkRuns",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    WikiId = table.Column<int>(type: "integer", nullable: false),
                    Status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                    StopReason = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: true),
                    Questions = table.Column<string>(type: "jsonb", nullable: false),
                    Completed = table.Column<int>(type: "integer", nullable: false),
                    Total = table.Column<int>(type: "integer", nullable: false),
                    CostUsd = table.Column<decimal>(type: "numeric(12,6)", precision: 12, scale: 6, nullable: false),
                    RequestedById = table.Column<string>(type: "text", nullable: false),
                    CreatedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                    StartedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    FinishedUtc = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                    Error = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WikiBenchmarkRuns", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WikiBenchmarkRuns_Wikis_WikiId",
                        column: x => x.WikiId,
                        principalTable: "Wikis",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "WikiBenchmarkResults",
                columns: table => new
                {
                    Id = table.Column<int>(type: "integer", nullable: false)
                        .Annotation("Npgsql:ValueGenerationStrategy", NpgsqlValueGenerationStrategy.IdentityByDefaultColumn),
                    RunId = table.Column<int>(type: "integer", nullable: false),
                    Position = table.Column<int>(type: "integer", nullable: false),
                    WithGraph = table.Column<bool>(type: "boolean", nullable: false),
                    DurationMs = table.Column<int>(type: "integer", nullable: false),
                    ToolCalls = table.Column<int>(type: "integer", nullable: false),
                    InputTokens = table.Column<long>(type: "bigint", nullable: false),
                    OutputTokens = table.Column<long>(type: "bigint", nullable: false),
                    CostUsd = table.Column<decimal>(type: "numeric(12,6)", precision: 12, scale: 6, nullable: false),
                    FoundFacts = table.Column<int[]>(type: "integer[]", nullable: false),
                    SourceCited = table.Column<bool>(type: "boolean", nullable: true),
                    Answer = table.Column<string>(type: "text", nullable: false),
                    Steps = table.Column<string>(type: "jsonb", nullable: false),
                    DocumentIds = table.Column<int[]>(type: "integer[]", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_WikiBenchmarkResults", x => x.Id);
                    table.ForeignKey(
                        name: "FK_WikiBenchmarkResults_WikiBenchmarkRuns_RunId",
                        column: x => x.RunId,
                        principalTable: "WikiBenchmarkRuns",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_AiUsage_BenchmarkRunId",
                table: "AiUsage",
                column: "BenchmarkRunId");

            migrationBuilder.CreateIndex(
                name: "IX_WikiBenchmarkQuestions_SourceDocumentId",
                table: "WikiBenchmarkQuestions",
                column: "SourceDocumentId");

            migrationBuilder.CreateIndex(
                name: "IX_WikiBenchmarkQuestions_WikiId",
                table: "WikiBenchmarkQuestions",
                column: "WikiId");

            migrationBuilder.CreateIndex(
                name: "IX_WikiBenchmarkResults_RunId_Position_WithGraph",
                table: "WikiBenchmarkResults",
                columns: new[] { "RunId", "Position", "WithGraph" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_WikiBenchmarkRuns_Active",
                table: "WikiBenchmarkRuns",
                column: "WikiId",
                unique: true,
                filter: "\"Status\" IN ('queued', 'running')");

            migrationBuilder.CreateIndex(
                name: "IX_WikiBenchmarkRuns_WikiId_Id",
                table: "WikiBenchmarkRuns",
                columns: new[] { "WikiId", "Id" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "WikiBenchmarkQuestions");

            migrationBuilder.DropTable(
                name: "WikiBenchmarkResults");

            migrationBuilder.DropTable(
                name: "WikiBenchmarkRuns");

            migrationBuilder.DropIndex(
                name: "IX_AiUsage_BenchmarkRunId",
                table: "AiUsage");

            migrationBuilder.DropColumn(
                name: "BenchmarkRunId",
                table: "AiUsage");
        }
    }
}
