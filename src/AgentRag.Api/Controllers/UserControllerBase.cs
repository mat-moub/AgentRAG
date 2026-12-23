using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;

namespace AgentRag.Api.Controllers;

/// <summary>Base of the API controllers that act for the signed-in user; they all require authorization.</summary>
public abstract class UserControllerBase : ControllerBase
{
    protected string UserId => User.FindFirstValue(ClaimTypes.NameIdentifier)!;
}
