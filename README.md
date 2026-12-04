<p align="center"><img src="web/logo.png" width="120" alt=""></p>
<h1 align="center">Rook</h1>
<p align="center"><b>1 for all.</b> Your Steam and Epic games in one good-looking place. Free and open source, for Windows.</p>

<p align="center">
  <a href="https://github.com/14ktray/rook/releases/latest"><b>Download for Windows</b></a>
</p>

<img src="docs/screenshots/library.jpg" width="100%" alt="Rook's library showing game covers in a grid">

<table>
<tr><td width="50%" valign="top"><img src="docs/screenshots/wallpaper.jpg" width="100%" alt="Wallpaper page with a red sports car and matching red controls"><br><b>Wallpapers that theme the app</b></td><td width="50%" valign="top"><img src="docs/screenshots/collections.jpg" width="100%" alt="Wallpaper collections and gallery"><br><b>Collections</b></td></tr>
<tr><td width="50%" valign="top"><img src="docs/screenshots/store.jpg" width="100%" alt="Store page with a featured game"><br><b>Store pages and deals</b></td><td width="50%" valign="top"><img src="docs/screenshots/discord.jpg" width="100%" alt="Editor for what your Discord profile shows"><br><b>Your Discord activity</b></td></tr>
<tr><td width="50%" valign="top"><img src="docs/screenshots/consoles.jpg" width="100%" alt="PlayStation 5 best sellers"><br><b>Console best sellers</b></td><td width="50%" valign="top"><img src="docs/screenshots/apps.jpg" width="100%" alt="Creative apps list"><br><b>Apps from their official sites</b></td></tr>
</table>

<sub>Screenshots use sample games. Game art and logos belong to their owners.</sub>

## What it does

- **One library** for your Steam and Epic games, plus any game you add yourself
- **Store pages, deals and free games** from the official stores, and an idea of whether your PC can run a game
- **Discord status** editor
- **Wallpapers** with collections, rotation and colours that follow your wallpaper
- **Desktop setups** that match icons to your wallpaper
- **Your own picture and name**, and the option to open with Windows
- **Seasonal themes**, including Santa

Games still start through their own launchers, so Steam and Epic need to be installed for their games. Rook never downloads games itself.

## Install

1. Download **RookSetup.exe** from the [latest release](https://github.com/14ktray/rook/releases/latest).
2. Open it and press **Install**. There's no admin prompt, because it installs for your Windows account only.
3. If Windows says **"Windows protected your PC"**, that's because the installer isn't code-signed yet. Check the file first (below), then choose **More info**, then **Run anyway**.
4. Press **Open Rook**. Your Steam and Epic games are found for you.

**Check the file:** run this where you downloaded it, and compare the result with `sha256` in `latest.json` on the same release page.

```powershell
(Get-FileHash .\RookSetup.exe -Algorithm SHA256).Hash.ToLower()
```

**Updates:** Rook checks GitHub when it opens and every four hours, checks the update's signature, and uses the new version next time you open it. You can turn this off in **Settings > About Rook**.

**Uninstall:** Windows **Settings > Apps > Installed apps > Rook**. Your settings and wallpapers stay unless you choose to delete them.

Needs 64-bit Windows 10 (2004 or newer) or Windows 11, and Microsoft's WebView2. Windows 11 already has it, and the installer gets it from Microsoft if yours doesn't.

## Use it

| To | Do this |
|---|---|
| Add a game Rook didn't find | **Library > Add a game** |
| Put a game or app on your desktop | Open its page, then **Add to Desktop** |
| Change your Discord activity | Open a game or app, then **Show on Discord** (Discord must be open on this PC) |
| Add wallpapers | **Wallpaper**, then drop pictures anywhere on the page |
| Match your desktop icons to your wallpaper | **Desktop**, choose what you want, then **Put on my desktop** |
| Change your picture | Drop one on your account button (top right), or anywhere on the account page |
| Open Rook with Windows | Choose it in the installer, or **Settings > Open when Windows starts** |
| Jump to anything | **Ctrl+K** |

**Good to know:** EA, Ubisoft and GOG games aren't found automatically yet, but you can add them yourself. Rook keeps up to 100 wallpapers; when it's full, remove one to add another. It never removes any for you.

## Privacy

See [PRIVACY.md](PRIVACY.md). There's no account, no ads and no analytics.

## Build

You need the .NET 10 SDK.

```powershell
dotnet publish Rook.csproj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -o dist
```

The result, `dist\Rook.exe`, is the app. The same file named `RookSetup.exe` is the installer.

Automatic updates need a repository and a signing key: set `RookRepo` to `owner/name`, put your own public key in `Updater.cs`, and use `tools/release.ps1`.

## Contributing

Bug reports and pull requests are welcome, including first ones. Start with [CONTRIBUTING.md](CONTRIBUTING.md) or the [good first issues](https://github.com/14ktray/rook/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22).

## Licence

[GPL-3.0](LICENSE). Poppins is under the [SIL Open Font License](assets/fonts/OFL-Poppins.txt). Game art, logos and trademarks belong to their owners. Rook isn't affiliated with Valve, Epic Games, Microsoft, Discord or any game publisher.
