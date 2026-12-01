using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Shell;
using System.Windows.Threading;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.Wpf;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>
/// Rook: a game launcher. The store side shows Steam's public catalogue (art, details, charts) and
/// CheapShark's deals; the library is the games installed on this PC (Steam, Epic, or any game you add),
/// launched through their own launchers. It never downloads games itself.
/// </summary>
public static class Program
{
    /// <summary>Where settings live. The app's earlier name is kept for anyone who already has data there.</summary>
    public static readonly string Root = FindRoot();
    private static string FindRoot()
    {
        if (Install.Test != null) return Path.Combine(Install.Test, "Data", "Rook");
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), old = Path.Combine(appData, "Amethyst Arcade");
        return Directory.Exists(old) ? old : Path.Combine(appData, "Rook");
    }

    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int how);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);

    [STAThread]
    public static void Main(string[] args)
    {
        // The installer is this same program under another name.
        bool uninstall = args.Contains("--uninstall");
        if (uninstall || args.Contains("--setup") || Path.GetFileNameWithoutExtension(Environment.ProcessPath ?? "").Contains("Setup", StringComparison.OrdinalIgnoreCase))
        {
            var setupApp = new Application();
            setupApp.DispatcherUnhandledException += (_, e) => { Log("Setup: " + e.Exception); e.Handled = true; };
            var setup = new SetupWindow(uninstall);
            int st = Install.Test != null ? Array.IndexOf(args, "--setup-test") : -1;
            if (st >= 0) { setup.WindowStartupLocation = WindowStartupLocation.Manual; setup.Left = -20000; setup.ShowInTaskbar = false; setup.Loaded += async (_, _) => await setup.TestRun(args[st + 1], args[st + 2]); }
            setupApp.Run(setup);
            return;
        }
        // After an update the new copy waits for the old one to close.
        int after = Array.IndexOf(args, "--after");
        if (after >= 0)
        {
            try { System.Diagnostics.Process.GetProcessById(int.Parse(args[after + 1])).WaitForExit(15000); } catch { }
            args = args.Where((_, i) => i != after && i != after + 1).ToArray();
        }
        bool atStartup = args.Contains("--startup");
        args = args.Where(a => a != "--startup").ToArray();
        if (Updater.RolledBack()) return;
        using var single = new System.Threading.Mutex(true, Install.Test != null || args.Any(a => a.StartsWith("--")) ? "Local\\AmethystArcade.Test." + Environment.ProcessId : "Local\\AmethystArcade", out bool first);
        if (!first)
        {
            if (atStartup) return;
            // Already open: bring that window forward instead of doing nothing.
            foreach (var p in System.Diagnostics.Process.GetProcessesByName("Rook")) if (p.Id != Environment.ProcessId && p.MainWindowHandle != IntPtr.Zero) { if (IsIconic(p.MainWindowHandle)) ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); }
            return;
        }
        var app = new Application { ShutdownMode = ShutdownMode.OnMainWindowClose };
        app.DispatcherUnhandledException += (_, e) => { Log("Unhandled: " + e.Exception); e.Handled = true; };
        int deskTest = Array.IndexOf(args, "--desk-test");
        if (deskTest >= 0)
        {
            // Test mode: make a shortcut with this name, target and picture, report, then quit.
            app.Startup += async (_, _) =>
            {
                try { Log("Desk test: " + JsonSerializer.Serialize(await DesktopShortcuts.Add(args[deskTest + 1], args[deskTest + 2], args[deskTest + 3], args.Contains("--fit"), args.Contains("--stand-in") ? args[Array.IndexOf(args, "--stand-in") + 1] : null, args.Contains("--blank") ? "blank" : "running", args.Contains("--discord") ? new Stubs.DiscordInfo(args[Array.IndexOf(args, "--discord") + 1], new System.Text.Json.Nodes.JsonObject { ["name"] = args[deskTest + 1], ["state"] = args.Contains("--state") ? args[Array.IndexOf(args, "--state") + 1] : "", ["image"] = args[deskTest + 3] }, true) : null))); }
                catch (Exception e) { Log("Desk test failed: " + e.Message); }
                app.Shutdown();
            };
            app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
            app.Run();
            return;
        }
        int iconTest = Array.IndexOf(args, "--icon-test"), stubTest = Array.IndexOf(args, "--stub-test");
        if (iconTest >= 0 || stubTest >= 0)
        {
            // Test modes: --icon-test <picture url> <out.ico> [--fit]   |   --stub-test <activity.json>
            app.Startup += async (_, _) =>
            {
                try
                {
                    if (iconTest >= 0) { await File.WriteAllBytesAsync(args[iconTest + 2], await DesktopShortcuts.IconFor(args[iconTest + 1], args.Contains("--fit"))); Log("Icon test: ok"); }
                    else
                    {
                        var opts = JsonNode.Parse(File.ReadAllText(args[stubTest + 1]));
                        string exe = await Task.Run(() => Stubs.Build("zz-stub-test", "IDA Pro", "ida64.exe", "running", null, new Stubs.DiscordInfo("1562905735514423507", opts, false)));
                        Log("Stub test: built " + exe + " | " + Activity.Build(opts, 1700000000).ToJsonString());
                    }
                }
                catch (Exception e) { Log("Test failed: " + e); }
                app.Shutdown();
            };
            app.ShutdownMode = ShutdownMode.OnExplicitShutdown;
            app.Run();
            return;
        }
        int shots = Array.IndexOf(args, "--shots");
        var main = new MainWindow(shots >= 0 ? args[shots + 1] : null);
        // Opened by Windows: waits in the taskbar instead of covering the screen.
        if (atStartup) { main.WindowState = WindowState.Minimized; main.ShowActivated = false; }
        app.Run(main);
    }

    public static void Log(string line)
    {
        try
        {
            Directory.CreateDirectory(Root);
            File.AppendAllText(Path.Combine(Root, "log.txt"), DateTime.Now.ToString("HH:mm:ss ") + line + Environment.NewLine);
        }
        catch
        {
        }
    }
}

public sealed class MainWindow : Window
{
    private readonly WebView2 web = new();
    private readonly string? shotsDir;
    private double zoom = 1;
    private readonly DispatcherTimer statsTimer = new() { Interval = TimeSpan.FromSeconds(2) };

