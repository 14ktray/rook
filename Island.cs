using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Win32;
using Windows.Media.Control;
using Windows.Storage.Streams;

namespace Amethyst.Arcade;

/// <summary>What's playing on this PC (Spotify or any app that shows in Windows' media controls), with play/pause and skip.</summary>
public static class Music
{
    private static GlobalSystemMediaTransportControlsSessionManager? manager;
    private static string lastKey = "", lastArt = "";

    private static async Task<GlobalSystemMediaTransportControlsSession?> Session()
    {
        manager ??= await GlobalSystemMediaTransportControlsSessionManager.RequestAsync();
        var all = manager.GetSessions();
        // Spotify first, then whatever Windows says is current.
        return all.FirstOrDefault(s => s.SourceAppUserModelId.Contains("Spotify", StringComparison.OrdinalIgnoreCase)) ?? manager.GetCurrentSession();
    }

    public static async Task<object?> Now()
    {
        try
        {
            var s = await Session();
            if (s == null) return null;
            var props = await s.TryGetMediaPropertiesAsync();
            if (props == null || string.IsNullOrWhiteSpace(props.Title)) return null;
            var info = s.GetPlaybackInfo();
            var tl = s.GetTimelineProperties();
            string key = props.Title + "|" + props.Artist;
            // The cover only changes with the song, so it's read once per song.
            if (key != lastKey)
            {
                lastKey = key;
                lastArt = "";
                if (props.Thumbnail != null)
                {
                    using var stream = await props.Thumbnail.OpenReadAsync();
                    using var input = stream.AsStreamForRead();
                    using var ms = new MemoryStream();
                    await input.CopyToAsync(ms);
                    if (ms.Length < 600_000) lastArt = "data:" + (stream.ContentType is { Length: > 0 } t ? t : "image/jpeg") + ";base64," + Convert.ToBase64String(ms.ToArray());
                }
            }
            string app = s.SourceAppUserModelId.Contains("Spotify", StringComparison.OrdinalIgnoreCase) ? "Spotify" : s.SourceAppUserModelId.Split('!')[0].Split('\\').Last().Replace(".exe", "");
            return new
            {
                title = props.Title, artist = props.Artist ?? "", app, art = lastArt,
                playing = info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing,
                position = tl.Position.TotalSeconds, duration = (tl.EndTime - tl.StartTime).TotalSeconds,
            };
        }
        catch (Exception e)
        {
            Program.Log("Music: " + e.Message);
            return null;
        }
    }

    public static async Task<object> Command(string action)
    {
        var s = await Session();
        if (s == null) return false;
        return action switch
        {
            "toggle" => await s.TryTogglePlayPauseAsync(),
            "next" => await s.TrySkipNextAsync(),
            "previous" => await s.TrySkipPreviousAsync(),
            _ => false,
        };
    }
}

/// <summary>Steam games that are downloading or updating right now, from Steam's own files.</summary>
public static class Downloads
{
    public static object Now()
    {
        var list = new List<object>();
        try
        {
            string? steam = SteamUser.Folder;
            long account = SteamUser.Account;
            if (steam == null || account <= 0) return list;
            var libraries = new List<string> { steam };
            string folders = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
            if (File.Exists(folders)) libraries.AddRange(Vdf.Values(File.ReadAllText(folders), "path").Select(p => p.Replace(@"\\", @"\")));
            foreach (var lib in libraries.Distinct(StringComparer.OrdinalIgnoreCase))
            {
                string apps = Path.Combine(lib, "steamapps");
                if (!Directory.Exists(apps)) continue;
                foreach (var file in Directory.GetFiles(apps, "appmanifest_*.acf"))
                {
                    // Only manifests touched recently can be downloading.
                    if ((DateTime.Now - File.GetLastWriteTime(file)).TotalMinutes > 30) continue;
                    var state = Vdf.Parse(File.ReadAllText(file)).GetValueOrDefault("AppState") as Dictionary<string, object>;
                    if (state == null || !SteamUser.Mine(state, account, Array.Empty<string>())) continue;
                    long.TryParse(state.GetValueOrDefault("BytesToDownload") as string, out long total);
                    long.TryParse(state.GetValueOrDefault("BytesDownloaded") as string, out long done);
                    int.TryParse(state.GetValueOrDefault("StateFlags") as string, out int flags);
                    bool busy = (flags & 0x400) != 0 || (flags & 0x100000) != 0 || (total > 0 && done < total && (flags & 4) == 0);
                    if (!busy || total <= 0) continue;
                    list.Add(new
                    {
                        appid = int.TryParse(state.GetValueOrDefault("appid") as string, out var id) ? id : 0,
                        name = state.GetValueOrDefault("name") as string ?? "Game",
                        done, total, progress = Math.Clamp((double)done / total, 0, 1),
                    });
                }
            }
        }
        catch (Exception e)
        {
            Program.Log("Downloads: " + e.Message);
        }
        return list;
    }
}

/// <summary>"Add your own game": pick the game's folder, then see the programs in it (the likely game first).</summary>
public static class GameFolder
{
    private static readonly string[] NotTheGame = { "unins", "uninstall", "crash", "report", "setup", "install", "redist", "vc_redist", "dxsetup", "dotnet", "launcherpatcher", "update", "helper", "easyanticheat", "be_service", "unitycrashhandler", "cefprocess", "service" };

    public static object? Pick(System.Windows.Window owner)
    {
        var dlg = new OpenFolderDialog { Title = "Choose the game's folder" };
        if (dlg.ShowDialog(owner) != true) return null;
        string folder = dlg.FolderName;
        var exes = new List<(string path, long size, int depth)>();
        void Scan(string dir, int depth)
        {
            try
            {
                foreach (var f in Directory.GetFiles(dir, "*.exe")) exes.Add((f, new FileInfo(f).Length, depth));
                if (depth < 3) foreach (var d in Directory.GetDirectories(dir)) Scan(d, depth + 1);
            }
            catch
            {
            }
        }
        Scan(folder, 0);
        string folderName = Path.GetFileName(folder).ToLowerInvariant().Replace(" ", "");
        var ranked = exes
            .Where(e => !NotTheGame.Any(n => Path.GetFileNameWithoutExtension(e.path).ToLowerInvariant().Contains(n)))
            .OrderByDescending(e => Path.GetFileNameWithoutExtension(e.path).ToLowerInvariant().Replace(" ", "").Contains(folderName) || folderName.Contains(Path.GetFileNameWithoutExtension(e.path).ToLowerInvariant().Replace(" ", "")))
            .ThenBy(e => e.depth)
            .ThenByDescending(e => e.size)
            .Take(12)
            .Select(e =>
            {
                string product = "";
                try { product = System.Diagnostics.FileVersionInfo.GetVersionInfo(e.path).ProductName?.Trim() ?? ""; } catch { }
                return new { path = e.path, file = Path.GetRelativePath(folder, e.path), mb = Math.Round(e.size / 1048576.0, 1), product };
            })
            .ToList();
        return new { folder, name = Path.GetFileName(folder), exes = ranked };
    }
}
