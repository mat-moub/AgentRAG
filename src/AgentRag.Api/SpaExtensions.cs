namespace AgentRag.Api;

public static class SpaExtensions
{
    private static readonly string[] ServerPaths = ["/api", "/mcp", "/account", "/connect", "/.well-known"];

    /// <summary>Serves the web app for every address it routes itself; an unknown server address stays a 404.</summary>
    public static void MapSpaFallback(this WebApplication app) => app.MapFallback(async context =>
    {
        var index = Path.Combine(app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"), "index.html");
        if (Array.Exists(ServerPaths, path => context.Request.Path.StartsWithSegments(path)) || !File.Exists(index))
        {
            context.Response.StatusCode = StatusCodes.Status404NotFound;
            return;
        }
        context.Response.ContentType = "text/html; charset=utf-8";
        await context.Response.SendFileAsync(index);
    });
}