    public MainWindow(string? shotsDir)
    {
        this.shotsDir = shotsDir;
        Title = "Rook";
        Width = 1440;
        Height = 880;
        // --zoom 1.2: a test window drawn at a higher resolution with the same layout (for sharper demo footage).
        var za = Environment.GetCommandLineArgs();
        int zi = Array.IndexOf(za, "--zoom");
        if (shotsDir != null && zi >= 0 && double.TryParse(za[zi + 1], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out double z)) { zoom = z; Width = 1440 * z; Height = 880 * z; MaxWidth = MaxHeight = double.PositiveInfinity; }
        MinWidth = 1080;
        MinHeight = 660;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        if (shotsDir != null || Install.Test != null)
        {
            // Test runs happen off screen so nothing can click them mid-test.
            WindowStartupLocation = WindowStartupLocation.Manual;
            Left = -20000;
            Top = 0;
            ShowInTaskbar = false;
        }
        Background = new SolidColorBrush(Color.FromRgb(0x0A, 0x0A, 0x0A));
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.CanResize;
        WindowChrome.SetWindowChrome(this, new WindowChrome { CaptionHeight = 0, ResizeBorderThickness = new Thickness(6), GlassFrameThickness = new Thickness(0), CornerRadius = new CornerRadius(8) });
        try { Icon = System.Windows.Media.Imaging.BitmapFrame.Create(new Uri("pack://application:,,,/Rook;component/amethyst.ico")); } catch { }
        web.DefaultBackgroundColor = System.Drawing.Color.FromArgb(0x0A, 0x0A, 0x0A);
        Content = web;
        SourceInitialized += (_, _) =>
        {
            int dark = 1, round = 2;
            var h = new WindowInteropHelper(this).Handle;
            DwmSetWindowAttribute(h, 20, ref dark, 4);
            DwmSetWindowAttribute(h, 33, ref round, 4);
        };
        StateChanged += (_, _) => Padding = WindowState == WindowState.Maximized ? new Thickness(7) : new Thickness(0);
        Loaded += async (_, _) => await Start();
        Closed += (_, _) => { statsTimer.Stop(); DiscordPresence.Clear(); System.Threading.Thread.Sleep(300); };
    }

    [DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("user32.dll")] private static extern bool ReleaseCapture();
    [DllImport("user32.dll")] private static extern IntPtr SendMessage(IntPtr hwnd, int msg, IntPtr w, IntPtr l);

