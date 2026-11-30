# Contributing

Thanks for helping. Small fixes count as much as big ones.

## Set up

You need Windows 10 or 11, the .NET 10 SDK and Microsoft's WebView2 (already on Windows 11).

```powershell
git clone https://github.com/14ktray/rook
cd rook
dotnet build Rook.csproj
dotnet run --project Rook.csproj
```

Close any other copy of Rook first; only one runs at a time. A build you run yourself uses the same settings folder as an installed copy.

## Where things are

| File | What it does |
|---|---|
| `App.cs` | The window, the messages between the page and Windows, and the Steam and Epic scan |
| `web/app.js`, `web/app.css` | Everything you see |
| `web/winter.js` | Snow and Santa |
| `Wallpapers.cs`, `Setups.cs`, `Desktop.cs`, `Stubs.cs` | Wallpapers and desktop icons |
| `DiscordPresence.cs`, `Activity.cs` | Discord activity |
| `Install.cs`, `SetupWindow.cs`, `Updater.cs` | Installer and updates |

## Pull requests

- Keep each one to a single change, and say what you tested and how.
- Add a screenshot if it changes how something looks.
- Match the style around it. Wording in the app is short and plain.
- Comment on an issue before starting something big, so two people don't build the same thing.
- If you used an AI tool, that's fine. You're responsible for understanding and testing what you send.

## What won't be merged

- Cracks, bypasses, pirated downloads, or anything that gets around a game's or store's protection
- Analytics, ads, or sending people's data anywhere
- Changes to Discord's own program, or anything that passes a stand-in off as a verified game

By contributing, you agree your work is released under the project's GPL-3.0 licence.
