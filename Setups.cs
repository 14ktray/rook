using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text.Json.Nodes;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>Desktop setups: the wallpaper you actually see, where icons sit now, and moving icons into place.</summary>
public static class Setups
{
    /// <summary>The picture behind your icons: Lively Wallpaper's current one if Lively is drawing the desktop, else Windows' own.</summary>
    internal static string? WallpaperFile()
    {
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        var livelyRoots = new List<string> { Path.Combine(local, "Lively Wallpaper") };
        try { livelyRoots.AddRange(Directory.GetDirectories(Path.Combine(local, "Packages"), "*LivelyWallpaper*").Select(p => Path.Combine(p, "LocalCache", "Local", "Lively Wallpaper"))); } catch { }
        // Lively's layout file outlives Lively: only believe it while Lively is actually drawing the desktop.
        bool livelyOn = System.Diagnostics.Process.GetProcesses().Any(p => p.ProcessName.Equals("Lively", StringComparison.OrdinalIgnoreCase) || p.ProcessName.StartsWith("Lively.", StringComparison.OrdinalIgnoreCase));
        foreach (var root in livelyOn ? livelyRoots : new List<string>())
        {
            try
            {
                string layout = Path.Combine(root, "WallpaperLayout.json");
                if (!File.Exists(layout)) continue;
                var arr = JsonNode.Parse(File.ReadAllText(layout)) as JsonArray;
                var info = arr?.FirstOrDefault(x => x?["LivelyScreen"]?["IsPrimary"]?.GetValue<bool>() == true) ?? arr?.FirstOrDefault();
                string? dir = info?["LivelyInfoPath"]?.ToString();
                if (dir == null) continue;
                // Lively's own path can point outside its packaged folder; look in both.
                foreach (var d in new[] { dir, Path.Combine(root, "Library", "wallpapers", Path.GetFileName(dir)) })
                {
                    if (!Directory.Exists(d)) continue;
                    var pics = Directory.GetFiles(d, "*.*", SearchOption.AllDirectories)
                        .Where(f => f.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".jpeg", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".png", StringComparison.OrdinalIgnoreCase))
                        .Where(f => !Path.GetFileName(f).StartsWith("depth", StringComparison.OrdinalIgnoreCase))
                        .OrderByDescending(f => new FileInfo(f).Length).ToList();
                    if (pics.Count > 0) return pics[0];
                }
            }
            catch { }
        }
        string? wp = Registry.GetValue(@"HKEY_CURRENT_USER\Control Panel\Desktop", "WallPaper", null) as string;
        if (!string.IsNullOrEmpty(wp) && File.Exists(wp)) return wp;
        string transcoded = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "Microsoft", "Windows", "Themes", "TranscodedWallpaper");
        return File.Exists(transcoded) ? transcoded : null;
    }

    public static object Desktop()
    {
        string? data = null;
        try
        {
            string? file = WallpaperFile();
            if (file != null)
            {
                var src = BitmapDecoder.Create(new Uri(file), BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad).Frames[0];
                double s = 960.0 / src.PixelWidth;
                var scaled = new TransformedBitmap(src, new ScaleTransform(s, s));
                var enc = new JpegBitmapEncoder { QualityLevel = 86 };
                enc.Frames.Add(BitmapFrame.Create(scaled));
                using var ms = new MemoryStream();
                enc.Save(ms);
                data = "data:image/jpeg;base64," + Convert.ToBase64String(ms.ToArray());
            }
        }
        catch (Exception e) { Program.Log("Wallpaper: " + e.Message); }
        // Where icons are now, in screen pixels, and the icon grid spacing.
        var icons = new List<object>();
        int sx = 76, sy = 82;
        try
        {
            foreach (var line in DesktopIcons.List().Split('\n'))
            {
                var p = line.Trim().Split('|');
                if (p.Length < 3) continue;
                if (p[0] == "#spacing") { int.TryParse(p[1], out sx); int.TryParse(p[2], out sy); continue; }
                if (int.TryParse(p[1], out int x) && int.TryParse(p[2], out int y)) icons.Add(new { name = p[0], x, y });
            }
        }
        catch (Exception e) { Program.Log("Desktop icons: " + e.Message); }
        var screen = SystemParameters.WorkArea;
        double dpi = 1;
        try { dpi = Application.Current.MainWindow is { } w ? VisualTreeHelper.GetDpi(w).DpiScaleX : 1; } catch { }
        return new
        {
            wallpaper = data,
            width = (int)Math.Round(SystemParameters.PrimaryScreenWidth * dpi),
            height = (int)Math.Round(SystemParameters.PrimaryScreenHeight * dpi),
            workHeight = (int)Math.Round(screen.Height * dpi),
            spacingX = sx, spacingY = sy, icons,
        };
    }

    /// <summary>
    /// Puts one setup icon on the desktop: the picture the page drew becomes the icon of a tiny launcher .exe
    /// (a real file shows no shortcut arrow), which opens the game, page or stand-in.
    /// </summary>
    public static async System.Threading.Tasks.Task<object> AddClean(string name, string target, string png, string? standInExe, Stubs.DiscordInfo? discord)
    {
        string safe = DesktopShortcuts.SafeName(name);
        string dest = Path.Combine(DesktopShortcuts.DesktopDir, safe + ".exe");
        if (File.Exists(dest) && !OursExe(dest)) throw new InvalidOperationException("There's already a \"" + safe + "\" on your desktop that Rook didn't make");
        if (!png.StartsWith("data:image/png;base64,")) throw new InvalidOperationException("No picture");
        byte[] bytes = Convert.FromBase64String(png[(png.IndexOf(',') + 1)..]);
        Directory.CreateDirectory(DesktopShortcuts.IconDir);
        string ico = Path.Combine(DesktopShortcuts.IconDir, safe + "-setup.ico");
        await File.WriteAllBytesAsync(ico, Application.Current.Dispatcher.Invoke(() => DesktopShortcuts.IconFromPicture(bytes)));
        // A plain shortcut of the same name from an older setup goes first (this also clears its old app folder).
        try { DesktopShortcuts.Remove(name); } catch { }
        string launchTarget = target;
        if (!string.IsNullOrEmpty(standInExe))
            launchTarget = await System.Threading.Tasks.Task.Run(() => Stubs.Build(safe, name, standInExe, "running", ico, discord));
        string built = await System.Threading.Tasks.Task.Run(() => Stubs.BuildLauncher(safe, name, launchTarget, ico));
        File.Copy(built, dest, true);
        return new { name = safe, file = safe + ".exe" };
    }

    static bool OursExe(string file)
    {
        try { return System.Diagnostics.FileVersionInfo.GetVersionInfo(file).CompanyName is "Rook" or "Amethyst Arcade"; } catch { return false; }
    }

    /// <summary>Takes a setup icon off the desktop (only launchers Arcade made).</summary>
    public static object RemoveClean(string name)
    {
        string safe = DesktopShortcuts.SafeName(name);
        string dest = Path.Combine(DesktopShortcuts.DesktopDir, safe + ".exe");
        bool removed = false;
        if (File.Exists(dest) && OursExe(dest)) { File.Delete(dest); removed = true; }
        Stubs.Remove(safe);
        try { File.Delete(Path.Combine(DesktopShortcuts.IconDir, safe + "-setup.ico")); } catch { }
        return removed;
    }

    /// <summary>Moves desktop icons (by their file name) to these screen positions.</summary>
    public static object Place(JsonArray? items)
    {
        if (items == null) return 0;
        string lines = string.Join("\n", items.Select(i => $"{i?["file"]}|{(int?)i?["x"] ?? 0}|{(int?)i?["y"] ?? 0}"));
        return DesktopIcons.Place(lines);
    }
}
