using System.Security.Claims;
using AgentRag.Api.Controllers;
using AgentRag.Api.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

/// <summary>Requests refused before the map is computed; the sample itself is raw SQL, see <see cref="PassageSamplingTests"/>.</summary>
public class ExploreControllerTests
{
    [Fact]
    public async Task Explore_QueryTooLong_IsRefused()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        var result = await Controller(db, WikiLibrary.Reader).Explore(new(new string('a', 2001), null), default);

        Assert.IsType<BadRequestObjectResult>(result);
    }

    [Fact]
    public async Task Explore_DocumentTheUserCannotRead_IsNotFound()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        var error = await Assert.ThrowsAsync<LibraryException>(() => Controller(db, WikiLibrary.Reader).Explore(new(null, library.SecretId), default));

        Assert.Equal(404, error.Status);
    }

    [Fact]
    public async Task Explore_DocumentOutsideTheChosenFolder_IsNotFound()
    {
        using var library = new WikiLibrary();
        await using var db = library.Open();

        var error = await Assert.ThrowsAsync<LibraryException>(() =>
            Controller(db, WikiLibrary.Owner).Explore(new(null, library.SpecId, library.HiddenFolderId), default));

        Assert.Equal(404, error.Status);
    }

    private static ExploreController Controller(WikiTestDb db, string user) => new(db, TestServices.Access(db), null!)
    {
        ControllerContext = new ControllerContext
        {
            HttpContext = new DefaultHttpContext { User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, user)], "test")) }
        }
    };
}
