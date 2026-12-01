using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>Installing and uninstalling, for this Windows account only (so no admin prompt). The installer is this same program.</summary>
public static class Install
{
    /// <summary>Tests: a folder that stands in for everywhere the installer writes.</summary>
    public static string? Test { get; } = Environment.GetEnvironmentVariable("ROOK_TEST") is { Length: > 3 } t ? t : null;

    public static string Dir => Path.Combine(Test ?? Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "Rook");
    public static string Exe => Path.Combine(Dir, "Rook.exe");
    private static string MenuLink => Path.Combine(Test != null ? Path.Combine(Test, "Menu") : Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Rook.lnk");
    private static string DesktopLink => Path.Combine(Test != null ? Path.Combine(Test, "Desktop") : Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "Rook.lnk");
    private static string Key => @"Software\Microsoft\Windows\CurrentVersion\Uninstall\Rook" + (Test != null ? "Test" : "");
    public static bool IsInstalledCopy => string.Equals(Environment.ProcessPath, Exe, StringComparison.OrdinalIgnoreCase);
    public static bool Existing => File.Exists(Exe);

    /// <summary>Copies this program into place. A copy that's running is moved aside rather than closed.</summary>
    public static async Task Run(bool desktop, bool startup, Action<double, string> progress)
    {
        Directory.CreateDirectory(Dir);
        string next = Exe + ".new", old = Exe + ".old";
        progress(0, "Copying Rook");
        long total = new FileInfo(Environment.ProcessPath!).Length, done = 0;
        using (var src = new FileStream(Environment.ProcessPath!, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
        using (var dst = File.Create(next))
        {
            var buf = new byte[1 << 20];
            for (int n; (n = await src.ReadAsync(buf)) > 0;) { await dst.WriteAsync(buf.AsMemory(0, n)); done += n; progress(.85 * done / total, "Copying Rook"); await Task.Delay(8); }
        }
        if (File.Exists(Exe))
        {
            if (File.Exists(old)) File.Delete(old);
            File.Move(Exe, old);
        }
        try { File.Move(next, Exe); }
        catch { if (File.Exists(old)) File.Move(old, Exe); throw; }
        progress(.9, "Adding it to your Start menu");
        Link(MenuLink);
        if (desktop) Link(DesktopLink);
        if (startup != Startup.On || startup) Startup.Set(startup, Exe);
        progress(.96, "Finishing up");
        WriteUninstallEntry(Updater.Current);
        await Task.Delay(250);
        progress(1, "Done");
    }

    private static void Link(string file)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(file)!);
        dynamic shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell")!)!;
        dynamic lnk = shell.CreateShortcut(file);
        lnk.TargetPath = Exe;
        lnk.WorkingDirectory = Dir;
        lnk.Description = "Rook: 1 for all";
        lnk.IconLocation = Exe + ",0";
        lnk.Save();
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(lnk);
        System.Runtime.InteropServices.Marshal.FinalReleaseComObject(shell);
    }

    /// <summary>The entry in Settings &gt; Apps.</summary>
    public static void WriteUninstallEntry(Version v)
    {
        using var k = Registry.CurrentUser.CreateSubKey(Key);
        k.SetValue("DisplayName", "Rook");
        k.SetValue("DisplayVersion", v.ToString(3));
        k.SetValue("DisplayIcon", Exe + ",0");
        k.SetValue("Publisher", "Rook");
        k.SetValue("InstallLocation", Dir);
        k.SetValue("UninstallString", "\"" + Exe + "\" --uninstall");
        k.SetValue("NoModify", 1, RegistryValueKind.DWord);
        k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
        if (File.Exists(Exe)) k.SetValue("EstimatedSize", (int)(new FileInfo(Exe).Length / 1024), RegistryValueKind.DWord);
        if (Updater.Repo.Length > 0) k.SetValue("URLInfoAbout", "https://github.com/" + Updater.Repo);
    }

    private delegate bool Each(IntPtr h, IntPtr l);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool EnumWindows(Each each, IntPtr l);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
    [System.Runtime.InteropServices.DllImport("user32.dll")] private static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);

