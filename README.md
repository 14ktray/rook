<p align="center"><img src="web/logo.png" width="120" alt=""></p>
<h1 align="center">Rook</h1>
<p align="center"><b>1 for all.</b> Your Steam and Epic games in one good-looking place. Free and open source, for Windows.</p>

## What it does

- **One library** for your Steam and Epic games, plus any game you add yourself
- **Store pages, deals and free games** from the official stores, and an idea of whether your PC can run a game
- **Discord status** editor
- **Wallpapers** with collections, rotation and colours that follow your wallpaper
- **Desktop setups** that match icons to your wallpaper
- **Seasonal themes**, including Santa

Games still start through their own launchers, so Steam and Epic need to be installed for their games. Rook never downloads games itself.

## Install

Download `RookSetup.exe` from the latest release and open it. It installs for your Windows account only, so there's no admin prompt, and it keeps itself up to date.

The installer isn't code-signed, so Windows may show "Windows protected your PC". You can compare the file's SHA-256 with the one in `latest.json`, or build it yourself (below).

Needs 64-bit Windows 10 (2004 or newer) or Windows 11, and Microsoft's WebView2, which Windows 11 already has.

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

Bug reports and pull requests are welcome. Keep a pull request to one change, and say how you tested it.

## Licence

[GPL-3.0](LICENSE). Poppins is under the [SIL Open Font License](assets/fonts/OFL-Poppins.txt). Game art, logos and trademarks belong to their owners. Rook isn't affiliated with Valve, Epic Games, Microsoft, Discord or any game publisher.
