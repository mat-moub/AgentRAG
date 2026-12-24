using AgentRag.Api;
using AgentRag.Api.Auth;
using AgentRag.Api.Data;
using AgentRag.Api.Localization;
using AgentRag.Api.Mcp;
using AgentRag.Api.Services;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

var connectionString = builder.Configuration.GetConnectionString("DefaultConnection")
    ?? throw new InvalidOperationException("Connection string 'DefaultConnection' not found.");
builder.Services.AddDbContext<AppDbContext>(o =>
    o.UseNpgsql(connectionString, postgres => postgres.UseVector()));

builder.Services.AddAuthorization();
builder.Services.AddAgentRagLocalization();
// The Identity endpoints themselves (password register and login) are not mapped: people sign in with an e-mail
// link or Google. Their services still provide the cookie and the bearer scheme the MCP endpoint falls back to.
builder.Services.AddIdentityApiEndpoints<ApplicationUser>()
    .AddEntityFrameworkStores<AppDbContext>()
    .AddErrorDescriber<LocalizedIdentityErrorDescriber>();
builder.Services.AddAgentRagOAuth(builder.Configuration, builder.Environment);
builder.Services.AddAgentRagEmailSignIn(builder.Configuration);

builder.Services.AddUsageQuotas(builder.Configuration);
builder.Services.AddModelClients(builder.Configuration);
builder.Services.AddLibrary().AddRetrieval().AddDocuments(builder.Configuration);
builder.Services.AddPersistentDataProtection(builder.Configuration);
builder.Services.AddRepositories();
builder.Services.AddWiki(builder.Configuration);

builder.Services.AddControllersWithViews(options => options.Filters.Add<LibraryExceptionFilter>());
builder.Services.AddRagMcp();
builder.Services.AddOpenApi();
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.WithOrigins(builder.Configuration.GetSection("Cors:Origins").Get<string[]>() ?? ["http://localhost:5173"])
     .AllowAnyHeader().AllowAnyMethod().AllowCredentials()));

var app = builder.Build();
app.UseAgentRagForwardedHeaders();
app.UseMiddleware<RequestCancellationMiddleware>();
app.UseAgentRagLocalization();

if (app.Environment.IsDevelopment()) app.MapOpenApi();

// The schema follows the code in every environment, before any request or background worker reads it. A migration that
// fails stops the startup: running on the wrong schema would break later, halfway through someone's work. PostgreSQL
// rolls the failed migration back, and a lock taken by EF Core keeps two instances starting together from migrating twice.
using (var scope = app.Services.CreateScope())
{
    var database = scope.ServiceProvider.GetRequiredService<AppDbContext>().Database;
    // Building the vector and trigram indexes on an existing library takes longer than a normal command.
    database.SetCommandTimeout(TimeSpan.FromMinutes(30));
    await database.MigrateAsync();
}

app.UseCors();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAgentRagCookieProtection();
app.UseAuthentication();
app.UseAuthorization();
app.UseAiUsageScope();
app.MapControllers();
app.MapRagMcp();
app.MapSpaFallback();

app.Run();

public partial class Program;