    /// <summary>Asks a running installed copy to close. False when it's still open after a few seconds.</summary>
    public static async Task<bool> CloseRunning()
    {
        for (int i = 0; i < 24; i++)
        {
            var open = Process.GetProcessesByName("Rook").Where(p => { try { return p.Id != Environment.ProcessId && string.Equals(p.MainModule?.FileName, Exe, StringComparison.OrdinalIgnoreCase); } catch { return false; } }).ToList();
            if (open.Count == 0) return true;
            if (i == 0) EnumWindows((h, _) => { GetWindowThreadProcessId(h, out uint pid); if (IsWindowVisible(h) && open.Any(p => p.Id == pid)) PostMessage(h, 0x10, IntPtr.Zero, IntPtr.Zero); return true; }, IntPtr.Zero);
            if (i == 20) foreach (var p in open) try { p.Kill(); } catch { }
            await Task.Delay(250);
        }
        return false;
    }

    /// <summary>Takes away what the installer added. Settings and wallpapers stay unless asked. Returns a note, or "".</summary>
    public static async Task<string> Remove(bool data, Action<double, string> progress)
    {
        string note = "";
        progress(.1, "Closing Rook");
        if (!await CloseRunning()) throw new InvalidOperationException("Rook is still open. Close it and try again.");
        progress(.35, "Removing shortcuts");
        foreach (var f in new[] { MenuLink, DesktopLink }) if (File.Exists(f)) File.Delete(f);
        if (data)
        {
            progress(.55, "Deleting your settings");
            // The wallpaper on the desktop may be Rook's own copy; deleting that would leave the desktop blank.
            string wall = Registry.CurrentUser.OpenSubKey(@"Control Panel\Desktop")?.GetValue("WallPaper")?.ToString() ?? "";
            string walls = Path.Combine(Program.Root, "wallpapers") + Path.DirectorySeparatorChar;
            bool keepWalls = wall.StartsWith(walls, StringComparison.OrdinalIgnoreCase);
            if (Directory.Exists(Program.Root))
                foreach (var e in Directory.EnumerateFileSystemEntries(Program.Root).ToList())
                {
                    if (keepWalls && Path.GetFileName(e).Equals("wallpapers", StringComparison.OrdinalIgnoreCase)) { note = "Your wallpapers were kept, because one of them is on your desktop."; continue; }
                    try { if (Directory.Exists(e)) Directory.Delete(e, true); else File.Delete(e); }
                    catch (Exception x) { Program.Log("Uninstall: " + x.Message); note = "A few files were in use and were left in " + Program.Root; }
                }
            try { if (Directory.Exists(Program.Root) && !Directory.EnumerateFileSystemEntries(Program.Root).Any()) Directory.Delete(Program.Root); } catch { }
        }
        progress(.8, "Removing Rook");
        Startup.RemoveInstalled();
        Registry.CurrentUser.DeleteSubKeyTree(Key, false);
        foreach (var f in new[] { Exe + ".old", Exe + ".new", Exe + ".bad" }) try { if (File.Exists(f)) File.Delete(f); } catch { }
        progress(1, "Done");
        return note;
    }

    /// <summary>A program can't delete itself while it runs, so this happens just after it closes.</summary>
    public static void DeleteSelfAfterExit()
    {
        if (!IsInstalledCopy) return;
        Process.Start(new ProcessStartInfo("cmd.exe", $"/d /c for /l %i in (1,1,15) do (ping -n 2 127.0.0.1 >nul & del /q \"{Exe}\" 2>nul & if not exist \"{Exe}\" (rd \"{Dir}\" 2>nul & exit))") { CreateNoWindow = true, UseShellExecute = false, WorkingDirectory = Path.GetTempPath() });
    }
}
