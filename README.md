# Jellyfin Profile Switcher

A "Who's watching?" screen for Jellyfin. Every account that has signed in on a device can be chosen there without typing
the password again.

- **When it asks:** when Jellyfin opens on a TV, and again after 30 minutes away. Change both under Dashboard > Plugins >
  Profile Switcher.
- **Switching yourself:** use the button in the top bar on TVs, or **Switch profile** in the menu under your profile
  picture.
- **Add profile** opens the normal sign-in page. The other profiles stay signed in.
- **Remove a profile** signs that account out on this device. The normal **Sign out** does the same.

Accounts that sign in with "Remember me" turned off are not saved.

## Where it works

| App | Works |
| --- | --- |
| Web browsers | Yes |
| LG webOS app | Yes. The app loads the web client from your server, so the TV needs no changes |
| Apps with their own copy of the web client, such as Samsung Tizen builds | No |
| Native apps, such as Android TV, Roku and Swiftfin | No. They have their own user lists |

It needs Jellyfin 12.

## Security

There is no PIN. Anyone who can use the device can choose any profile on it, including an administrator's. Do not save an
administrator account on a shared TV.

Each saved login is an access token in the browser storage of that device, the same place Jellyfin keeps the current
login. Passwords are not stored. Changing a password or removing the device under Dashboard > Devices ends the saved
login.

## Install

1. Run `./build.sh`. It needs Docker.
2. Copy `dist/Jellyfin.Plugin.ProfileSwitcher.dll` to `plugins/ProfileSwitcher/` in the Jellyfin data folder. With the
   official Docker image, that is `/config/plugins/ProfileSwitcher/`.
3. Restart Jellyfin, then close and reopen the app on the TV.

## How it works

The server plugin adds one script tag to the web client's index page while serving it. The files on disk stay untouched.

The script saves each login it sees. To switch, it reloads the page and puts the chosen login in place before the web
client starts, so nothing from the previous user stays on screen. The webOS app adds its TV integration to the page only
on the first load, so the script carries that across the reload.

`src/Web/client.js` must stay ES5, because older LG TVs run Chrome 38.

## Test

`tests/e2e.mjs` drives Chrome with `playwright-core`. It expects a Jellyfin server at `JELLYFIN_URL` with the plugin and
the users Alex (`alexpw`) and Robin (`robinpw`). Run `node e2e.mjs desktop`, or `node e2e.mjs webos` with
`WEBOS_FRONTEND` set to the `frontend` folder of a [jellyfin-webos](https://github.com/jellyfin/jellyfin-webos) checkout.