    private async Task Start()
    {
        try
        {
            string site = Path.Combine(Program.Root, "web");
            Unpack(site);
            // Trailers start with sound, like on Steam.
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.Root, shotsDir != null ? "webview-test" : "webview"), new CoreWebView2EnvironmentOptions("--autoplay-policy=no-user-gesture-required"));
            await web.EnsureCoreWebView2Async(env);
            if (zoom != 1) web.ZoomFactor = zoom;
            var core = web.CoreWebView2;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = shotsDir != null;
            core.Settings.IsZoomControlEnabled = false;
            // A trailer in full screen fills the whole window.
            var before = WindowState;
            core.ContainsFullScreenElementChanged += (_, _) =>
            {
                if (core.ContainsFullScreenElement) { before = fullscreen ? WindowState.Normal : WindowState.Minimized; SetFullscreen(true); }
                else if (before == WindowState.Minimized) SetFullscreen(false);
            };
            core.WebMessageReceived += (_, e) =>
            {
                // Files dropped on the page arrive alongside the message, with their real paths.
                var files = new List<string>();
                if (e.AdditionalObjects != null) foreach (var o in e.AdditionalObjects) files.Add(o is CoreWebView2File f ? f.Path ?? "" : "");
                _ = OnMessage(e.WebMessageAsJson, files);
            };
            core.NewWindowRequested += (_, e) => { e.Handled = true; Bridge.OpenUrl(e.Uri); };
            // The app serves its own page: the files in the web folder, and pictures from the on-disk image cache
            // (https://arcade.amethyst.local/img?u=...). One handler for both, so nothing else can get in the way.
            core.AddWebResourceRequestedFilter("https://arcade.amethyst.local/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += async (_, e) =>
            {
                var deferral = e.GetDeferral();
                try
                {
                    var uri = new Uri(e.Request.Uri);
                    if (uri.AbsolutePath == "/img")
                    {
                        string url = System.Web.HttpUtility.ParseQueryString(uri.Query)["u"] ?? "";
                        var got = ImageCache.Allowed(url) ? await ImageCache.Get(url) : null;
                        e.Response = got is { } g
                            ? env.CreateWebResourceResponse(new MemoryStream(g.data), 200, "OK", $"Content-Type: {g.type}\r\nCache-Control: public, max-age=31536000, immutable")
                            : env.CreateWebResourceResponse(null, 404, "Not Found", "");
                    }
                    else if (uri.AbsolutePath == "/wallpaper")
                    {
                        var wq = System.Web.HttpUtility.ParseQueryString(uri.Query);
                        var jpg = await Task.Run(() => Wallpapers.Jpeg(wq["v"] ?? "", wq["t"] == "1"));
                        e.Response = jpg != null
                            ? env.CreateWebResourceResponse(new MemoryStream(jpg), 200, "OK", "Content-Type: image/jpeg\r\nCache-Control: no-cache")
                            : env.CreateWebResourceResponse(null, 404, "Not Found", "");
                    }
                    else
                    {
                        string rel = Uri.UnescapeDataString(uri.AbsolutePath.TrimStart('/'));
                        if (rel.Length == 0) rel = "index.html";
                        string file = Path.GetFullPath(Path.Combine(site, rel));
                        if (file.StartsWith(Path.GetFullPath(site), StringComparison.OrdinalIgnoreCase) && File.Exists(file))
                        {
                            string type = Path.GetExtension(file).ToLowerInvariant() switch
                            {
                                ".html" => "text/html; charset=utf-8", ".js" => "text/javascript; charset=utf-8", ".css" => "text/css; charset=utf-8",
                                ".ttf" => "font/ttf", ".otf" => "font/otf", ".png" => "image/png", ".txt" => "text/plain; charset=utf-8", ".svg" => "image/svg+xml", _ => "application/octet-stream",
                            };
                            e.Response = env.CreateWebResourceResponse(new MemoryStream(await File.ReadAllBytesAsync(file)), 200, "OK", $"Content-Type: {type}\r\nCache-Control: no-cache");
                        }
                        else
                        {
                            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
                        }
                    }
                }
                catch (Exception ex)
                {
                    Program.Log("Image proxy: " + ex.Message);
                }
                finally
                {
                    deferral.Complete();
                }
            };
            var loaded = new TaskCompletionSource();
            core.NavigationCompleted += (_, _) => loaded.TrySetResult();
            var navArgs = Environment.GetCommandLineArgs();
            int pq = Array.IndexOf(navArgs, "--page-query");
            // --page-query "song=...&artist=..." passes showcase options to the page.
            core.Navigate("https://arcade.amethyst.local/index.html?" + (navArgs.Contains("--demo") ? "demo=1&" : "") + (pq >= 0 ? navArgs[pq + 1] : ""));
            await loaded.Task;
            Updater.Opened();
            Updater.Changed += () => Dispatcher.BeginInvoke(() => Post(new { type = "update", data = Updater.Info }));
            statsTimer.Tick += async (_, _) => Post(new { type = "stats", data = await Stats.Sample() });
            statsTimer.Start();
            if (shotsDir != null) await Shots(shotsDir);
        }
        catch (Exception e)
        {
            Program.Log("Start: " + e);
            MessageBox.Show("Rook needs the Microsoft Edge WebView2 Runtime (built into Windows 11).\n\n" + e.Message, "Rook");
        }
    }

    /// <summary>Writes the page (built into the exe) to disk, plus Product Sans when this PC has a copy.</summary>
    private static void Unpack(string site)
    {
        var asm = typeof(MainWindow).Assembly;
        foreach (var name in asm.GetManifestResourceNames().Where(n => n.StartsWith("web/")))
        {
            string target = Path.Combine(site, name[4..].Replace('/', Path.DirectorySeparatorChar));
            Directory.CreateDirectory(Path.GetDirectoryName(target)!);
            using var src = asm.GetManifestResourceStream(name)!;
            using var dst = File.Create(target);
            src.CopyTo(dst);
        }
        string fontDest = Path.Combine(site, "fonts", "ProductSans.ttf");
        string? sans = FindProductSans();
        try
        {
            if (sans != null) File.Copy(sans, fontDest, true);
            else if (File.Exists(fontDest)) File.Delete(fontDest);
        }
        catch (Exception e)
        {
            Program.Log("Font: " + e.Message);
        }
    }

    private static string? FindProductSans()
    {
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        var dirs = new List<string>
        {
            Path.Combine(Program.Root, "fonts"),
            Path.Combine(appData, "Amethyst Desktop", "fonts"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Windows", "Fonts"),
            Environment.GetFolderPath(Environment.SpecialFolder.Fonts),
        };
        string modrinth = Path.Combine(appData, "ModrinthApp", "profiles");
        if (Directory.Exists(modrinth)) dirs.AddRange(Directory.GetDirectories(modrinth).Select(p => Path.Combine(p, "config", "amethyst", "fonts")));
        foreach (var dir in dirs.Where(Directory.Exists))
        {
            try
            {
                var file = Directory.GetFiles(dir)
                    .Where(f => Path.GetFileName(f).Replace(" ", "").Replace("-", "").Replace("_", "").StartsWith("productsans", StringComparison.OrdinalIgnoreCase) && f.EndsWith(".ttf", StringComparison.OrdinalIgnoreCase))
                    .OrderBy(f => f.Contains("medium", StringComparison.OrdinalIgnoreCase) ? 0 : f.Contains("regular", StringComparison.OrdinalIgnoreCase) ? 1 : 2)
                    .FirstOrDefault();
                if (file != null) return file;
            }
            catch
            {
            }
        }
        return null;
    }

    private object RestartForUpdate()
    {
        if (Updater.Ready.Length == 0) return false;
        Updater.Restart();
        Dispatcher.BeginInvoke(Close);
        return true;
    }

    private void Post(object message)
    {
        try { web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(message)); } catch { }
    }

    /// <summary>The page asks for things by message: {id, cmd, ...}. Each gets one reply with the same id.</summary>
    private async Task OnMessage(string json, List<string> files)
    {
        JsonNode? msg;
        try { msg = JsonNode.Parse(json); } catch { return; }
        if (msg is JsonValue v && v.TryGetValue(out string? simple))
        {
            Window(simple);
            return;
        }
        string id = msg?["id"]?.ToString() ?? "", cmd = msg?["cmd"]?.ToString() ?? "";
        try
        {
            object? data = cmd switch
            {
                "http" => await Bridge.Http(msg!["url"]!.ToString(), (int?)msg["ttl"] ?? 3600),
                "startup" => msg!["on"] is { } son ? Startup.Set(son.GetValue<bool>()) : Startup.On,
                "updateInfo" => Updater.Info,
                "updateCheck" => await Task.Run(Updater.Check),
                "updateRestart" => RestartForUpdate(),
                "library" => await Task.Run(Library.Scan),
                "launch" => Bridge.Launch(msg!["game"]!, (key, minutes) => Dispatcher.Invoke(() => Post(new { type = "session", key, minutes }))),
                "open" => Bridge.OpenUrl(msg!["url"]!.ToString()),
                "folder" => Bridge.OpenFolder(msg!["path"]!.ToString()),
                "pickExe" => PickExe(),
                "desktopAdd" => await DesktopShortcuts.Add(msg!["name"]!.ToString(), msg["target"]!.ToString(), msg["image"]?.ToString(), (bool?)msg["fit"] ?? false, msg["standIn"]?.ToString(), msg["standInMode"]?.ToString() ?? "running",
                    msg["discord"] is JsonObject dj && (dj["clientId"]?.ToString() ?? "").Length > 0
                        ? new Stubs.DiscordInfo(dj["clientId"]!.ToString(), dj["activity"], dj["autoOn"]?.GetValue<bool>() ?? true) : null, msg["tile"]?.ToString()),
                "pickImage" => DesktopShortcuts.PickImage(this),
                "discordTest" => await DiscordCheck.Test(msg!["appId"]!.ToString()),
                "presenceSet" => DiscordPresence.Set(msg!["appId"]!.ToString(), msg["activity"]),
                "presenceClear" => DiscordPresence.Clear(),
                "pcSpecs" => PcSpecs.Read(),
                "music" => await Music.Now(),
                "musicCmd" => await Music.Command(msg!["action"]!.ToString()),
                "downloads" => Downloads.Now(),
                "pickFolder" => GameFolder.Pick(this),
                "presenceStatus" => DiscordPresence.Snapshot(),
                "desktopRemove" => DesktopShortcuts.Remove(msg!["name"]!.ToString()),
                "desktopList" => DesktopShortcuts.List(),
                "installedApps" => await Task.Run(InstalledApps.Names),
                "steamAccount" => await Task.Run(SteamAccount.Read),
                "wallpaper" => await Task.Run(Wallpapers.Current),
                "wallpaperFiles" => await Task.Run(() => Wallpapers.AddFiles(files)),
                "wallpaperBytes" => await Task.Run(() => Wallpapers.AddBytes(Convert.FromBase64String(msg!["data"]!.ToString()), Path.GetFileNameWithoutExtension(msg["name"]!.ToString()))),
                "wallpaperWeb" => await Wallpapers.AddWeb(msg!["url"]!.ToString(), msg["name"]!.ToString()),
                "wallpaperEdit" => await Task.Run(() => Wallpapers.Edit(msg!["wall"]!.ToString(), msg["name"]?.ToString(), msg["fav"]?.GetValue<bool>(), msg["folder"]?.ToString())),
                "wallpaperFolder" => await Task.Run(() => Wallpapers.FolderChange(msg!["action"]!.ToString(), msg["name"]!.ToString(), msg["next"]?.ToString())),
                "wallpaperUse" => await Task.Run(() => Wallpapers.Use(msg!["wall"]!.ToString())),
                "wallpaperForget" => await Task.Run(() => Wallpapers.Forget(msg!["wall"]!.ToString())),
                "wallpaperAdd" => Wallpapers.Fake != null && msg!["test"] != null ? Wallpapers.AddFile(msg["test"]!.ToString()) : Wallpapers.Add(),
                "desktopSetup" => Setups.Desktop(),
                "desktopPlace" => Setups.Place(msg!["items"] as JsonArray),
                "desktopAddClean" => await Setups.AddClean(msg!["name"]!.ToString(), msg["target"]!.ToString(), msg["png"]!.ToString(), msg["standIn"]?.ToString(),
                    msg["discord"] is JsonObject cj && (cj["clientId"]?.ToString() ?? "").Length > 0 ? new Stubs.DiscordInfo(cj["clientId"]!.ToString(), cj["activity"], cj["autoOn"]?.GetValue<bool>() ?? false) : null),
                "desktopRemoveClean" => Setups.RemoveClean(msg!["name"]!.ToString()),
                "lb" => await LeaderboardServer.Send(msg!["method"]?.ToString() ?? "GET", msg["url"]!.ToString(), msg["body"]?.ToString()),
                "clearCache" => Bridge.ClearCache(),
                "clearImages" => ImageCache.Clear(),
                _ => throw new InvalidOperationException("Unknown command " + cmd),
            };
            Post(new { type = "reply", id, ok = true, data });
        }
        catch (Exception e)
        {
            Program.Log($"{cmd}: {e.Message}");
            Post(new { type = "reply", id, ok = false, error = e.Message });
        }
    }

    private void Window(string what)
    {
        switch (what)
        {
            case "drag":
                ReleaseCapture();
                SendMessage(new WindowInteropHelper(this).Handle, 0xA1, new IntPtr(2), IntPtr.Zero);
                break;
            case "minimise":
                WindowState = WindowState.Minimized;
                break;
            case "maximise":
                if (fullscreen) { SetFullscreen(false); break; }
                WindowState = WindowState == WindowState.Maximized ? WindowState.Normal : WindowState.Maximized;
                break;
            case "fullscreen":
                SetFullscreen(!fullscreen);
                break;
            case "fullscreen-off":
                SetFullscreen(false);
                break;
            case "close":
                Close();
                break;
        }
    }

    // F11: the window covers the whole screen, taskbar included, with no frame.
    private bool fullscreen;
    private WindowState beforeFull;
    private Rect boundsBeforeFull;
    private void SetFullscreen(bool on)
    {
        if (on == fullscreen) return;
        var h = new WindowInteropHelper(this).Handle;
        if (on)
        {
            beforeFull = WindowState;
            if (WindowState != WindowState.Normal) WindowState = WindowState.Normal;
            boundsBeforeFull = new Rect(Left, Top, Width, Height);
            var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            GetMonitorInfo(MonitorFromWindow(h, 2), ref mi);
            var toDip = PresentationSource.FromVisual(this)?.CompositionTarget?.TransformFromDevice ?? Matrix.Identity;
            var tl = toDip.Transform(new Point(mi.rcMonitor.Left, mi.rcMonitor.Top));
            var br = toDip.Transform(new Point(mi.rcMonitor.Right, mi.rcMonitor.Bottom));
            fullscreen = true;
            ResizeMode = ResizeMode.NoResize;
            Padding = new Thickness(0);
            int square = 1;
            DwmSetWindowAttribute(h, 33, ref square, 4);
            Left = tl.X; Top = tl.Y; Width = br.X - tl.X; Height = br.Y - tl.Y;
            Topmost = true;
            Topmost = false;
        }
        else
        {
            fullscreen = false;
            ResizeMode = ResizeMode.CanResize;
            int round = 2;
            DwmSetWindowAttribute(h, 33, ref round, 4);
            Left = boundsBeforeFull.Left; Top = boundsBeforeFull.Top; Width = boundsBeforeFull.Width; Height = boundsBeforeFull.Height;
            if (beforeFull == WindowState.Maximized) WindowState = WindowState.Maximized;
        }
        Post(new { type = "fullscreen", on = fullscreen });
    }
    [StructLayout(LayoutKind.Sequential)] private struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] private struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
    [DllImport("user32.dll")] private static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] private static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);

    private object? PickExe()
    {
        var dlg = new OpenFileDialog { Title = "Choose the game's .exe", Filter = "Games (*.exe)|*.exe", CheckFileExists = true };
        if (dlg.ShowDialog(this) != true) return null;
        string name = Path.GetFileNameWithoutExtension(dlg.FileName);
        try
        {
            var info = FileVersionInfo.GetVersionInfo(dlg.FileName);
            if (!string.IsNullOrWhiteSpace(info.ProductName) && info.ProductName.Length < 60) name = info.ProductName.Trim();
        }
        catch
        {
        }
        return new { path = dlg.FileName, name };
    }

    /// <summary>Test mode: visits each page and saves pictures of it, then quits. Uses its own browser profile.</summary>
    private async Task Shots(string dir)
    {
        Directory.CreateDirectory(dir);
        var core = web.CoreWebView2;
        await core.ExecuteScriptAsync("localStorage.clear(); location.reload();");
        await Task.Delay(3000);
        var pages = new (string name, string script, int wait)[]
        {
            ("home", "App.go('home')", 9000),
            ("home_mid", "document.querySelector('#page').scrollTop = 520", 1500),
            ("store", "App.go('store')", 9000),
            ("store_mid", "document.querySelector('#newGrid')?.scrollIntoView()", 2000),
            ("ps5", "App.platform('ps5')", 9000),
            ("ps2", "App.platform('ps2')", 9000),
            ("gamepass", "App.platform('gamepass')", 9000),
            ("cgame", "document.querySelector('#conGrid [data-act]')?.click()", 6000),
            ("apps", "App.go('apps')", 4000),
            ("ida", "App.appInfo('IDA Pro')", 4000),
            ("detail", "App.openApp(1091500)", 7000),
            ("library", "App.go('library')", 6000),
            ("player", "App.openApp(1091500); setTimeout(() => { const m = document.querySelector('#media'); const v = m && m.querySelector('video'); window.__errors.push('player: ' + (m ? m.className : 'none') + ' video=' + !!v + (v ? ' paused=' + v.paused + ' muted=' + v.muted + ' vol=' + v.volume + ' t=' + v.currentTime.toFixed(1) : '')); }, 9000)", 10000),
            ("playerbar", "document.querySelector('#media').dispatchEvent(new MouseEvent('mousemove')); document.querySelector('#media').scrollIntoView({block:'center'})", 900),
            ("deals2", "App.go('deals'); setTimeout(() => window.__errors.push('deals: ' + document.querySelectorAll('#deals .cover').length + ' wish ' + document.querySelectorAll('#dealWish .cover').length + ' free ' + document.querySelectorAll('#dealFree .cover').length), 14000)", 15000),
            ("x360", "window.__t0 = Date.now(); App.platform('x360'); (function w() { if (document.querySelector('#conGrid .cover')) window.__errors.push('x360 ms ' + (Date.now() - window.__t0)); else setTimeout(w, 100); })()", 9000),
            ("ps4mc", "App.platform('ps4'); setTimeout(() => { const c = [...document.querySelectorAll('#conGrid .cover')].find(b => /Minecraft/.test(b.textContent)); window.__errors.push('minecraft: ' + (c ? (c.querySelector('img') ? 'img' : 'no img') : 'not listed')); if (c) c.scrollIntoView({block:'center'}); }, 12000)", 13000),
            ("apps2", "App.go('apps'); setTimeout(() => document.querySelectorAll('.seg button[data-act=appcat]')[2].click(), 1500)", 5000),
            ("gtahero", "App.go('cgame', 'wiki:Grand Theft Auto VI')", 9000),
            ("palette", "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true })); setTimeout(() => { const i = document.querySelector('#palQ'); i.value = 'ad'; i.dispatchEvent(new Event('input')); }, 300)", 2500),
            ("libtools", "document.querySelector('#modal') && (document.querySelector('#modal').hidden = true); App.go('library'); setTimeout(() => document.querySelector('[data-act=stats]') && document.querySelector('[data-act=stats]').click(), 6000)", 7500),
            ("surprise", "document.querySelector('[data-act=close]') && document.querySelector('[data-act=close]').click(); setTimeout(() => document.querySelector('[data-act=surprise]') && document.querySelector('[data-act=surprise]').click(), 300)", 5000),
            ("home2", "document.querySelector('[data-act=close]') && document.querySelector('[data-act=close]').click(); App.go('home'); setTimeout(() => document.querySelector('#page').scrollTop = 900, 8000)", 9500),
            ("settings2", "App.go('settings')", 3000),
            ("ds", "App.go('setups')", 14000),
            ("ds_re", "document.querySelector('[data-act=dspreset][data-v=re]').click()", 6000),
            ("ds_cosy", "document.querySelector('[data-act=dspreset][data-v=cosy]').click(); setTimeout(() => window.__errors.push('plan: ' + document.querySelectorAll('.ds-ic.new').length + ' new, ' + document.querySelectorAll('.ds-ic.old').length + ' existing, wall=' + !!document.querySelector('.ds-wall')), 9000)", 10000),
            ("ds_shuffle", "document.querySelector('[data-act=dsshuffle]').click()", 9000),
            ("ds_sides", "[...document.querySelectorAll('[data-act=dsset][data-f=layout]')][1].click()", 2500),
            ("ds_icons", "document.querySelector('[data-act=dspreset][data-v=dev]').click(); setTimeout(async () => { const imgs = [...document.querySelectorAll('.ds-png')]; window.__icons = imgs.map(i => i.src).filter(Boolean); window.__errors.push('rendered ' + window.__icons.length + ' of ' + imgs.length); const w = window.open ? null : null; document.body.insertAdjacentHTML('beforeend', '<div id=iconsheet style=\"position:fixed;inset:60px 40px auto 40px;z-index:99;display:flex;flex-wrap:wrap;gap:18px;padding:20px;background:#34305e;border-radius:12px\">' + window.__icons.map(s => '<img src=\"' + s + '\" style=\"width:96px;height:96px\">').join('') + '</div>'); }, 12000)", 13000),
            ("pe_ago", "App.appInfo('IDA Pro'); setTimeout(() => { document.querySelector('[data-act=presence]').click(); setTimeout(() => { const a = document.querySelector('[data-pe=ago]'); a.value = '40'; a.dispatchEvent(new Event('input', { bubbles: true })); }, 600); }, 2500)", 5000),
            ("pe_sheet", "App.appInfo('IDA Pro'); setTimeout(() => document.querySelector('[data-act=presence]').click(), 2500)", 4000),
            ("pe_edit", "[...document.querySelectorAll('[data-act=pe][data-f=type]')][2].click(); setTimeout(() => { document.querySelector('[data-act=peparty]').click(); setTimeout(() => { const c = document.querySelector('[data-pe=partyCur]'); c.value = '2'; c.dispatchEvent(new Event('input', { bubbles: true })); const m = document.querySelector('[data-pe=partyMax]'); m.value = '5'; m.dispatchEvent(new Event('input', { bubbles: true })); }, 300); }, 300)", 1500),
            ("pe_live", "document.querySelector('[data-act=presencego]').click(); setTimeout(() => window.__errors.push('pill: ' + document.querySelector('#presencePill').textContent), 6000)", 6800),
            ("pe_stop", "document.querySelector('#presencePill button')?.click()", 1500),
            ("pe_pick", "App.appInfo('IDA Pro'); setTimeout(() => { document.querySelector('[data-act=desk]').click(); setTimeout(() => [...document.querySelectorAll('[data-act=pickstand]')][1].click(), 600); }, 2500)", 5000),
            ("pe_pickedit", "document.querySelector('[data-act=pickdedit]').click()", 1500),
            ("home3", "App.go('home'); setTimeout(() => { document.querySelector('#page').scrollTop = 900; const sc = document.querySelector('#hs'); const last = sc && [...sc.children].pop(); window.__errors.push('row: ' + (sc ? sc.clientWidth + ' wide, card ' + sc.children[0].getBoundingClientRect().width.toFixed(1) : 'none')); }, 8000)", 9000),
            ("switchgame", "App.platform('switch'); setTimeout(() => document.querySelector('[data-act=conmode][data-v=all]').click(), 1500); setTimeout(() => { const c = document.querySelectorAll('#conGrid .cover')[2]; window.__errors.push('first covers: ' + document.querySelectorAll('#conGrid .cover img').length); c && c.click(); }, 20000); setTimeout(() => window.__errors.push('cgame: ' + ((document.querySelector('.d-info h1') || {}).textContent || 'none') + ' / about ' + ((document.querySelector('.cols .box p') || {}).textContent || '').slice(0, 40)), 30000)", 31000),
            ("account2", "App.go('account'); setTimeout(() => window.__errors.push('acct tabs: ' + [...document.querySelectorAll('.acct-tabs button')].map(b => b.dataset.v).join(',')), 6000)", 7000),
            ("snow", "App.state.settings.seasonPreview = 'christmas'; App.go('home'); window.dispatchEvent(new Event('seasontest')); setTimeout(() => App.seedSnow(), 3000)", 6000),
            ("snowclean", "for (let i = 0; i < 12; i++) window.dispatchEvent(new MouseEvent('mousedown', { clientX: 20 + i * 3, clientY: window.innerHeight - 40, buttons: 1 }))", 1500),
            ("apps3", "App.go('apps')", 5000),
            ("apps3cat", "document.querySelector('.ax-cat[data-v=Creative]').click()", 2500),
            ("fps", "App.openApp(1091500); setTimeout(() => { const c = document.querySelector('.canrun'); if (c) c.scrollIntoView({block:'center'}); window.__errors.push('fps: ' + [...document.querySelectorAll('.fps-chip')].map(x => x.innerText.split(String.fromCharCode(10)).join(' ')).join(' | ')); }, 9000)", 10000),
            ("allps5", "App.platform('ps5'); setTimeout(() => document.querySelector('[data-act=conmode][data-v=all]').click(), 1500); setTimeout(() => window.__errors.push('all ps5: ' + (document.querySelector('#conHead .sub') || {}).textContent), 30000)", 31000),
            ("switch", "App.platform('switch')", 12000),
            ("switchall", "App.platform('switch'); setTimeout(() => document.querySelector('[data-act=conmode][data-v=all]').click(), 1500); setTimeout(() => window.__errors.push('all switch: ' + (document.querySelector('#conHead .sub') || document.querySelector('#conHead .empty') || {}).textContent), 45000)", 46000),
            ("account", "App.go('account')", 9000),
            ("friends", "document.querySelector('[data-act=accttab][data-v=friends]').click(); setTimeout(() => window.__errors.push('friends: ' + (document.querySelector('#frOnline') || {}).textContent + ' / ' + document.querySelectorAll('.fr').length), 14000)", 15000),
            ("rig", "document.querySelector('[data-act=accttab][data-v=rig]').click()", 9000),
            ("board", "document.querySelector('[data-act=accttab][data-v=board]').click()", 3000),
            ("boardglobal", "document.querySelector('[data-act=lbscope][data-v=global]').click()", 2000),
            ("xmas", "App.state.settings.seasonPreview = 'christmas'; App.go('home'); window.dispatchEvent(new Event('seasontest'))", 8000),
            ("halloween", "App.state.settings.seasonPreview = 'halloween'; window.dispatchEvent(new Event('seasontest'))", 2500),
            ("eid", "App.state.settings.seasonPreview = 'eidfitr'; window.dispatchEvent(new Event('seasontest')); setTimeout(() => window.__errors.push('season now: ' + (App.seasonNow ? JSON.stringify(App.seasonNow()) : '?')), 500)", 2500),
            ("mcpage", "App.go('cgame', 'wiki:Minecraft'); setTimeout(() => { const i = document.querySelector('.d-top .cover img'); window.__errors.push('mc cover: ' + (i ? decodeURIComponent(i.src).slice(0, 90) : 'none')); }, 9000)", 10000),
            ("similar", "App.openApp(1091500); setTimeout(() => { const s = document.querySelector('#similar'); s && s.scrollIntoView(); window.__errors.push('similar: ' + (s ? s.querySelectorAll('button.sim').length : 'none')); }, 9000)", 10000),
            ("launchpage", "App.openApp(1782380); setTimeout(() => { const b = document.querySelector('#launchBtn'); window.__errors.push('launch: ' + (b ? b.textContent.trim() + ' themed=' + b.classList.contains('themed') + ' ' + b.style.getPropertyValue('--game') : 'none')); }, 8000)", 9000),
            ("scrollhide", "App.openApp(1091500); setTimeout(() => { const p = document.querySelector('#page'); p.style.scrollBehavior = 'auto'; p.scrollTop = 200; setTimeout(() => { p.scrollTop = 600; setTimeout(() => window.__errors.push('hide-top: ' + document.body.classList.contains('hide-top')), 600); }, 100); }, 7000)", 9000),
            ("appswap", "App.go('apps'); setTimeout(() => { document.querySelectorAll('.seg button[data-act=appcat]')[3].click(); }, 3000)", 3600),
            ("ps5gta", "App.platform('ps5'); setTimeout(() => window.__errors.push('ps5 first: ' + (document.querySelector('#conGrid .cover .title') || {}).textContent), 8000)", 9000),
            ("deals", "App.go('deals')", 7000),
            ("settings", "App.go('settings')", 2500),
            ("island", "App.go('home'); setTimeout(() => { document.querySelector('#stats').dispatchEvent(new MouseEvent('mouseenter')); const t = App.testIsland(); window.__errors.push('island: ' + t.island + ' | music: ' + (t.music ? t.music.title + ' / ' + t.music.artist + ' playing=' + t.music.playing + ' art=' + (t.music.art ? 'yes' : 'no') : 'none') + ' | downloads: ' + t.downloads.length); }, 4000)", 5000),
            ("addgame", "App.testAdd('C:/Games/Need for Speed Most Wanted', [{ path: 'C:/Games/Need for Speed Most Wanted/NFS13.exe', file: 'NFS13.exe', mb: 31.2, product: 'Need for Speed Most Wanted' }, { path: 'C:/Games/Need for Speed Most Wanted/Support/activation.exe', file: 'Support/activation.exe', mb: 2.1, product: '' }], 'Need for Speed Most Wanted')", 6000),
            ("pubg", "App.openApp(578080); setTimeout(() => { const v = document.querySelector('#media video'); window.__errors.push('pubg video: ' + (v ? 'readyState ' + v.readyState + ' paused ' + v.paused + ' time ' + v.currentTime.toFixed(1) : 'none') + ' | thumbs ' + document.querySelectorAll('.thumbs button').length + ' yt ' + document.querySelectorAll('.thumbs .yt').length); }, 9000)", 10000),
            ("cyber", "App.openApp(1091500); setTimeout(() => window.__errors.push('cyberpunk thumbs ' + document.querySelectorAll('.thumbs button').length + ' videos ' + document.querySelectorAll('.thumbs .vid').length + ' yt ' + document.querySelectorAll('.thumbs .yt').length), 7000)", 8000),
            ("canrun", "App.openApp(1091500); setTimeout(() => document.querySelector('.canrun')?.scrollIntoView({ block: 'center' }), 5000)", 7000),
            ("gta6", "App.search('gta 6')", 7000),
            ("gta6page", "document.querySelector('#conGrid [data-act]')?.click()", 6000),
            ("presence", "window.__errors.push('buttons:' + document.querySelectorAll('[data-act=presence]').length); document.querySelector('[data-act=presence]')?.click(); window.__errors.push('sheet open:' + !document.querySelector('#modal').hidden + ' go:' + !!document.querySelector('[data-act=presencego]')); setTimeout(() => { document.querySelector('[data-act=presencego]')?.click(); setTimeout(() => window.__errors.push('pill:' + !document.querySelector('#presencePill').hidden + ' text:' + document.querySelector('#presencePill').textContent + ' island:' + document.querySelector('#islandTitle').textContent + ' / ' + document.querySelector('#islandText').textContent), 1500); }, 600)", 5000),
            ("presence_stop", "window.__errors.push('before stop:' + document.querySelector('#presencePill').textContent); document.querySelector('#presencePill button')?.click()", 2000),
        };
        // --only a,b runs just those pages.
        var cmdArgs = Environment.GetCommandLineArgs();
        int only = Array.IndexOf(cmdArgs, "--only");
        var keep = only >= 0 ? cmdArgs[only + 1].Split(',') : null;
        // --script steps.json runs a recorded sequence instead: [[name, js, waitMs], ...] (used to film demo footage frame by frame).
        int scriptArg = Array.IndexOf(cmdArgs, "--script");
        bool scripted = scriptArg >= 0;
        if (scripted)
        {
            var steps = JsonNode.Parse(File.ReadAllText(cmdArgs[scriptArg + 1]))!.AsArray();
            pages = steps.Select(x => (x![0]!.ToString(), x[1]!.ToString(), (int)x[2]!)).ToArray();
            keep = null;
        }
        foreach (var (name, script, wait) in pages)
        {
            if (keep != null && !keep.Contains(name)) continue;
            await core.ExecuteScriptAsync(script);
            await Task.Delay(wait);
            if (name.StartsWith("_")) continue;
            if (!scripted) await Task.Delay(400);
            using var fs = File.Create(Path.Combine(dir, name + ".png"));
            await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, fs);
        }
        string errors = await core.ExecuteScriptAsync("JSON.stringify(window.__errors || [])");
        Program.Log("Shots done; page errors: " + errors);
        Close();
    }
}

