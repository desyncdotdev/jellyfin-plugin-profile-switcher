# Jellyfin Profile Switcher

A "Who's watching?" screen for Jellyfin. Every account that has signed in on a device can be chosen there without typing
the password again.

![Who's watching? with three profiles](docs/picker.png)

- **When it asks:** when Jellyfin opens on a TV, and again after 30 minutes away. Change both under Dashboard > Plugins >
  Profile Switcher.
- **Switching yourself:** use the button in the top bar on TVs, or **Switch profile** in the menu under your profile
  picture.
- **Add profile** opens the normal sign-in page. The other profiles stay signed in.
- **Remove a profile** signs that account out on this device. The normal **Sign out** does the same.

Accounts that sign in with "Remember me" turned off are not saved.

![Home screen on a TV with the switch button in the top bar](docs/home.png)

## Where it works

| App | Works |
| --- | --- |
| Web browsers | Yes |
| LG webOS app | Yes. The app loads the web client from your server, so the TV needs no changes |
| Apps with their own copy of the web client, such as Samsung Tizen builds | No |
| Native apps, such as Android TV, Roku and Swiftfin | No. They have their own user lists |

It needs Jellyfin 12.

## Install

1. In Jellyfin, open Dashboard > Plugins > Manage Repositories and add this address:

   ```
   https://github.com/desyncdotdev/jellyfin-plugin-profile-switcher/releases/latest/download/manifest.json
   ```

2. Install **Profile Switcher** from the plugin list.
3. Restart Jellyfin, then close and reopen the app on the TV.

If you copied the plugin into the plugins folder by hand, delete that copy first.

## Security

There is no PIN. Anyone who can use the device can choose any profile on it, including an administrator's. Do not save an
administrator account on a shared TV.

Each saved login is an access token in the browser storage of that device, the same place Jellyfin keeps the current
login. Passwords are not stored. Changing a password or removing the device under Dashboard > Devices ends the saved
login.

## How it works

The server plugin adds one script tag to the web client's index page while serving it. The files on disk stay untouched.

The script saves each login it sees. To switch, it reloads the page and puts the chosen login in place before the web
client starts, so nothing from the previous user stays on screen. The webOS app adds its TV integration to the page only
on the first load, so the script carries that across the reload.

`src/Web/client.js` must stay ES5, because older LG TVs run Chrome 38.

## Development

- `./build.sh` builds the plugin into `dist/`. It needs Docker.
- `./tests/run.sh` runs the browser tests against a temporary Jellyfin server. It needs Docker, Node and Chrome.
- `./package.sh` makes the zip and the `manifest.json` that Jellyfin installs from.

Commits follow [Conventional Commits](https://www.conventionalcommits.org). Merging the release pull request publishes a
new version.

## License

[GPL-3.0](LICENSE)
