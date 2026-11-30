using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;
using System.Windows.Media;
using System.Windows.Media.Imaging;

namespace Amethyst.Arcade;

/// <summary>
/// The wallpapers Arcade has seen: a copy of each picture, so you can go back even if the original file is gone,
/// and switching between them.
/// </summary>
public static class Wallpapers
{
    public sealed class Entry
    {
        public string Id { get; set; } = "";
        public string File { get; set; } = "";
        public string Name { get; set; } = "";
        public int Width { get; set; }
        public int Height { get; set; }
        /// <summary>The Lively wallpaper folder, for an animated one.</summary>
        public string Lively { get; set; } = "";
        public long Seen { get; set; }
        public bool Fav { get; set; }
        public string Folder { get; set; } = "";
    }

    private const int Max = 100;
    private const long MaxBytes = 80L << 20;
    private static readonly object Gate = new();
    private static readonly string[] Args = Environment.GetCommandLineArgs();
    private static readonly int FakeArg = Array.IndexOf(Args, "--wall-file");
    /// <summary>Tests: a file that stands in for the desktop, so the real wallpaper is never touched.</summary>
    public static string? Fake => FakeArg >= 0 && FakeArg + 1 < Args.Length ? Args[FakeArg + 1] : null;

    private static string Dir => Path.Combine(Program.Root, Args.Contains("--shots") ? "wallpapers-test" : "wallpapers");
    private static string Index => Path.Combine(Dir, "index.json");
    private static List<Entry>? list;
    private static (string stamp, Entry? entry) last;
    // A wallpaper you removed isn't saved again just because it's still on the desktop.
    private static string removed = "";

    private static DateTime indexTime;
    private static bool Full => Load().Count >= Max;
    public const string FullMessage = "Your library is full. Remove a wallpaper to add another";

    private static List<Entry> Load()
    {
        // Read again when something else has changed the list, so saving never overwrites it.
        var time = File.Exists(Index) ? File.GetLastWriteTimeUtc(Index) : default;
        if (list != null && (time == indexTime || time == default)) return list;
        string text = "";
        List<Entry> fresh;
        try
        {
            text = File.Exists(Index) ? File.ReadAllText(Index) : "[]";
            fresh = JsonSerializer.Deserialize<List<Entry>>(text) ?? new List<Entry>();
        }
        catch (JsonException e)
        {
            Program.Log("Wallpaper list: " + e.Message);
            if (list != null) return list;
            // A damaged list is put aside rather than written over.
            File.Copy(Index, Index + ".damaged-" + DateTime.Now.ToString("yyyyMMdd-HHmmss"), true);
            fresh = new List<Entry>();
        }
        list = fresh;
        indexTime = time;
        list.RemoveAll(x => !File.Exists(Path.Combine(Dir, x.File)));
        bool changed = false;
        foreach (var e in list) if (string.IsNullOrWhiteSpace(e.Folder)) { e.Folder = GuessFolder(e.Name, e.Lively); changed = true; }
        if (changed) Save();
        return list;
    }

