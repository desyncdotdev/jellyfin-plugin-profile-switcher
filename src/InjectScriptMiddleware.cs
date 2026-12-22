using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using Jellyfin.Plugin.ProfileSwitcher.Configuration;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Microsoft.Net.Http.Headers;

namespace Jellyfin.Plugin.ProfileSwitcher;

/// <summary>Adds the client script to the web client's index page while it is served. Files on disk stay untouched.</summary>
public partial class InjectScriptMiddleware(RequestDelegate next, ILogger<InjectScriptMiddleware> logger)
{
    private static readonly string _version = typeof(Plugin).Assembly.ManifestModule.ModuleVersionId.ToString("N");

    public async Task InvokeAsync(HttpContext context)
    {
        if (!HttpMethods.IsGet(context.Request.Method) || !IsIndexPage(context.Request.Path))
        {
            await next(context).ConfigureAwait(false);
            return;
        }

        // Ask for the complete, uncompressed page so that it can be edited.
        var requestHeaders = context.Request.Headers;
        requestHeaders.Remove(HeaderNames.AcceptEncoding);
        requestHeaders.Remove(HeaderNames.IfNoneMatch);
        requestHeaders.Remove(HeaderNames.IfModifiedSince);
        requestHeaders.Remove(HeaderNames.Range);

        var originalBody = context.Response.Body;
        using var buffer = new MemoryStream();
        context.Response.Body = buffer;
        try
        {
            await next(context).ConfigureAwait(false);
        }
        finally
        {
            context.Response.Body = originalBody;
        }

        var content = buffer.ToArray();
        if (context.Response.StatusCode == StatusCodes.Status200OK
            && context.Response.ContentType?.StartsWith("text/html", StringComparison.OrdinalIgnoreCase) == true)
        {
            var html = Encoding.UTF8.GetString(content);
            var head = HeadTag().Match(html);
            if (head.Success)
            {
                content = Encoding.UTF8.GetBytes(html.Insert(head.Index + head.Length, ScriptTag()));

                // These describe the file on disk, not the edited page.
                context.Response.Headers.Remove(HeaderNames.ETag);
                context.Response.Headers.Remove(HeaderNames.LastModified);
                context.Response.ContentLength = content.Length;
            }
            else
            {
                logger.LogWarning("The web client's index page has no <head>, so the profile switcher was not added");
            }
        }

        if (content.Length > 0)
        {
            await originalBody.WriteAsync(content, context.RequestAborted).ConfigureAwait(false);
        }
    }

    private static bool IsIndexPage(PathString path)
        => path.Value is { } value
            && (value.EndsWith("/web/", StringComparison.OrdinalIgnoreCase)
                || value.EndsWith("/web/index.html", StringComparison.OrdinalIgnoreCase));

    private static string ScriptTag()
    {
        var config = Plugin.Instance?.Configuration ?? new PluginConfiguration();
        var buttons = string.Join(' ', new[]
        {
            config.ShowInTopBarOnTv ? "tv-bar" : null,
            config.ShowInTopBar ? "bar" : null,
            config.ShowInUserMenu ? "menu" : null
        }.Where(name => name is not null));
        return string.Create(
            CultureInfo.InvariantCulture,
            $"<script src=\"../ProfileSwitcher/client.js?v={_version}\" data-ask=\"{config.AskOnStart}\" data-ask-again=\"{Math.Max(0, config.AskAgainMinutes)}\" data-buttons=\"{buttons}\"></script>");
    }

    [GeneratedRegex("<head(\\s[^>]*)?>", RegexOptions.IgnoreCase)]
    private static partial Regex HeadTag();
}