/// <summary>What the page may ask the PC to do: fetch catalogue data, open things, launch games.</summary>
public static class Bridge
{
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static readonly string[] Allowed = { "store.steampowered.com", "api.steampowered.com", "www.cheapshark.com", "en.wikipedia.org", "catalog.gamepass.com", "displaycatalog.mp.microsoft.com", "commons.wikimedia.org", "www.wikidata.org", "www.gamerpower.com", "steamcommunity.com" };
    private static string CacheDir => Path.Combine(Program.Root, "cache");

    static Bridge()
    {
        Client.DefaultRequestHeaders.UserAgent.ParseAdd("Rook/1.0 (personal game launcher)");
        Client.DefaultRequestHeaders.AcceptLanguage.ParseAdd("en-GB,en;q=0.8");
    }

    /// <summary>A GET to one of the catalogue services, cached on disk for a while so pages open instantly.</summary>
    public static async Task<string> Http(string url, int ttlSeconds)
    {
        var uri = new Uri(url);
        if (uri.Scheme != "https" || !Allowed.Contains(uri.Host)) throw new InvalidOperationException("Not an allowed address");
        Directory.CreateDirectory(CacheDir);
        string file = Path.Combine(CacheDir, Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(url))) + ".json");
        if (File.Exists(file))
        {
            // Fresh: use it. Stale: still show it at once, and fetch a new copy in the background for next time.
            if ((DateTime.UtcNow - File.GetLastWriteTimeUtc(file)).TotalSeconds >= ttlSeconds && Refreshing.TryAdd(file, 0))
                _ = Task.Run(async () => { try { await Fetch(uri, file); } catch { } finally { Refreshing.TryRemove(file, out _); } });
            return await File.ReadAllTextAsync(file);
        }
        return await Fetch(uri, file);
    }

    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> Refreshing = new();
    // Wikimedia turns away apps that send many requests at once, so its sites get two at a time, with retries.
    private static readonly System.Threading.SemaphoreSlim Wiki = new(2), WikiRest = new(6);

    private static async Task<string> Fetch(Uri uri, string file)
    {
        bool wiki = uri.Host.EndsWith("wikipedia.org") || uri.Host.EndsWith("wikimedia.org") || uri.Host.EndsWith("wikidata.org");
        // Wikipedia's REST feed is served from its cache and allows more at once than the API.
        var gate = wiki ? (uri.AbsolutePath.StartsWith("/api/rest_v1/") ? WikiRest : Wiki) : null;
        if (gate != null) await gate.WaitAsync();
        try
        {
            for (int attempt = 0; ; attempt++)
            {
                using var response = await Client.GetAsync(uri);
                if ((int)response.StatusCode == 429 && attempt < 3) { await Task.Delay(new[] { 2000, 5000, 10000 }[attempt]); continue; }
                response.EnsureSuccessStatusCode();
                string body = await response.Content.ReadAsStringAsync();
                await File.WriteAllTextAsync(file, body);
                return body;
            }
        }
        finally
        {
            gate?.Release();
        }
    }

    public static object ClearCache()
    {
        if (Directory.Exists(CacheDir)) Directory.Delete(CacheDir, true);
        return true;
    }

    /// <summary>Opens a web page in the browser, or a steam:// / Epic link in its launcher. Nothing else.</summary>
    public static object OpenUrl(string url)
    {
        if (url.StartsWith("https://") || url.StartsWith("steam://") || url.StartsWith("com.epicgames.launcher://"))
        {
            Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            return true;
        }
        throw new InvalidOperationException("Not an allowed link");
    }

    public static object OpenFolder(string path)
    {
        if (!Directory.Exists(path)) throw new InvalidOperationException("Folder not found");
        Process.Start(new ProcessStartInfo("explorer.exe", "\"" + path + "\"") { UseShellExecute = true });
        return true;
    }

    /// <summary>Starts a game the way its launcher expects; for games you added yourself, also times the session.</summary>
    public static object Launch(JsonNode game, Action<string, double> sessionEnded)
    {
        string source = game["source"]?.ToString() ?? "", key = game["key"]?.ToString() ?? "";
        switch (source)
        {
            case "steam":
                return OpenUrl("steam://rungameid/" + game["appid"]);
            case "epic":
                return OpenUrl(game["launch"]!.ToString());
            case "exe":
            {
                string path = game["path"]!.ToString();
                if (!File.Exists(path)) throw new InvalidOperationException("The game's file isn't there any more");
                var p = Process.Start(new ProcessStartInfo(path) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(path)! });
                if (p != null)
                {
                    var started = DateTime.UtcNow;
                    p.EnableRaisingEvents = true;
                    p.Exited += (_, _) => { sessionEnded(key, (DateTime.UtcNow - started).TotalMinutes); p.Dispose(); };
                }
                return true;
            }
        }
        throw new InvalidOperationException("Unknown game");
    }
}

