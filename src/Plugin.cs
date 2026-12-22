using Jellyfin.Plugin.ProfileSwitcher.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.ProfileSwitcher;

public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static Plugin? Instance { get; private set; }

    public override string Name => "Profile Switcher";

    public override string Description => "A \"Who's watching?\" screen for every account signed in on a device.";

    public override Guid Id => Guid.Parse("6f0c1b0e-6a0d-4b57-9d0e-2f6f3f0a9c41");

    public IEnumerable<PluginPageInfo> GetPages() =>
    [
        new PluginPageInfo
        {
            Name = Name,
            DisplayName = Name,
            EnableInMainMenu = true,
            MenuIcon = "switch_account",
            EmbeddedResourcePath = "Jellyfin.Plugin.ProfileSwitcher.Configuration.config.html"
        }
    ];
}
