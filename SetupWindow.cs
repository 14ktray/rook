using System;
using System.Diagnostics;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Documents;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Effects;
using System.Windows.Media.Imaging;
using System.Windows.Shapes;

namespace Amethyst.Arcade;

/// <summary>The installer and uninstaller window.</summary>
public sealed class SetupWindow : Window
{
    private static readonly FontFamily Display = new("Segoe UI Variable Display, Segoe UI"), Body = new("Segoe UI Variable Text, Segoe UI");
    private static Color C(uint v) => Color.FromArgb((byte)(v >> 24), (byte)(v >> 16), (byte)(v >> 8), (byte)v);
    private static SolidColorBrush B(uint v) => new(C(v));
    private static LinearGradientBrush G(uint a, uint b, double angle = 45) => new(C(a), C(b), angle);
    private readonly Grid page = new();
    private readonly bool removing;
    private bool busy;
    private readonly CubicEase ease = new() { EasingMode = EasingMode.EaseOut };

    public SetupWindow(bool remove)
    {
        removing = remove;
        Title = remove ? "Uninstall Rook" : "Rook Setup";
        Width = 940; Height = 580;
        WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize;
        WindowStartupLocation = WindowStartupLocation.CenterScreen;
        Background = B(0xFF07081A); Foreground = Brushes.White; FontFamily = Body;
        UseLayoutRounding = true;
        TextOptions.SetTextFormattingMode(this, TextFormattingMode.Ideal);
        try { Icon = BitmapFrame.Create(new Uri("pack://application:,,,/Rook;component/amethyst.ico")); } catch { }
        SourceInitialized += (_, _) =>
        {
            int dark = 1, round = 2; var h = new WindowInteropHelper(this).Handle;
            DwmSetWindowAttribute(h, 20, ref dark, 4); DwmSetWindowAttribute(h, 33, ref round, 4);
        };
        var root = new Grid { ClipToBounds = true, Background = new RadialGradientBrush(C(0xFF141A5C), C(0xFF04051A)) { Center = new Point(.8, .5), GradientOrigin = new Point(.8, .5), RadiusX = .9, RadiusY = 1.1 } };
        root.Children.Add(Ribbons());
        root.Children.Add(new Rectangle { Fill = new LinearGradientBrush(new GradientStopCollection { new(C(0xF007081A), 0), new(C(0xE607081A), .46), new(C(0x3007081A), .78), new(C(0x0007081A), 1) }, 0) });
        root.Children.Add(Hero());
        page.Margin = new Thickness(56, 0, 0, 0); page.Width = 480; page.HorizontalAlignment = HorizontalAlignment.Left;
        root.Children.Add(page);
        var close = new Button { Content = "", FontFamily = new FontFamily("Segoe Fluent Icons, Segoe MDL2 Assets"), FontSize = 11, Width = 46, Height = 36, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Top, Foreground = Brushes.White, Template = Plate(0, 0x00FFFFFF, 0x30FFFFFF), ToolTip = "Close" };
        System.Windows.Automation.AutomationProperties.SetName(close, "Close");
        close.Click += (_, _) => Close();
        root.Children.Add(close);
        Content = root;
        MouseLeftButtonDown += (_, e) => { if (e.ButtonState == MouseButtonState.Pressed) try { DragMove(); } catch { } };
        Closing += (_, e) => e.Cancel = busy;
        if (remove) RemovePage(); else Welcome();
    }

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")] private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    // ------------------------------ backdrop
    private UIElement Ribbons()
    {
        var c = new Canvas { Width = 940, Height = 580, CacheMode = new BitmapCache() };
        void Petal(string d, uint a, uint b, double shift, double secs)
        {
            var t = new TranslateTransform();
            c.Children.Add(new Path { Data = Geometry.Parse(d), Fill = G(a, b), Stroke = G(0xB0BFF0FF, 0x10B98CFF), StrokeThickness = 1.5, RenderTransform = t, Effect = new DropShadowEffect { BlurRadius = 40, ShadowDepth = 14, Direction = 270, Color = C(0xFF02031A), Opacity = .7 } });
            if (SystemParameters.ClientAreaAnimation) t.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(-shift, shift, TimeSpan.FromSeconds(secs)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } });
        }
        Petal("M360 520 C300 330 430 90 680 20 C860 -30 1010 40 1010 130 C1010 220 860 190 740 210 C600 235 520 360 450 500 C420 560 375 570 360 520Z", 0xFF4A24D8, 0xFF5FD0FF, 7, 6);
        Petal("M1010 180 C860 130 700 190 630 310 C580 400 600 500 680 480 C760 460 790 350 890 350 C950 350 980 400 1010 440Z", 0xFF120B6E, 0xFFA76BFF, 9, 7.5);
        Petal("M560 130 C610 50 760 30 880 70 C980 105 1000 200 960 240 C890 280 820 210 720 220 C650 226 610 270 570 235 C540 205 540 165 560 130Z", 0xFF58C6FF, 0xFF1B1290, 6, 5.4);
        Petal("M560 600 C550 480 640 390 770 390 C900 390 990 480 1000 600 L900 600 C880 530 840 490 780 490 C720 490 680 530 660 600Z", 0xFF2C49EE, 0xFF0C0A55, 8, 6.800);
        return c;
    }

    private UIElement Hero()
    {
        var g = new Grid { Width = 260, Height = 260, HorizontalAlignment = HorizontalAlignment.Right, VerticalAlignment = VerticalAlignment.Center, Margin = new Thickness(0, 0, 92, 10), IsHitTestVisible = false };
        g.Children.Add(new Ellipse { Margin = new Thickness(-70), Fill = new RadialGradientBrush(C(0xA08A6BFF), C(0x00503CFF)) });
        var img = new Image { Width = 190, Height = 190, Effect = new DropShadowEffect { BlurRadius = 46, ShadowDepth = 18, Direction = 270, Opacity = .55, Color = C(0xFF05042A) } };
        try
        {
            using var s = typeof(SetupWindow).Assembly.GetManifestResourceStream("web/logo.png")!;
            var b = new BitmapImage(); b.BeginInit(); b.CacheOption = BitmapCacheOption.OnLoad; b.StreamSource = s; b.EndInit(); img.Source = b;
        }
        catch { }
        RenderOptions.SetBitmapScalingMode(img, BitmapScalingMode.HighQuality);
        var t = new TranslateTransform(); img.RenderTransform = t;
        if (SystemParameters.ClientAreaAnimation) t.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(-6, 6, TimeSpan.FromSeconds(3.2)) { AutoReverse = true, RepeatBehavior = RepeatBehavior.Forever, EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut } });
        g.Children.Add(img);
        return g;
    }

    // ------------------------------ pieces
    private static TextBlock Txt(string s, double size, uint color = 0xFFFFFFFF, FontWeight? w = null, double top = 0) => new() { Text = s, FontSize = size, Foreground = B(color), FontWeight = w ?? FontWeights.Normal, FontFamily = size > 24 ? Display : Body, TextWrapping = TextWrapping.Wrap, Margin = new Thickness(0, top, 0, 0) };

    private static ControlTemplate Plate(double radius, uint normal, uint hover, Brush? fill = null)
    {
        var t = new ControlTemplate(typeof(Button));
        var bd = new FrameworkElementFactory(typeof(Border), "bd");
        bd.SetValue(Border.CornerRadiusProperty, new CornerRadius(radius));
        bd.SetValue(Border.BackgroundProperty, fill ?? B(normal));
        var cp = new FrameworkElementFactory(typeof(ContentPresenter));
        cp.SetValue(HorizontalAlignmentProperty, HorizontalAlignment.Center); cp.SetValue(VerticalAlignmentProperty, VerticalAlignment.Center);
        cp.SetValue(MarginProperty, new TemplateBindingExtension(PaddingProperty));
        bd.AppendChild(cp); t.VisualTree = bd;
        var over = new Trigger { Property = IsMouseOverProperty, Value = true };
        if (fill == null) over.Setters.Add(new Setter(Border.BackgroundProperty, B(hover), "bd")); else over.Setters.Add(new Setter(OpacityProperty, .9, "bd"));
        t.Triggers.Add(over);
        var focus = new Trigger { Property = IsKeyboardFocusedProperty, Value = true };
        focus.Setters.Add(new Setter(Border.BorderBrushProperty, B(0xFFFFFFFF), "bd")); focus.Setters.Add(new Setter(Border.BorderThicknessProperty, new Thickness(2), "bd"));
        t.Triggers.Add(focus);
        return t;
    }

    private Button Big(string text, bool primary, Action click)
    {
        var b = new Button { Content = text, FontSize = 16, FontWeight = FontWeights.SemiBold, FontFamily = Body, Height = 52, Padding = new Thickness(34, 0, 34, 0), Margin = new Thickness(0, 0, 12, 0), Cursor = Cursors.Hand, FocusVisualStyle = null, Foreground = primary ? B(0xFF0B0B22) : Brushes.White, Template = primary ? Plate(26, 0, 0, Brushes.White) : Plate(26, 0x24FFFFFF, 0x3CFFFFFF) };
        if (primary) { b.IsDefault = true; b.Effect = new DropShadowEffect { BlurRadius = 30, ShadowDepth = 6, Direction = 270, Color = C(0xFF6A4DFF), Opacity = .6 }; }
        b.Click += (_, _) => click();
        return b;
    }

    /// <summary>An iPhone-style switch with its label; works with the mouse, Tab and Space.</summary>
    private UIElement Switch(string label, bool on, Action<bool> set)
    {
        var knob = new Ellipse { Width = 20, Height = 20, Fill = Brushes.White, HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(3, 0, 0, 0) };
        var move = new TranslateTransform(on ? 18 : 0, 0); knob.RenderTransform = move;
        var track = new Border { Width = 44, Height = 26, CornerRadius = new CornerRadius(13), Background = B(on ? 0xFF7B5CFFu : 0x38FFFFFFu), Child = knob };
        var row = new StackPanel { Orientation = Orientation.Horizontal };
        row.Children.Add(track);
        row.Children.Add(new TextBlock { Text = label, FontSize = 15, Margin = new Thickness(13, 0, 0, 0), VerticalAlignment = VerticalAlignment.Center });
        var b = new Button { Content = row, Template = Plate(14, 0x00FFFFFF, 0x00FFFFFF), Foreground = Brushes.White, HorizontalAlignment = HorizontalAlignment.Left, Cursor = Cursors.Hand, FocusVisualStyle = null, Padding = new Thickness(2), Margin = new Thickness(-2, 0, 0, 10), FontFamily = Body };
        System.Windows.Automation.AutomationProperties.SetName(b, label);
        b.Click += (_, _) => { on = !on; set(on); track.Background = B(on ? 0xFF7B5CFFu : 0x38FFFFFFu); move.BeginAnimation(TranslateTransform.XProperty, new DoubleAnimation(on ? 18 : 0, TimeSpan.FromMilliseconds(180)) { EasingFunction = ease }); };
        return b;
    }

    private void Show(params UIElement[] items)
    {
        var s = new StackPanel { VerticalAlignment = VerticalAlignment.Center };
        for (int i = 0; i < items.Length; i++)
        {
            s.Children.Add(items[i]);
            if (!SystemParameters.ClientAreaAnimation) continue;
            var t = new TranslateTransform(0, 18);
            items[i].RenderTransform = t; items[i].Opacity = 0;
            var at = TimeSpan.FromMilliseconds(i * 55);
            items[i].BeginAnimation(OpacityProperty, new DoubleAnimation(1, TimeSpan.FromMilliseconds(420)) { BeginTime = at, EasingFunction = ease });
            t.BeginAnimation(TranslateTransform.YProperty, new DoubleAnimation(0, TimeSpan.FromMilliseconds(520)) { BeginTime = at, EasingFunction = ease });
        }
        page.Children.Clear(); page.Children.Add(s);
    }

    private static StackPanel Row(params UIElement[] items) { var r = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0, 26, 0, 0) }; foreach (var i in items) r.Children.Add(i); return r; }

    private static UIElement Chips(params string[] items)
    {
        var w = new WrapPanel { Margin = new Thickness(0, 20, 0, 24) };
        foreach (var i in items) w.Children.Add(new Border { CornerRadius = new CornerRadius(16), Background = B(0x1EFFFFFF), BorderBrush = B(0x1EFFFFFF), BorderThickness = new Thickness(1), Padding = new Thickness(13, 6, 13, 7), Margin = new Thickness(0, 0, 8, 8), Child = Txt(i, 13.5, 0xFFDDE0FF, FontWeights.SemiBold) });
        return w;
    }

    private static TextBlock LinkText(string text, Action click)
    {
        var t = new TextBlock { FontSize = 13.5, Margin = new Thickness(0, 20, 0, 0), TextWrapping = TextWrapping.Wrap };
        var l = new Hyperlink(new Run(text)) { Foreground = B(0xFFB9BEEA), TextDecorations = null, FocusVisualStyle = null };
        l.Click += (_, _) => click(); t.Inlines.Add(l); return t;
    }

    // ------------------------------ installing
    private bool desktop = true, startup = Startup.On;
    private void Welcome()
    {
        bool again = Install.Existing;
        Show(Txt(again ? "Update Rook" : "Meet Rook", 52, w: FontWeights.Bold),
            Txt("All your Steam and Epic games, in one place.", 18, 0xFFC9CDF0, top: 6),
            Chips("Free", "Open source", "No account", "No admin needed"),
            Switch("Put Rook on my desktop", desktop, v => desktop = v),
            Switch("Open Rook when I turn on my PC", startup, v => startup = v),
            Row(Big(again ? "Update" : "Install", true, () => _ = DoInstall()), Big("Details", false, Details)),
            Txt($"Version {Updater.Current.ToString(3)} · about {new System.IO.FileInfo(Environment.ProcessPath!).Length >> 20} MB", 13, 0xFF9AA0CC, top: 20));
    }

    private void Details()
    {
        UIElement Line(string head, string body) { var p = new StackPanel { Margin = new Thickness(0, 0, 0, 13) }; p.Children.Add(Txt(head, 15, w: FontWeights.SemiBold)); p.Children.Add(Txt(body, 14, 0xFFBFC4EA, top: 1)); return p; }
        Show(Txt("What gets installed", 36, w: FontWeights.Bold), new Border { Height = 18 },
            Line("Where", "%LOCALAPPDATA%\\Programs\\Rook, just for your Windows account"),
            Line("What Rook reads on your PC", "Installed Steam and Epic games, installed apps, your wallpaper, PC specs, what's playing, and your Steam name and friends list. It stays on your PC."),
            Line("What it goes online for", "Game info and pictures from Steam, Microsoft, Wikipedia and similar sites. Your Steam friends' public profiles when you open that page. Updates from GitHub, and WebView2 from Microsoft if Windows doesn't have it."),
            Line("Updates", "Downloaded quietly and checked against the developer's signature. You can turn them off in Settings."),
            Row(Big("Back", false, Welcome)));
    }

    private (Action<double, string> report, UIElement ui) Progress()
    {
        var fill = new Border { Height = 10, CornerRadius = new CornerRadius(5), Width = 0, HorizontalAlignment = HorizontalAlignment.Left, Background = G(0xFF7B4DFF, 0xFF57C6FF, 0) };
        var bar = new Border { Height = 10, Width = 420, CornerRadius = new CornerRadius(5), Background = B(0x24FFFFFF), HorizontalAlignment = HorizontalAlignment.Left, Margin = new Thickness(0, 30, 0, 14), Child = fill };
        var label = Txt("", 15, 0xFFC9CDF0);
        var ui = new StackPanel(); ui.Children.Add(bar); ui.Children.Add(label);
        return ((p, s) => Dispatcher.Invoke(() => { label.Text = s; fill.BeginAnimation(WidthProperty, new DoubleAnimation(420 * p, TimeSpan.FromMilliseconds(220)) { EasingFunction = ease }); }), ui);
    }

    private async Task DoInstall()
    {
        var (report, ui) = Progress();
        Show(Txt("Setting things up", 44, w: FontWeights.Bold), ui);
        busy = true;
        try { await Task.Delay(350); await Task.Run(() => RunSta(() => Install.Run(desktop, startup, report))); await Task.Delay(300); busy = false; Done(); }
        catch (Exception e) { busy = false; Program.Log("Install: " + e); Problem(e.Message, () => _ = DoInstall()); }
    }

    // Shortcuts are made through COM, which wants a thread of its own kind.
    private static void RunSta(Func<Task> work)
    {
        Exception? error = null;
        var t = new System.Threading.Thread(() => { try { work().GetAwaiter().GetResult(); } catch (Exception e) { error = e; } });
        t.SetApartmentState(System.Threading.ApartmentState.STA); t.Start(); t.Join();
        if (error != null) throw new InvalidOperationException(error.Message, error);
    }

    private void Done()
    {
        if (!WebViewSetup.Present) { _ = DoWebView(); return; }
        Show(Txt("You're all set", 52, w: FontWeights.Bold),
            Txt("Rook is in your Start menu" + (desktop ? " and on your desktop" : "") + ". It keeps itself up to date.", 18, 0xFFC9CDF0, top: 6),
            Row(Big("Open Rook", true, () => { Process.Start(new ProcessStartInfo(Install.Exe) { UseShellExecute = false, WorkingDirectory = Install.Dir }); Close(); }), Big("Close", false, Close)));
    }

    /// <summary>Rook is in place; Windows is only missing the part that draws it.</summary>
    private async Task DoWebView()
    {
        var (report, ui) = Progress();
        Show(Txt("One more piece", 44, w: FontWeights.Bold), Txt("Windows is missing Microsoft's WebView2, which draws Rook's screens. It's free.", 17, 0xFFC9CDF0, top: 8), ui);
        busy = true;
        try { await Task.Delay(400); await Task.Run(() => WebViewSetup.Get(report)); await Task.Delay(400); busy = false; Done(); }
        catch (Exception e)
        {
            busy = false; Program.Log("WebView2: " + e);
            Show(Txt("Rook needs WebView2", 44, w: FontWeights.Bold), Txt(e.Message, 17, 0xFFC9CDF0, top: 8),
                Row(Big("Try again", true, Done), Big("Get it from Microsoft", false, () => Process.Start(new ProcessStartInfo("https://developer.microsoft.com/microsoft-edge/webview2/consumer/") { UseShellExecute = true }))));
        }
    }

    private void Problem(string message, Action retry) => Show(Txt("That didn't work", 44, w: FontWeights.Bold), Txt(message, 17, 0xFFC9CDF0, top: 8), Row(Big("Try again", true, retry), Big("Close", false, Close)));

    // ------------------------------ uninstalling
    private bool wipe;
    private void RemovePage() => Show(Txt("Uninstall Rook?", 46, w: FontWeights.Bold),
        Txt("Your games aren't touched. Your settings and wallpapers stay for next time, unless you choose to delete them.", 17, 0xFFC9CDF0, top: 8), new Border { Height = 24 },
        Switch("Also delete my Rook settings and wallpapers", wipe, v => wipe = v),
        Row(Big("Uninstall", true, () => _ = DoRemove()), Big("Keep Rook", false, Close)));

    private async Task DoRemove()
    {
        var (report, ui) = Progress();
        Show(Txt("Removing Rook", 44, w: FontWeights.Bold), ui);
        busy = true;
        try
        {
            string note = ""; await Task.Run(() => RunSta(async () => note = await Install.Remove(wipe, report)));
            busy = false;
            Closed += (_, _) => Install.DeleteSelfAfterExit();
            Show(Txt("Rook is gone", 48, w: FontWeights.Bold), Txt(note.Length > 0 ? note : "Thanks for giving it a try.", 18, 0xFFC9CDF0, top: 6), Row(Big("Close", true, Close)));
        }
        catch (Exception e) { busy = false; Problem(e.Message, () => _ = DoRemove()); }
    }

    /// <summary>Tests: saves what each screen looks like, and drives the real buttons' code.</summary>
    public async Task TestRun(string dir, string what)
    {
        System.IO.Directory.CreateDirectory(dir);
        async Task Shot(string n)
        {
            await Task.Delay(1400);
            var r = new RenderTargetBitmap(1410, 870, 144, 144, PixelFormats.Pbgra32); r.Render((Visual)Content);
            var enc = new PngBitmapEncoder(); enc.Frames.Add(BitmapFrame.Create(r));
            using var f = System.IO.File.Create(System.IO.Path.Combine(dir, n + ".png")); enc.Save(f);
        }
        if (removing) { await Shot("remove"); wipe = what == "wipe"; await DoRemove(); await Shot("removed"); }
        else { await Shot("welcome"); Details(); await Shot("details"); Problem("There isn't enough space on the disk.", () => { }); await Shot("problem"); if (what == "startup") startup = true; if (what == "nostartup") startup = false; var t = DoInstall(); await Shot("progress"); await t; for (int i = 0; i < 120 && busy; i++) await Task.Delay(500); await Task.Delay(1500); for (int i = 0; i < 120 && busy; i++) await Task.Delay(500); await Shot("done"); System.IO.File.WriteAllText(System.IO.Path.Combine(dir, "webview.txt"), WebViewSetup.Present.ToString()); }
        Close();
    }
}