/// <summary>The games installed on this PC: Steam (with your real playtime) and Epic.</summary>
public static class Library
{
    private static readonly HashSet<string> Tools = new() { "228980", "250820", "1070560", "1391110", "1628350", "1493710", "2180100", "1826330", "1007" };

    public static object Scan()
    {
        var games = new List<object>();
        try { games.AddRange(Steam()); } catch (Exception e) { Program.Log("Steam scan: " + e.Message); }
        try { games.AddRange(Epic()); } catch (Exception e) { Program.Log("Epic scan: " + e.Message); }
        return games;
    }

    private static IEnumerable<object> Steam()
    {
        string? steam = SteamUser.Folder;
        long account = SteamUser.Account;
        if (steam == null || account <= 0) yield break;
        var libraries = new List<string> { steam };
        string folders = Path.Combine(steam, "steamapps", "libraryfolders.vdf");
        if (File.Exists(folders)) libraries.AddRange(Vdf.Values(File.ReadAllText(folders), "path").Select(p => p.Replace(@"\\", @"\")));
        var playtime = Playtime(steam, account, out var mine);
        var seen = new HashSet<string>();
        foreach (var lib in libraries.Distinct(StringComparer.OrdinalIgnoreCase))
        {
            string apps = Path.Combine(lib, "steamapps");
            if (!Directory.Exists(apps)) continue;
            foreach (var file in Directory.GetFiles(apps, "appmanifest_*.acf"))
            {
                var root = Vdf.Parse(File.ReadAllText(file));
                var state = root.GetValueOrDefault("AppState") as Dictionary<string, object>;
                if (state == null) continue;
                string appid = state.GetValueOrDefault("appid") as string ?? "", name = state.GetValueOrDefault("name") as string ?? "";
                if (appid.Length == 0 || Tools.Contains(appid) || !SteamUser.Mine(state, account, mine) || !seen.Add(appid)) continue;
                if (name.Contains("Redistributable", StringComparison.OrdinalIgnoreCase) || name.StartsWith("Proton", StringComparison.OrdinalIgnoreCase) || name.Contains("Runtime", StringComparison.OrdinalIgnoreCase)) continue;
                long.TryParse(state.GetValueOrDefault("SizeOnDisk") as string, out long size);
                string dir = Path.Combine(apps, "common", state.GetValueOrDefault("installdir") as string ?? "");
                playtime.TryGetValue(appid, out var pt);
                yield return new { key = "steam:" + appid, source = "steam", appid = int.Parse(appid), name, size, folder = dir, minutes = pt.minutes, lastPlayed = pt.last * 1000L, installed = true };
            }
        }
    }

    /// <summary>Minutes played and when, for this person's own Steam account, and every game in its list.</summary>
    private static Dictionary<string, (int minutes, long last)> Playtime(string steam, long account, out HashSet<string> mine)
    {
        var found = new Dictionary<string, (int, long)>();
        mine = new HashSet<string>();
        string cfg = Path.Combine(steam, "userdata", account.ToString(), "config", "localconfig.vdf");
        if (!File.Exists(cfg)) return found;
        try
        {
            var root = Vdf.Parse(File.ReadAllText(cfg));
            var apps = Vdf.Find(root, "UserLocalConfigStore", "Software", "Valve", "Steam", "apps") ?? Vdf.Find(root, "UserLocalConfigStore", "Software", "valve", "Steam", "apps");
            if (apps == null) return found;
            foreach (var (appid, value) in apps)
            {
                if (value is not Dictionary<string, object> a) continue;
                int.TryParse(a.GetValueOrDefault("Playtime") as string, out int minutes);
                long.TryParse(a.GetValueOrDefault("LastPlayed") as string, out long last);
                if (minutes > 0 || last > 0) { found[appid] = (minutes, last); mine.Add(appid); }
            }
        }
        catch (Exception e)
        {
            Program.Log("Playtime: " + e.Message);
        }
        return found;
    }

    private static IEnumerable<object> Epic()
    {
        string dir = @"C:\ProgramData\Epic\EpicGamesLauncher\Data\Manifests";
        if (!Directory.Exists(dir) || !SteamUser.UsesEpic) yield break;
        foreach (var file in Directory.GetFiles(dir, "*.item"))
        {
            JsonNode? j;
            try { j = JsonNode.Parse(File.ReadAllText(file)); } catch { continue; }
            if (j == null) continue;
            string app = j["AppName"]?.ToString() ?? "", ns = j["CatalogNamespace"]?.ToString() ?? "", item = j["CatalogItemId"]?.ToString() ?? "";
            if (app.Length == 0 || j["bIsIncompleteInstall"]?.GetValue<bool>() == true) continue;
            yield return new
            {
                key = "epic:" + app, source = "epic", name = j["DisplayName"]?.ToString() ?? app, size = (long?)j["InstallSize"] ?? 0, folder = j["InstallLocation"]?.ToString() ?? "",
                launch = $"com.epicgames.launcher://apps/{Uri.EscapeDataString(ns + ":" + item + ":" + app)}?action=launch&silent=true", minutes = 0, lastPlayed = 0L, installed = true,
            };
        }
    }
}

/// <summary>A small reader for Valve's KeyValues text files (.vdf / .acf).</summary>
public static class Vdf
{
    public static Dictionary<string, object> Parse(string text)
    {
        int i = 0;
        return Block(text, ref i);
    }

    private static Dictionary<string, object> Block(string s, ref int i)
    {
        var d = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
        while (true)
        {
            string? key = Token(s, ref i);
            if (key == null || key == "}") return d;
            Skip(s, ref i);
            if (i < s.Length && s[i] == '{')
            {
                i++;
                d[key] = Block(s, ref i);
            }
            else
            {
                d[key] = Token(s, ref i) ?? "";
            }
        }
    }

    private static void Skip(string s, ref int i)
    {
        while (i < s.Length)
        {
            if (char.IsWhiteSpace(s[i])) i++;
            else if (s[i] == '/' && i + 1 < s.Length && s[i + 1] == '/') { while (i < s.Length && s[i] != '\n') i++; }
            else break;
        }
    }

    private static string? Token(string s, ref int i)
    {
        Skip(s, ref i);
        if (i >= s.Length) return null;
        if (s[i] == '}') { i++; return "}"; }
        if (s[i] != '"')
        {
            int start = i;
            while (i < s.Length && !char.IsWhiteSpace(s[i]) && s[i] != '{' && s[i] != '}') i++;
            return s[start..i];
        }
        i++;
        var sb = new StringBuilder();
        while (i < s.Length && s[i] != '"')
        {
            if (s[i] == '\\' && i + 1 < s.Length) { sb.Append(s[i + 1] switch { 'n' => '\n', 't' => '\t', _ => s[i + 1] }); i += 2; continue; }
            sb.Append(s[i++]);
        }
        i++;
        return sb.ToString();
    }

    public static Dictionary<string, object>? Find(Dictionary<string, object> root, params string[] path)
    {
        object? cur = root;
        foreach (var p in path)
        {
            if (cur is not Dictionary<string, object> d || !d.TryGetValue(p, out cur)) return null;
        }
        return cur as Dictionary<string, object>;
    }

    /// <summary>Every value with this key anywhere in the file (e.g. each library folder's "path").</summary>
    public static IEnumerable<string> Values(string text, string key)
    {
        var stack = new Stack<Dictionary<string, object>>();
        stack.Push(Parse(text));
        while (stack.Count > 0)
        {
            foreach (var (k, v) in stack.Pop())
            {
                if (v is Dictionary<string, object> child) stack.Push(child);
                else if (k.Equals(key, StringComparison.OrdinalIgnoreCase) && v is string s) yield return s;
            }
        }
    }
}

/// <summary>CPU, memory and ping for the pill at the top, like Amethyst Desktop's island.</summary>
public static class Stats
{
    private static long lastIdle, lastKernel, lastUser;
    private static int pingMs = -1, tick;
    private static readonly Ping Pinger = new();

    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORYSTATUSEX { public uint dwLength, dwMemoryLoad; public ulong a, b, c, d, e, f, g; }
    [DllImport("kernel32.dll")] private static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll")] private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX m);

    public static async Task<object> Sample()
    {
        double cpu = 0;
        if (GetSystemTimes(out long idle, out long kernel, out long user))
        {
            long di = idle - lastIdle, total = kernel - lastKernel + user - lastUser;
            if (lastKernel != 0 && total > 0) cpu = Math.Clamp((total - di) * 100.0 / total, 0, 100);
            lastIdle = idle;
            lastKernel = kernel;
            lastUser = user;
        }
        var m = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        GlobalMemoryStatusEx(ref m);
        if (tick++ % 3 == 0)
        {
            try
            {
                var reply = await Pinger.SendPingAsync("1.1.1.1", 1500);
                pingMs = reply.Status == IPStatus.Success ? (int)reply.RoundtripTime : -1;
            }
            catch
            {
                pingMs = -1;
            }
        }
        return new { cpu = Math.Round(cpu), ram = m.dwMemoryLoad, ping = pingMs };
    }
}
