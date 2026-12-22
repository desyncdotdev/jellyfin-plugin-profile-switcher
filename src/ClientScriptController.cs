using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.ProfileSwitcher;

/// <summary>Serves the client script. It holds no secrets and must load before anyone signs in.</summary>
[ApiController]
[AllowAnonymous]
[Route("ProfileSwitcher")]
public class ClientScriptController : ControllerBase
{
    [HttpGet("client.js")]
    [ResponseCache(Duration = 31536000)]
    public ActionResult GetClientScript()
        => File(
            typeof(Plugin).Assembly.GetManifestResourceStream("Jellyfin.Plugin.ProfileSwitcher.Web.client.js")!,
            "text/javascript; charset=utf-8");
}
