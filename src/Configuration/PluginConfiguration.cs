using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.ProfileSwitcher.Configuration;

/// <summary>Which devices show the picker without being asked.</summary>
public enum AskMode
{
    Tv,
    All,
    Off
}

public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>Gets or sets which devices show the picker when Jellyfin opens.</summary>
    public AskMode AskOnStart { get; set; } = AskMode.Tv;

    /// <summary>Gets or sets after how many minutes in the background the picker shows again. 0 turns this off.</summary>
    public int AskAgainMinutes { get; set; } = 30;
}