    private static void Save()
    {
        Directory.CreateDirectory(Dir);
        string tmp = Index + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(list));
        File.Move(tmp, Index, true);
        indexTime = File.GetLastWriteTimeUtc(Index);
    }

    private static string GuessFolder(string name, string lively = "")
    {
        string guess = GuessName(name, lively);
        try { string file = Path.Combine(Dir, "folders.json"); if (guess != "Animated" && !(File.Exists(file) && (JsonSerializer.Deserialize<List<string>>(File.ReadAllText(file))?.Contains(guess) ?? false))) return "Unsorted"; } catch { return "Unsorted"; }
        return guess;
    }

    private static string GuessName(string name, string lively)
    {
        if (lively.Length > 0) return "Animated";
        string n = name.ToLowerInvariant();
        if (new[] { "mihawk", "doflamingo", "crocodile", "blackbeard", "sukuna", "aizen", "madara", "villain" }.Any(n.Contains)) return "Villains";
        if (new[] { "lamborghini", "mclaren", "porsche", "ferrari", "nissan", "aston", "bmw", "car -" }.Any(n.Contains)) return "Cars";
        if (new[] { "sonic", "shadow", "knuckles", "tails" }.Any(n.Contains)) return "Sonic";
        if (new[] { "jujutsu", "jjk", "gojo", "megumi", "yuji", "geto" }.Any(n.Contains)) return "JJK";
        if (new[] { "one piece", "luffy", "zoro", "sunny", "merry" }.Any(n.Contains)) return "One Piece";
        if (new[] { "naruto", "kakashi", "itachi", "levi", "anime", "frieren" }.Any(n.Contains)) return "Anime";
        return "Unsorted";
    }

    private static string FolderName(string name)
    {
        name = name.Trim();
        if (name.Length == 0 || name.Length > 40 || name.Any(char.IsControl)) throw new InvalidOperationException("Use a folder name between 1 and 40 characters");
        if (name.Equals("all", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("Choose a different folder name");
        return name;
    }

    private static List<string> Folders()
    {
        var names = new List<string> { "Unsorted", "Animated" };
        string file = Path.Combine(Dir, "folders.json");
        try { if (File.Exists(file)) names = JsonSerializer.Deserialize<List<string>>(File.ReadAllText(file)) ?? names; } catch { }
        names.Insert(0, "Unsorted");
        names.AddRange(Load().Select(e => e.Folder));
        return names.Where(n => !string.IsNullOrWhiteSpace(n)).Distinct(StringComparer.OrdinalIgnoreCase).ToList();
    }

    private static void SaveFolders(List<string> names)
    {
        Directory.CreateDirectory(Dir);
        string file = Path.Combine(Dir, "folders.json");
        File.WriteAllText(file + ".tmp", JsonSerializer.Serialize(names));
        File.Move(file + ".tmp", file, true);
    }

    public static object FolderChange(string action, string name, string? next)
    {
        lock (Gate)
        {
            if (action is not ("create" or "rename" or "delete")) throw new InvalidOperationException("Unknown folder action");
            var names = Folders();
            name = FolderName(name);
            var existing = names.FirstOrDefault(n => n.Equals(name, StringComparison.OrdinalIgnoreCase));
            if (action == "create")
            {
                if (existing != null) throw new InvalidOperationException("That folder already exists");
                names.Add(name);
            }
            else
            {
                if (existing == null) throw new InvalidOperationException("That folder no longer exists");
                if (existing == "Unsorted") throw new InvalidOperationException("Unsorted is kept for pictures without a folder");
                string destination = action == "rename" ? FolderName(next ?? "") : "Unsorted";
                if (action == "rename" && names.Any(n => !n.Equals(existing, StringComparison.OrdinalIgnoreCase) && n.Equals(destination, StringComparison.OrdinalIgnoreCase))) throw new InvalidOperationException("That folder already exists");
                foreach (var e in Load().Where(e => e.Folder.Equals(existing, StringComparison.OrdinalIgnoreCase))) e.Folder = destination;
                int index = names.IndexOf(existing);
                if (action == "rename") names[index] = destination; else names.RemoveAt(index);
                Save();
            }
            SaveFolders(names);
            return Current();
        }
    }

    private static FileStream Open(string f) => new(f, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);

    private static string PathOf(Entry e) => Path.Combine(Dir, e.File);

    /// <summary>Saves a copy of this picture, or finds the one already saved.</summary>
    private static Entry Keep(string file, string name, string lively, bool store, bool evenIfFull = false)
    {
        byte[] data;
        using (var fs = Open(file))
        {
            if (fs.Length > MaxBytes) throw new InvalidOperationException("That picture is too big (80 MB at most)");
            data = new byte[fs.Length];
            fs.ReadExactly(data);
        }
        return KeepBytes(data, name, lively, store, evenIfFull);
    }

    private static Entry KeepBytes(byte[] data, string name, string lively, bool store, bool evenIfFull = false)
    {
        string id = Convert.ToHexString(SHA256.HashData(data))[..20];
        var all = Load();
        var known = all.FirstOrDefault(x => x.Id == id);
        if (known != null)
        {
            if (lively.Length > 0 && known.Lively != lively) { known.Lively = lively; Save(); }
            return known;
        }
        // Nothing is ever removed to make room: a full library just doesn't take any more.
        if (store && !evenIfFull && Full) throw new InvalidOperationException(FullMessage);
        var dec = BitmapDecoder.Create(new MemoryStream(data), BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad);
        var frame = dec.Frames[0];
        string ext = dec is PngBitmapDecoder ? ".png" : dec is BmpBitmapDecoder ? ".bmp" : ".jpg";
        if (dec is not (PngBitmapDecoder or BmpBitmapDecoder or JpegBitmapDecoder))
        {
            // Windows takes JPEG, PNG and BMP everywhere; anything else is saved as PNG.
            var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(frame));
            using var ms = new MemoryStream(); enc.Save(ms); data = ms.ToArray(); ext = ".png";
        }
        var entry = new Entry { Id = id, File = id + ext, Name = name, Width = frame.PixelWidth, Height = frame.PixelHeight, Lively = lively, Folder = GuessFolder(name, lively), Seen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() };
        if (!store) return entry;
        Directory.CreateDirectory(Dir);
        string tmp = PathOf(entry) + ".tmp";
        File.WriteAllBytes(tmp, data);
        File.Move(tmp, PathOf(entry), true);
        all.Add(entry);
        Save();
        return entry;
    }

    private static string LivelyFolder(string file)
    {
        if (!file.Contains("Lively Wallpaper", StringComparison.OrdinalIgnoreCase)) return "";
        string? d = Path.GetDirectoryName(file);
        for (int i = 0; i < 4 && d != null; i++, d = Path.GetDirectoryName(d))
            if (File.Exists(Path.Combine(d, "LivelyInfo.json"))) return d;
        return "";
    }

    /// <summary>What's on the desktop. A new one is remembered, unless the library is full and you aren't about to replace it.</summary>
    private static Entry? Now(bool replacing = false)
    {
        string? file = Fake != null ? File.ReadAllText(Fake).Trim() : Setups.WallpaperFile();
        if (string.IsNullOrEmpty(file) || !File.Exists(file)) { last = default; return null; }
        string stamp = file + "|" + File.GetLastWriteTimeUtc(file).Ticks;
        bool gone = removed.Length > 0 && removed == stamp;
        if (last.stamp == stamp && last.entry != null && (gone || Load().Any(x => x.Id == last.entry.Id) || (Full && !replacing))) return last.entry;
        string lively = LivelyFolder(file), name = Path.GetFileNameWithoutExtension(file);
        if (lively.Length > 0) { try { name = JsonDocument.Parse(File.ReadAllText(Path.Combine(lively, "LivelyInfo.json"))).RootElement.GetProperty("Title").GetString() ?? name; } catch { } }
        else if (name == "TranscodedWallpaper") name = "Windows wallpaper";
        if (!gone) removed = "";
        // It may be the only copy of this picture, so replacing it saves it even when the library is full.
        var e = Keep(file, name, lively, !gone && (replacing || !Full), replacing);
        last = (stamp, e);
        return e;
    }

    /// <summary>The wallpaper showing now and every saved one, newest first.</summary>
    public static object Current()
    {
        lock (Gate)
        {
            Entry? e = null;
            try { e = Now(); } catch (Exception x) { Program.Log("Wallpaper: " + x.Message); }
            var history = Load().OrderByDescending(x => x.Seen).Select(x => new { key = x.Id, name = x.Name, width = x.Width, height = x.Height, fav = x.Fav, folder = x.Folder, animated = x.Lively.Length > 0 }).ToList();
            return new { id = e?.Id ?? "", name = e?.Name ?? "", width = e?.Width ?? 0, height = e?.Height ?? 0, source = e == null ? "" : e.Lively.Length > 0 && LivelyApp() != null ? "Lively Wallpaper" : "Windows", history, folders = Folders(), max = Max };
        }
    }

    private static string ThumbOf(Entry e) => Path.Combine(Dir, e.Id + ".thumb.jpg");

    /// <summary>A saved wallpaper as a JPEG: 1920 wide, or a small one for the history row.</summary>
    public static byte[]? Jpeg(string key, bool thumb)
    {
        try
        {
            string file, small;
            lock (Gate)
            {
                var e = Load().FirstOrDefault(x => x.Id == key);
                // A removed wallpaper that's still on the desktop is read from where it is.
                if (e == null) { if (last.entry?.Id != key) return null; file = last.stamp[..last.stamp.LastIndexOf('|')]; small = ""; thumb = false; }
                else { file = PathOf(e); small = ThumbOf(e); }
            }
            if (thumb && File.Exists(small)) return File.ReadAllBytes(small);
            BitmapSource src;
            using (var fs = Open(file)) src = BitmapDecoder.Create(fs, BitmapCreateOptions.IgnoreColorProfile, BitmapCacheOption.OnLoad).Frames[0];
            double s = Math.Min(1, (thumb ? 480.0 : 1920.0) / src.PixelWidth);
            if (s < 1) src = new TransformedBitmap(src, new ScaleTransform(s, s));
            var enc = new JpegBitmapEncoder { QualityLevel = thumb ? 82 : 90 };
            enc.Frames.Add(BitmapFrame.Create(src));
            using var ms = new MemoryStream();
            enc.Save(ms);
            var jpg = ms.ToArray();
            if (thumb) try { File.WriteAllBytes(small, jpg); } catch { }
            return jpg;
        }
        catch (Exception e) { Program.Log("Wallpaper picture: " + e.Message); return null; }
    }

    private static string? LivelyApp()
    {
        try
        {
            string? running = Process.GetProcesses().FirstOrDefault(p => p.ProcessName.Equals("Lively", StringComparison.OrdinalIgnoreCase))?.MainModule?.FileName;
            if (running != null) return running;
            string hint = Path.Combine(Program.Root, "lively-executable.txt");
            if (File.Exists(hint))
            {
                string exe = File.ReadAllText(hint).Trim();
                if (Path.GetFileName(exe).Equals("Lively.exe", StringComparison.OrdinalIgnoreCase) && File.Exists(exe)) return exe;
            }
            foreach (string root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles) })
            {
                string exe = Path.Combine(root, "Lively Wallpaper", "Lively.exe");
                if (File.Exists(exe)) return exe;
            }
        } catch { }
        return null;
    }

    private static void Lively(string exe, params string[] args)
    {
        var psi = new ProcessStartInfo(exe) { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden };
        foreach (var original in args)
        {
            string argument = original;
            const string marker = "\\LocalCache\\Local\\";
            int virtualPath = argument.IndexOf(marker, StringComparison.OrdinalIgnoreCase);
            if (exe.Contains("WindowsApps", StringComparison.OrdinalIgnoreCase) && argument.Contains("LivelyWallpaper_", StringComparison.OrdinalIgnoreCase) && virtualPath >= 0)
                argument = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), argument[(virtualPath + marker.Length)..]);
            psi.ArgumentList.Add(argument);
        }
        using var p = Process.Start(psi);
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool SystemParametersInfo(int action, int param, string value, int flags);

    private static void Apply(Entry e)
    {
        string file = PathOf(e);
        if (Fake != null) { File.WriteAllText(Fake, file); return; }
        string? lively = LivelyApp();
        if (e.Lively.Length > 0)
        {
            if (!Directory.Exists(e.Lively)) throw new InvalidOperationException("The animated wallpaper folder could not be found");
            if (lively == null) throw new InvalidOperationException("Open Lively Wallpaper once, then try this animated wallpaper again");
            if (Process.GetProcessesByName("Lively").Length == 0)
            {
                Lively(lively, "app", "--showApp", "false");
                // The first instance restores its desktop before accepting wallpaper commands.
                System.Threading.Thread.Sleep(7000);
                if (Process.GetProcessesByName("Lively").Length == 0) throw new InvalidOperationException("Lively could not start. Open Lively Wallpaper once, then try again");
            }
            if (!SystemParametersInfo(0x14, 0, file, 1 | 2)) throw new InvalidOperationException("Windows could not set the wallpaper preview");
            string clip = File.Exists(Path.Combine(e.Lively, "LivelyInfo.json")) ? e.Lively : Directory.EnumerateFiles(e.Lively, "*.mp4").FirstOrDefault() ?? e.Lively;
            Lively(lively, "setwp", "--file", clip);
            return;
        }
        // Lively draws over the Windows wallpaper, so it has to step aside for a still picture.
        if (lively != null && Process.GetProcessesByName("Lively").Length > 0) Lively(lively, "closewp", "--monitor", "-1");
        if (!SystemParametersInfo(0x14, 0, file, 1 | 2)) throw new InvalidOperationException("Windows didn't accept that wallpaper (error " + Marshal.GetLastWin32Error() + ")");
    }

    /// <summary>Puts a saved wallpaper on the desktop.</summary>
    public static object Use(string key)
    {
        lock (Gate)
        {
            var e = Load().FirstOrDefault(x => x.Id == key) ?? throw new InvalidOperationException("That wallpaper isn't saved any more");
            // Whatever is up now is saved first, so you can always go back to it.
            try { Now(true); } catch (Exception x) { Program.Log("Wallpaper: " + x.Message); }
            Apply(e);
        }
        return Current();
    }

    /// <summary>Saves a picture from this PC (without putting it on the desktop). Null if you cancelled.</summary>
    public static string? Add()
    {
        var d = new Microsoft.Win32.OpenFileDialog { Title = "Add a wallpaper", Filter = "Pictures|*.jpg;*.jpeg;*.png;*.bmp;*.webp" };
        if (d.ShowDialog() != true) return null;
        return AddFile(d.FileName);
    }

    public static string AddFile(string file) => Added(() => Keep(file, Path.GetFileNameWithoutExtension(file), "", true));

    public static string AddBytes(byte[] data, string name)
    {
        if (data.Length > MaxBytes) throw new InvalidOperationException("That picture is too big (80 MB at most)");
        return Added(() => KeepBytes(data, name, "", true));
    }

    /// <summary>Files dropped on the window, in order. A file without a path (dragged from a browser) comes back empty, for the page to send itself.</summary>
    public static object AddFiles(List<string> paths) => paths.Select(p =>
    {
        if (p.Length == 0 || !File.Exists(p)) return new { key = "", error = "" };
        try { return new { key = AddFile(p), error = "" }; }
        catch (Exception e) { Program.Log("Dropped wallpaper: " + e.Message); return new { key = "", error = e.Message }; }
    }).ToList();

    /// <summary>Saves a picture from one of the sites the app already shows pictures from.</summary>
    public static async System.Threading.Tasks.Task<string> AddWeb(string url, string name)
    {
        if (!ImageCache.Allowed(url)) throw new InvalidOperationException("That picture isn't from a site Rook uses");
        var got = await ImageCache.Get(url) ?? throw new InvalidOperationException("Couldn't download that picture");
        return await System.Threading.Tasks.Task.Run(() => AddBytes(got.data, name));
    }

    public static object Edit(string key, string? name, bool? fav, string? folder = null)
    {
        lock (Gate)
        {
            var e = Load().FirstOrDefault(x => x.Id == key) ?? throw new InvalidOperationException("That wallpaper isn't saved any more");
            if (!string.IsNullOrWhiteSpace(name)) e.Name = name.Trim()[..Math.Min(80, name.Trim().Length)];
            if (fav is { } f) e.Fav = f;
            if (folder != null)
            {
                string target = FolderName(folder);
                e.Folder = Folders().FirstOrDefault(n => n.Equals(target, StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidOperationException("That folder no longer exists");
            }
            Save();
        }
        return Current();
    }

    private static string Added(Func<Entry> keep)
    {
        lock (Gate)
        {
            try
            {
                var e = keep();
                e.Seen = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                Save();
                return e.Id;
            }
            catch (Exception x) when (x is NotSupportedException or FileFormatException or ArgumentException) { throw new InvalidOperationException("Windows can't open that picture"); }
        }
    }

    /// <summary>Takes a wallpaper out of the history. Arcade's copy goes to the Recycle Bin; your own file is untouched.</summary>
    public static object Forget(string key)
    {
        lock (Gate)
        {
            var all = Load();
            var e = all.FirstOrDefault(x => x.Id == key);
            if (e != null)
            {
                bool showing = last.entry?.Id == key;
                // The desktop may be using Arcade's own copy; deleting that would lose the wallpaper at the next sign-in.
                if (showing && last.stamp.StartsWith(PathOf(e) + "|", StringComparison.OrdinalIgnoreCase)) throw new InvalidOperationException("It's on your desktop now. Switch to another one first");
                Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile(PathOf(e), Microsoft.VisualBasic.FileIO.UIOption.OnlyErrorDialogs, Microsoft.VisualBasic.FileIO.RecycleOption.SendToRecycleBin);
                try { File.Delete(ThumbOf(e)); } catch { }
                all.Remove(e);
                if (showing) removed = last.stamp;
                Save();
            }
        }
        return Current();
    }
}
