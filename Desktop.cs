using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>
/// "Add to Desktop": a normal Windows shortcut (.lnk) whose icon is the artwork you picked (official art, a public
/// image, or a picture from your PC). It launches the game when it's installed, otherwise it opens its store page
/// or official site. Only shortcuts made here can be removed here.
/// </summary>
public static class DesktopShortcuts
{
    private const string Marker = "Made by Rook", OldMarker = "Made by Amethyst Arcade";
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static readonly string[] ImageHosts =
    {
        "shared.akamai.steamstatic.com", "cdn.akamai.steamstatic.com", "store-images.s-microsoft.com", "upload.wikimedia.org", "thumb.wikimedia.org", "www.google.com", "t0.gstatic.com",
        "t1.gstatic.com", "t2.gstatic.com", "t3.gstatic.com", "icons.duckduckgo.com", "shared.fastly.steamstatic.com", "cdn.cloudflare.steamstatic.com", "steamcdn-a.akamaihd.net",
    };
    private static readonly int[] Sizes = { 16, 20, 24, 32, 40, 48, 64, 96, 128, 256 };
    internal static string IconDir => Path.Combine(Program.Root, "icons");
    internal static string DesktopDir => Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);

    static DesktopShortcuts() => Client.DefaultRequestHeaders.UserAgent.ParseAdd("Rook/1.0 (personal game launcher)");

    internal static string SafeName(string name)
    {
        foreach (var c in Path.GetInvalidFileNameChars()) name = name.Replace(c, ' ');
        name = string.Join(" ", name.Split(' ', StringSplitOptions.RemoveEmptyEntries)).Trim().TrimEnd('.');
        return name.Length == 0 ? "Game" : name.Length > 80 ? name[..80] : name;
    }

    /// <summary>
    /// Makes (or replaces) the shortcut. target: steam://, com.epicgames.launcher://, https:// or a full .exe path.
    /// image: an https picture from an allowed host, or a data: URL (a picture chosen from this PC). fit keeps the
    /// whole picture on a light tile; otherwise it fills the icon (covers are cropped to their top).
    /// </summary>
    public static async Task<object> Add(string name, string target, string? image, bool fit, string? standInExe = null, string standInMode = "running", Stubs.DiscordInfo? discord = null, string? tile = null)
    {
        // Stand-in mode: the shortcut opens a tiny app with the official .exe name and this icon (see Stubs).
        if (!string.IsNullOrWhiteSpace(standInExe)) target = "stand-in";
        bool web = target.StartsWith("https://") || target.StartsWith("steam://") || target.StartsWith("com.epicgames.launcher://");
        bool exe = !web && target.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(target);
        bool standIn = target == "stand-in";
        if (!web && !exe && !standIn) throw new InvalidOperationException("Not something a shortcut can open");
        Directory.CreateDirectory(IconDir);
        string safe = SafeName(name), icon = Path.Combine(IconDir, safe + "-" + DateTime.UtcNow.Ticks + ".ico");
        byte[]? bytes = null;
        if (!string.IsNullOrEmpty(image) && image.StartsWith("data:image/"))
        {
            int comma = image.IndexOf(',');
            bytes = Convert.FromBase64String(image[(comma + 1)..]);
        }
        else if (!string.IsNullOrEmpty(image))
        {
            var uri = new Uri(image);
            if (uri.Scheme != "https" || !ImageHosts.Contains(uri.Host)) throw new InvalidOperationException("Not an allowed picture address");
            bytes = await Client.GetByteArrayAsync(uri);
        }
        string iconLocation;
        if (bytes != null)
        {
            var ico = Application.Current.Dispatcher.Invoke(() => MakeIcon(bytes, fit, tile));
            await File.WriteAllBytesAsync(icon, ico);
            iconLocation = icon + ",0";
        }
        else
        {
            iconLocation = exe ? target + ",0" : Environment.SystemDirectory + @"\imageres.dll,1";
        }
        // Old style (.url) and older icons for this name go first.
        Remove(safe, quiet: true);
        if (standIn)
        {
            target = await Task.Run(() => Stubs.Build(safe, name, standInExe!, standInMode, bytes != null ? icon : null, discord));
            exe = true;
            if (bytes != null) iconLocation = target + ",0";
        }
        foreach (var old in Directory.GetFiles(IconDir, safe + "-*.ico").Where(f => f != icon)) { try { File.Delete(old); } catch { } }
        string file = Path.Combine(DesktopDir, safe + ".lnk");
        var shellType = Type.GetTypeFromProgID("WScript.Shell") ?? throw new InvalidOperationException("Windows Script Host is turned off");
        dynamic shell = Activator.CreateInstance(shellType)!;
        dynamic lnk = shell.CreateShortcut(file);
        if (exe)
        {
            lnk.TargetPath = target;
            lnk.WorkingDirectory = Path.GetDirectoryName(target);
        }
        else
        {
            // explorer.exe hands links to the browser or to Steam / Epic, the same as clicking them.
            lnk.TargetPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "explorer.exe");
            lnk.Arguments = "\"" + target + "\"";
        }
        lnk.IconLocation = iconLocation;
        lnk.Description = Marker;
        lnk.Save();
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(lnk);
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
        SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
        return new { file, name = safe };
    }

    public static object Remove(string name)
    {
        bool removed = Remove(SafeName(name), quiet: false);
        if (removed) Stubs.Remove(SafeName(name));
        return removed;
    }

    private static bool Remove(string safe, bool quiet)
    {
        bool removed = false;
        foreach (var file in new[] { Path.Combine(DesktopDir, safe + ".lnk"), Path.Combine(DesktopDir, safe + ".url") })
        {
            if (!File.Exists(file)) continue;
            if (!Ours(file))
            {
                if (quiet) throw new InvalidOperationException("There's already a shortcut called \"" + safe + "\" on your desktop that Rook didn't make");
                throw new InvalidOperationException("That shortcut wasn't made by Rook, so it was left alone");
            }
            File.Delete(file);
            removed = true;
        }
        if (removed && !quiet) SHChangeNotify(0x08000000, 0x0000, IntPtr.Zero, IntPtr.Zero);
        return removed;
    }

    /// <summary>Whether a desktop shortcut was made here (its comment says so).</summary>
    private static bool Ours(string file)
    {
        try
        {
            if (file.EndsWith(".url", StringComparison.OrdinalIgnoreCase)) { string text = File.ReadAllText(file); return text.Contains(Marker) || text.Contains(OldMarker); }
            var shellType = Type.GetTypeFromProgID("WScript.Shell");
            if (shellType == null) return false;
            dynamic shell = Activator.CreateInstance(shellType)!;
            dynamic lnk = shell.CreateShortcut(file);
            bool ours = ((string)lnk.Description) is Marker or OldMarker;
            System.Runtime.InteropServices.Marshal.FinalReleaseComObject(lnk);
            System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
            return ours;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>The shortcuts this app has on the desktop right now (by name).</summary>
    public static object List()
    {
        if (!Directory.Exists(DesktopDir)) return Array.Empty<string>();
        return Directory.GetFiles(DesktopDir).Where(f => (f.EndsWith(".lnk", StringComparison.OrdinalIgnoreCase) || f.EndsWith(".url", StringComparison.OrdinalIgnoreCase)) && Ours(f))
            .Select(Path.GetFileNameWithoutExtension).Distinct().ToArray();
    }

    /// <summary>Lets you pick a picture on this PC; it comes back as a small data: URL the page can preview and send back.</summary>
    public static object? PickImage(Window owner)
    {
        var dlg = new OpenFileDialog { Title = "Choose a picture for the icon", Filter = "Pictures|*.png;*.jpg;*.jpeg;*.bmp;*.gif;*.ico;*.webp;*.tif;*.tiff|All files|*.*", CheckFileExists = true };
        if (dlg.ShowDialog(owner) != true) return null;
        var src = BitmapDecoder.Create(new Uri(dlg.FileName), BitmapCreateOptions.None, BitmapCacheOption.OnLoad).Frames.OrderByDescending(f => f.PixelWidth).First();
        // Kept at up to 512px: plenty for a 256px icon, small enough to pass around.
        double s = Math.Min(1, 512.0 / Math.Max(src.PixelWidth, src.PixelHeight));
        BitmapSource scaled = s < 1 ? new TransformedBitmap(src, new ScaleTransform(s, s)) : src;
        var enc = new PngBitmapEncoder();
        enc.Frames.Add(BitmapFrame.Create(scaled));
        using var ms = new MemoryStream();
        enc.Save(ms);
        return new { name = Path.GetFileName(dlg.FileName), data = "data:image/png;base64," + Convert.ToBase64String(ms.ToArray()) };
    }

    /// <summary>Cuts away a plain border (white, black or see-through) around a picture, so its subject fills the icon.</summary>
    private static BitmapSource TrimBorder(BitmapSource src)
    {
        try
        {
            var bgra = new FormatConvertedBitmap(src, PixelFormats.Bgra32, null, 0);
            int w = bgra.PixelWidth, h = bgra.PixelHeight, stride = w * 4;
            if (w < 16 || h < 16) return src;
            var px = new byte[stride * h];
            bgra.CopyPixels(px, stride, 0);
            int At(int x, int y) => y * stride + x * 4;
            int c = At(0, 0);
            byte cb = px[c], cg = px[c + 1], cr = px[c + 2], ca = px[c + 3];
            bool Plain(int x, int y)
            {
                int i = At(x, y);
                if (ca < 24) return px[i + 3] < 24;                     // see-through border
                return px[i + 3] > 200 && Math.Abs(px[i] - cb) + Math.Abs(px[i + 1] - cg) + Math.Abs(px[i + 2] - cr) < 36;
            }
            bool RowPlain(int y) { for (int x = 0; x < w; x += 2) if (!Plain(x, y)) return false; return true; }
            bool ColPlain(int x, int y0, int y1) { for (int y = y0; y <= y1; y += 2) if (!Plain(x, y)) return false; return true; }
            int top = 0, bottom = h - 1, left = 0, right = w - 1;
            while (top < bottom && RowPlain(top)) top++;
            while (bottom > top && RowPlain(bottom)) bottom--;
            while (left < right && ColPlain(left, top, bottom)) left++;
            while (right > left && ColPlain(right, top, bottom)) right--;
            int cw = right - left + 1, ch = bottom - top + 1;
            // Only when there really was a border, and never down to a sliver.
            if (cw < w * .25 || ch < h * .25) return src;
            // A picture in an oval or round frame still has plain corners: zoom inside the frame so the subject fills the icon.
            int Corner(int x, int y) => Plain(x, y) ? 1 : 0;
            int m = Math.Max(2, Math.Min(cw, ch) / 40);
            if (Corner(left + m, top + m) + Corner(right - m, top + m) + Corner(left + m, bottom - m) + Corner(right - m, bottom - m) >= 3)
            {
                int iw = (int)(cw * .74), ih = (int)(ch * .74);
                left += (cw - iw) / 2; top += (int)((ch - ih) * .35); cw = iw; ch = ih;
            }
            var crop = new CroppedBitmap(bgra, new Int32Rect(left, top, cw, ch));
            crop.Freeze();
            return crop;
        }
        catch { return src; }
    }

    /// <summary>An iOS-style icon in every size Windows uses, saved as a .ico of PNG images.</summary>
    static Color? TryColor(string? hex)
    {
        if (string.IsNullOrEmpty(hex) || hex.Length != 7 || hex[0] != '#') return null;
        try { return (Color)ColorConverter.ConvertFromString(hex); } catch { return null; }
    }

    /// <summary>Test helper: the icon this picture would become, without touching the desktop.</summary>
    public static async Task<byte[]> IconFor(string url, bool fit)
    {
        byte[] bytes = url.StartsWith("data:") ? Convert.FromBase64String(url[(url.IndexOf(',') + 1)..]) : await Client.GetByteArrayAsync(new Uri(url));
        return Application.Current.Dispatcher.Invoke(() => MakeIcon(bytes, fit));
    }

    /// <summary>An icon from a finished square picture (drawn by the page): just resized into every size Windows uses.</summary>
    internal static byte[] IconFromPicture(byte[] png) => MakeIcon(png, false, null, raw: true);

    private static byte[] MakeIcon(byte[] image, bool fit, string? tileColor = null, bool raw = false)
    {
        BitmapSource src = BitmapDecoder.Create(new MemoryStream(image), BitmapCreateOptions.PreservePixelFormat, BitmapCacheOption.OnLoad).Frames.OrderByDescending(f => f.PixelWidth).First();
        if (!raw) src = TrimBorder(src);
        var frames = new List<byte[]>();
        foreach (int size in Sizes)
        {
            var visual = new DrawingVisual();
            // Filled icons cover the whole square with gently rounded corners; fitted logos get a clear background.
            double inset = size * 4 / 256.0, radius = size * 40 / 256.0;
            var tile = new Rect(inset, inset, size - inset * 2, size - inset * 2);
            using (var dc = visual.RenderOpen())
            {
                if (raw) { dc.DrawImage(src, new Rect(0, 0, size, size)); goto drawn; }
                double w = src.PixelWidth, h = src.PixelHeight;
                dc.PushClip(new RectangleGeometry(tile, radius, radius));
                if (fit && TryColor(tileColor) is Color bg)
                {
                    // A logo on a tile in the setup's colour, with a soft light from the top.
                    dc.DrawRectangle(new SolidColorBrush(bg), null, tile);
                    var shine = new LinearGradientBrush(Color.FromArgb(46, 255, 255, 255), Color.FromArgb(0, 255, 255, 255), 90);
                    dc.DrawRectangle(shine, null, new Rect(tile.X, tile.Y, tile.Width, tile.Height * .55));
                    double s = Math.Min(tile.Width * .62 / w, tile.Height * .62 / h);
                    dc.DrawImage(src, new Rect((size - w * s) / 2, (size - h * s) / 2, w * s, h * s));
                }
                else if (fit)
                {
                    double s = Math.Min(tile.Width * .94 / w, tile.Height * .94 / h);
                    dc.DrawImage(src, new Rect((size - w * s) / 2, (size - h * s) / 2, w * s, h * s));
                }
                else
                {
                    double s = Math.Max(tile.Width / w, tile.Height / h);
                    double dw = w * s, dh = h * s;
                    dc.DrawImage(src, new Rect(tile.Left + (tile.Width - dw) / 2, dh > tile.Height ? tile.Top - (dh - tile.Height) * 0.18 : tile.Top + (tile.Height - dh) / 2, dw, dh));
                }
                dc.Pop();
                drawn:;
            }
            RenderOptions.SetBitmapScalingMode(visual, BitmapScalingMode.HighQuality);
            var bmp = new RenderTargetBitmap(size, size, 96, 96, PixelFormats.Pbgra32);
            bmp.Render(visual);
            if (size >= 256)
            {
                // The big one as PNG (Windows reads PNG only at 256px)...
                var enc = new PngBitmapEncoder();
                enc.Frames.Add(BitmapFrame.Create(bmp));
                using var png = new MemoryStream();
                enc.Save(png);
                frames.Add(png.ToArray());
            }
            else
            {
                // ...and the smaller ones as classic 32-bit bitmaps, which every part of Windows can draw.
                frames.Add(Dib(new FormatConvertedBitmap(bmp, PixelFormats.Bgra32, null, 0), size));
            }
        }
        using var ico = new MemoryStream();
        using var bw = new BinaryWriter(ico);
        bw.Write((short)0); bw.Write((short)1); bw.Write((short)frames.Count);
        int offset = 6 + 16 * frames.Count;
        for (int i = 0; i < frames.Count; i++)
        {
            int size = Sizes[i];
            bw.Write((byte)(size >= 256 ? 0 : size)); bw.Write((byte)(size >= 256 ? 0 : size)); bw.Write((byte)0); bw.Write((byte)0);
            bw.Write((short)1); bw.Write((short)32); bw.Write(frames[i].Length); bw.Write(offset);
            offset += frames[i].Length;
        }
        foreach (var f in frames) bw.Write(f);
        return ico.ToArray();
    }

    /// <summary>An icon image in the classic format: a bitmap header, the pixels bottom row first, then an empty mask.</summary>
    private static byte[] Dib(BitmapSource bgra, int size)
    {
        int stride = size * 4, maskStride = (size + 31) / 32 * 4;
        var pixels = new byte[stride * size];
        bgra.CopyPixels(pixels, stride, 0);
        using var ms = new MemoryStream();
        using var w = new BinaryWriter(ms);
        w.Write(40); w.Write(size); w.Write(size * 2); w.Write((short)1); w.Write((short)32); w.Write(0);
        w.Write(stride * size + maskStride * size); w.Write(0); w.Write(0); w.Write(0); w.Write(0);
        for (int y = size - 1; y >= 0; y--) w.Write(pixels, y * stride, stride);
        w.Write(new byte[maskStride * size]);
        w.Flush();
        return ms.ToArray();
    }

    [System.Runtime.InteropServices.DllImport("shell32.dll")] private static extern void SHChangeNotify(int eventId, int flags, IntPtr item1, IntPtr item2);
}

/// <summary>Which programs are installed (names from Windows' Apps list), so the Apps page can mark them.</summary>
public static class InstalledApps
{
    public static object Names()
    {
        var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var hive in new[] { Registry.LocalMachine, Registry.CurrentUser })
        {
            foreach (var path in new[] { @"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall", @"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall" })
            {
                using var key = hive.OpenSubKey(path);
                if (key == null) continue;
                foreach (var sub in key.GetSubKeyNames())
                {
                    try
                    {
                        using var k = key.OpenSubKey(sub);
                        if (k?.GetValue("DisplayName") is string n && n.Length > 1 && k.GetValue("SystemComponent") is not 1) names.Add(n);
                    }
                    catch
                    {
                    }
                }
            }
        }
        return names.ToArray();
    }
}
