using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;

namespace Amethyst.Arcade;

/// <summary>
/// Stand-in apps for desktop shortcuts: a tiny real .exe with the game's or app's icon and official file name.
/// It contains no game or app. Opening it shows either a "running" window or a blank screen, and it closes with
/// Esc. Built on this PC with Windows' own C# compiler (part of .NET Framework, which every Windows 10/11 has).
/// </summary>
public static class Stubs
{
    private static string Root { get { string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), old = Path.Combine(local, "Amethyst Arcade", "Apps"); return Directory.Exists(old) ? old : Path.Combine(local, "Rook", "Apps"); } }
    private static string Csc => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), @"Microsoft.NET\Framework64\v4.0.30319\csc.exe");

    public static string SafeExe(string exe)
    {
        exe = Path.GetFileName(exe.Trim());
        foreach (var c in Path.GetInvalidFileNameChars()) exe = exe.Replace(c, '_');
        if (!exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) exe += ".exe";
        return exe.Length > 64 ? exe[..60] + ".exe" : exe.Length <= 4 ? "Game.exe" : exe;
    }

    private static string Lit(string s) => "@\"" + s.Replace("\"", "\"\"") + "\"";

    /// <summary>What the stand-in can show on Discord (Rich Presence): the activity options from Arcade, and whether it starts switched on.</summary>
    public sealed record DiscordInfo(string ClientId, System.Text.Json.Nodes.JsonNode? Options, bool AutoOn);

    /// <summary>Builds the stand-in and returns its path. mode: "running" or "blank".</summary>
    public static string Build(string folderName, string name, string exeName, string mode, string? icoPath, DiscordInfo? discord = null)
    {
        if (!File.Exists(Csc)) throw new InvalidOperationException("Windows' C# compiler (.NET Framework 4) isn't on this PC");
        string dir = Path.Combine(Root, folderName);
        Directory.CreateDirectory(dir);
        foreach (var old in Directory.GetFiles(dir, "*.exe")) { try { File.Delete(old); } catch { } }
        string exe = Path.Combine(dir, SafeExe(exeName));
        string src = Path.Combine(Path.GetTempPath(), "amethyst-stub-" + Guid.NewGuid().ToString("N") + ".cs");
        File.WriteAllText(src, Source(name, mode == "blank", discord), Encoding.UTF8);
        try
        {
            string args = $"/nologo /target:winexe /optimize+ /out:\"{exe}\" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Core.dll"
                + (icoPath != null && File.Exists(icoPath) ? $" /win32icon:\"{icoPath}\"" : "") + $" \"{src}\"";
            var psi = new ProcessStartInfo(Csc, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            using var p = Process.Start(psi)!;
            string output = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd();
            p.WaitForExit(30000);
            if (p.ExitCode != 0 || !File.Exists(exe))
            {
                Program.Log("Stub build: " + output);
                throw new InvalidOperationException("Couldn't build the stand-in app: " + output.Split('\n').FirstOrDefault(l => l.Contains("error"))?.Trim());
            }
        }
        finally
        {
            try { File.Delete(src); } catch { }
        }
        return exe;
    }

    /// <summary>A tiny app that just opens a link (a game in Steam, a store page, a website or a stand-in) and quits.
    /// Used for desktop setups: a real .exe on the desktop shows its icon cleanly, without the shortcut arrow.</summary>
    public static string BuildLauncher(string folderName, string name, string target, string icoPath)
    {
        if (!File.Exists(Csc)) throw new InvalidOperationException("Windows' C# compiler (.NET Framework 4) isn't on this PC");
        string dir = Path.Combine(Root, folderName, "launcher");
        Directory.CreateDirectory(dir);
        string exe = Path.Combine(dir, folderName + ".exe");
        string src = Path.Combine(Path.GetTempPath(), "amethyst-launch-" + Guid.NewGuid().ToString("N") + ".cs");
        File.WriteAllText(src, @"
using System.Reflection;
[assembly: AssemblyTitle(" + Lit(name) + @")]
[assembly: AssemblyProduct(" + Lit(name) + @")]
[assembly: AssemblyCompany(""Rook"")]
[assembly: AssemblyDescription(""Made by Rook"")]
static class Launch
{
    [System.STAThread]
    static void Main()
    {
        try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(" + Lit(target) + @") { UseShellExecute = true }); } catch { }
    }
}
", Encoding.UTF8);
        try
        {
            string args = $"/nologo /target:winexe /optimize+ /out:\"{exe}\" /win32icon:\"{icoPath}\" \"{src}\"";
            var psi = new ProcessStartInfo(Csc, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            using var p = Process.Start(psi)!;
            string output = p.StandardOutput.ReadToEnd() + p.StandardError.ReadToEnd();
            p.WaitForExit(30000);
            if (p.ExitCode != 0 || !File.Exists(exe)) throw new InvalidOperationException("Couldn't build the launcher: " + output.Split('\n').FirstOrDefault(l => l.Contains("error"))?.Trim());
        }
        finally { try { File.Delete(src); } catch { } }
        return exe;
    }

    public static void Remove(string folderName)
    {
        string dir = Path.Combine(Root, folderName);
        try { if (Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
    }

    /// <summary>The stand-in's code: one window, the exe's own icon, nothing else.</summary>
    private static string Source(string name, bool blank, DiscordInfo? d) => @"
using System;
using System.IO.Pipes;
using System.Text;
using System.Threading;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Reflection;
using System.Windows.Forms;

[assembly: AssemblyTitle(" + Lit(name) + @")]
[assembly: AssemblyProduct(" + Lit(name) + @")]
[assembly: AssemblyDescription(" + Lit(name) + @")]

static class Stub
{
    const string AppName = " + Lit(name) + @";
    const bool Blank = " + (blank ? "true" : "false") + @";
    const string ClientId = " + Lit(d?.ClientId ?? "") + @";
    // The activity from Arcade; 1111111111 / 2222222222 become the real start / end times when it runs.
    const string ActivityJson = " + Lit(d != null ? Activity.Build(d.Options, Activity.StartMark).ToJsonString() : "") + @";
    const long CountdownSecs = " + (d != null ? Activity.CountdownSeconds(d.Options) : 0) + @";
    const long AgoSecs = " + (d != null ? Activity.AgoSeconds(d.Options) : 0) + @";
    public static volatile bool Wanted = " + (d?.AutoOn == true ? "true" : "false") + @";
    public static volatile string DiscordStatus = ClientId.Length == 0 ? """" : Wanted ? ""Connecting to Discord..."" : ""Not showing on Discord"";

    [STAThread]
    static void Main()
    {
        if (ClientId.Length > 0) { var t = new Thread(DiscordLoop); t.IsBackground = true; t.Start(); }
        Application.EnableVisualStyles();
        Application.Run(Blank ? (Form)new BlankForm() : new RunningForm());
    }

    // ---------------------------------------------------------------- Discord Rich Presence
    // The same local connection games use: a named pipe to the Discord app, a handshake with the application ID,
    // then SET_ACTIVITY. The status stays while this app runs and clears when it closes.
    static string J(string s)
    {
        var sb = new StringBuilder(""\"""");
        foreach (char c in s)
        {
            if (c == '""' || c == '\\') sb.Append('\\').Append(c);
            else if (c < ' ') sb.Append(""\\u"").Append(((int)c).ToString(""x4""));
            else sb.Append(c);
        }
        return sb.Append('""').ToString();
    }
    static void Send(NamedPipeClientStream pipe, int op, string json)
    {
        byte[] body = Encoding.UTF8.GetBytes(json);
        byte[] head = new byte[8];
        BitConverter.GetBytes(op).CopyTo(head, 0);
        BitConverter.GetBytes(body.Length).CopyTo(head, 4);
        pipe.Write(head, 0, 8); pipe.Write(body, 0, body.Length); pipe.Flush();
    }
    static string Read(NamedPipeClientStream pipe)
    {
        byte[] head = new byte[8]; int got = 0;
        while (got < 8) { int n = pipe.Read(head, got, 8 - got); if (n <= 0) throw new Exception(""closed""); got += n; }
        int len = BitConverter.ToInt32(head, 4);
        byte[] body = new byte[len]; got = 0;
        while (got < len) { int n = pipe.Read(body, got, len - got); if (n <= 0) throw new Exception(""closed""); got += n; }
        return Encoding.UTF8.GetString(body);
    }
    static void DiscordLoop()
    {
        long start = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1)).TotalSeconds;
        string activity = ActivityJson.Replace(""1111111111"", (start - AgoSecs).ToString()).Replace(""2222222222"", (start + CountdownSecs).ToString());
        NamedPipeClientStream pipe = null;
        bool shown = false;
        while (true)
        {
            try
            {
                if (!Wanted && pipe == null) { DiscordStatus = ""Not showing on Discord""; Thread.Sleep(250); continue; }
                if (pipe == null || !pipe.IsConnected)
                {
                    if (pipe != null) { try { pipe.Dispose(); } catch { } pipe = null; }
                    for (int i = 0; i < 10 && pipe == null; i++)
                    {
                        var p = new NamedPipeClientStream(""."", ""discord-ipc-"" + i, PipeDirection.InOut);
                        try { p.Connect(300); pipe = p; } catch { p.Dispose(); }
                    }
                    if (pipe == null) { DiscordStatus = ""Discord isn't open""; Thread.Sleep(3000); continue; }
                    Send(pipe, 0, ""{\""v\"":1,\""client_id\"":"" + J(ClientId) + ""}"");
                    if (Read(pipe).IndexOf(""READY"") < 0) { DiscordStatus = ""Discord didn't accept the application ID""; pipe.Dispose(); pipe = null; Thread.Sleep(15000); continue; }
                    shown = !Wanted;
                }
                if (Wanted != shown)
                {
                    bool want = Wanted;
                    Send(pipe, 1, ""{\""cmd\"":\""SET_ACTIVITY\"",\""args\"":{\""pid\"":"" + System.Diagnostics.Process.GetCurrentProcess().Id + "",\""activity\"":"" + (want ? activity : ""null"") + ""},\""nonce\"":"" + J(Guid.NewGuid().ToString()) + ""}"");
                    string reply = Read(pipe);
                    shown = want;
                    DiscordStatus = !want ? ""Not showing on Discord"" : reply.IndexOf(""\""evt\"":\""ERROR\"""") >= 0 ? ""Discord said no"" : ""Showing on Discord"";
                    if (!want) { pipe.Dispose(); pipe = null; }
                }
                Thread.Sleep(250);
            }
            catch
            {
                DiscordStatus = Wanted ? ""Reconnecting to Discord..."" : ""Not showing on Discord"";
                try { if (pipe != null) pipe.Dispose(); } catch { }
                pipe = null; shown = false; Thread.Sleep(2000);
            }
        }
    }
    public static void ToggleDiscord() { if (ClientId.Length > 0) { Wanted = !Wanted; DiscordStatus = Wanted ? ""Connecting to Discord..."" : ""Not showing on Discord""; } }

    static Icon AppIcon() { try { return Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { return null; } }
    [System.Runtime.InteropServices.DllImport(""user32.dll"", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern uint PrivateExtractIcons(string file, int index, int cx, int cy, IntPtr[] icons, int[] ids, uint count, uint flags);
    [System.Runtime.InteropServices.DllImport(""user32.dll"")] static extern bool DestroyIcon(IntPtr h);
    // The sharp 256px version of the exe's own icon.
    static Bitmap BigIcon()
    {
        try
        {
            var h = new IntPtr[1]; var id = new int[1];
            if (PrivateExtractIcons(Application.ExecutablePath, 0, 256, 256, h, id, 1, 0) == 1 && h[0] != IntPtr.Zero)
            {
                using (var i = Icon.FromHandle(h[0])) { var b = i.ToBitmap(); DestroyIcon(h[0]); return b; }
            }
        }
        catch { }
        var small = AppIcon(); return small != null ? small.ToBitmap() : null;
    }

    // A black window titled like the real thing. Esc closes it.
    class BlankForm : Form
    {
        public BlankForm()
        {
            Text = AppName; Icon = AppIcon(); BackColor = Color.Black; ClientSize = new Size(1280, 720);
            StartPosition = FormStartPosition.CenterScreen; KeyPreview = true;
            KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape) Close(); if (e.KeyCode == Keys.F11) ToggleFull(); if (e.KeyCode == Keys.D) ToggleDiscord(); };
        }
        void ToggleFull()
        {
            if (FormBorderStyle == FormBorderStyle.None) { FormBorderStyle = FormBorderStyle.Sizable; WindowState = FormWindowState.Normal; }
            else { FormBorderStyle = FormBorderStyle.None; WindowState = FormWindowState.Maximized; }
        }
    }

    static GraphicsPath Pill(Rectangle r, int rad)
    {
        var p = new GraphicsPath(); int d = rad * 2;
        p.AddArc(r.X, r.Y, d, d, 180, 90); p.AddArc(r.Right - d, r.Y, d, d, 270, 90); p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90); p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
        p.CloseFigure(); return p;
    }

    // A splash that 'starts' the app, then says it's running.
    class RunningForm : Form
    {
        readonly Bitmap art = BigIcon();
        readonly System.Windows.Forms.Timer timer = new System.Windows.Forms.Timer { Interval = 16 };
        readonly DateTime start = DateTime.Now;
        Rectangle closeBox, discordBox;
        public RunningForm()
        {
            Text = AppName; Icon = AppIcon(); FormBorderStyle = FormBorderStyle.None; ClientSize = new Size(460, ClientId.Length > 0 ? 340 : 300);
            StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(22, 22, 24); DoubleBuffered = true; KeyPreview = true;
            KeyDown += (s, e) => { if (e.KeyCode == Keys.Escape) Close(); };
            MouseDown += (s, e) => { if (closeBox.Contains(e.Location)) Close(); else if (discordBox.Contains(e.Location)) ToggleDiscord(); else { Capture = false; var m = Message.Create(Handle, 0xA1, (IntPtr)2, IntPtr.Zero); WndProc(ref m); } };
            timer.Tick += (s, e) => Invalidate(); timer.Start();
            var path = new GraphicsPath(); int r = 28;
            path.AddArc(0, 0, r, r, 180, 90); path.AddArc(Width - r, 0, r, r, 270, 90); path.AddArc(Width - r, Height - r, r, r, 0, 90); path.AddArc(0, Height - r, r, r, 90, 90);
            Region = new Region(path);
        }
        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            double t = (DateTime.Now - start).TotalSeconds;
            if (art != null) { g.InterpolationMode = InterpolationMode.HighQualityBicubic; g.DrawImage(art, new Rectangle(Width / 2 - 48, 46, 96, 96)); }
            using (var title = new Font(""Segoe UI Semibold"", 16f)) using (var white = new SolidBrush(Color.White))
                TextRenderer.DrawText(g, AppName, title, new Rectangle(0, 156, Width, 34), Color.White, TextFormatFlags.HorizontalCenter | TextFormatFlags.EndEllipsis);
            bool ready = t > 3.2;
            using (var small = new Font(""Segoe UI"", 10.5f))
                TextRenderer.DrawText(g, ready ? AppName + "" is running"" : ""Starting..."", small, new Rectangle(0, 194, Width, 24), Color.FromArgb(160, 160, 170), TextFormatFlags.HorizontalCenter);
            if (ClientId.Length > 0)
            {
                // ""Show on Discord"" switch: a pill with a sliding knob, Discord blue when on.
                discordBox = new Rectangle(Width / 2 - 110, 262, 220, 34);
                bool on = Wanted;
                using (var path = Pill(discordBox, 17)) using (var b = new SolidBrush(on ? Color.FromArgb(88, 101, 242) : Color.FromArgb(44, 44, 50))) g.FillPath(b, path);
                using (var lab = new Font(""Segoe UI Semibold"", 10f))
                    TextRenderer.DrawText(g, ""Show on Discord"", lab, new Rectangle(discordBox.X + 16, discordBox.Y, 150, discordBox.Height), Color.White, TextFormatFlags.VerticalCenter | TextFormatFlags.Left);
                var track = new Rectangle(discordBox.Right - 50, discordBox.Y + 8, 36, 18);
                using (var path = Pill(track, 9)) using (var b = new SolidBrush(on ? Color.White : Color.FromArgb(80, 80, 88))) g.FillPath(b, path);
                int kx = on ? track.Right - 16 : track.X + 2;
                using (var b = new SolidBrush(on ? Color.FromArgb(88, 101, 242) : Color.FromArgb(200, 200, 205))) g.FillEllipse(b, kx, track.Y + 2, 14, 14);
                using (var tiny = new Font(""Segoe UI"", 9f))
                    TextRenderer.DrawText(g, DiscordStatus, tiny, new Rectangle(0, 304, Width, 22), DiscordStatus == ""Showing on Discord"" ? Color.FromArgb(120, 135, 255) : Color.FromArgb(120, 120, 130), TextFormatFlags.HorizontalCenter | TextFormatFlags.EndEllipsis);
            }
            var bar = new Rectangle(90, 236, Width - 180, 5);
            using (var track = new SolidBrush(Color.FromArgb(50, 50, 56))) g.FillRectangle(track, bar);
            double p = ready ? 1 : Math.Min(1, t / 3.2) * (0.85 + 0.15 * Math.Sin(t * 3));
            using (var fill = new SolidBrush(ready ? Color.FromArgb(48, 209, 88) : Color.FromArgb(10, 132, 255))) g.FillRectangle(fill, new Rectangle(bar.X, bar.Y, (int)(bar.Width * Math.Max(0, Math.Min(1, p))), bar.Height));
            closeBox = new Rectangle(Width - 40, 12, 26, 26);
            using (var pen = new Pen(Color.FromArgb(140, 140, 150), 1.6f)) { g.DrawLine(pen, closeBox.X + 8, closeBox.Y + 8, closeBox.Right - 8, closeBox.Bottom - 8); g.DrawLine(pen, closeBox.Right - 8, closeBox.Y + 8, closeBox.X + 8, closeBox.Bottom - 8); }
        }
    }
}
";
}
