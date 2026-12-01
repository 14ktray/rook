using System;
using System.Diagnostics;
using System.IO;
using System.Net.Http;
using System.Runtime.InteropServices;
using System.Security.Cryptography.X509Certificates;
using System.Threading.Tasks;

namespace Amethyst.Arcade;

/// <summary>
/// Gets Microsoft's WebView2, which draws Rook's screens, when Windows doesn't have it. The small installer comes from
/// Microsoft and only runs if Windows says its signature is valid and it was signed by Microsoft.
/// </summary>
public static class WebViewSetup
{
    private const string Url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703";
    // Tests: "missing" acts as if WebView2 isn't there, "tampered" also damages the download. Nothing is ever run in a test.
    private static readonly string Fake = Install.Test != null ? Environment.GetEnvironmentVariable("ROOK_TEST_WEBVIEW") ?? "" : "";
    private static bool fakeDone;

    public static bool Present
    {
        get
        {
            if (Fake.Length > 0) return fakeDone;
            try { return !string.IsNullOrEmpty(Microsoft.Web.WebView2.Core.CoreWebView2Environment.GetAvailableBrowserVersionString()); } catch { return false; }
        }
    }

    public static async Task Get(Action<double, string> progress)
    {
        string dir = Path.Combine(Path.GetTempPath(), "Rook-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(dir);
        string file = Path.Combine(dir, "MicrosoftEdgeWebview2Setup.exe");
        try
        {
            progress(.05, "Getting WebView2 from Microsoft");
            using (var http = new HttpClient { Timeout = TimeSpan.FromMinutes(3), MaxResponseContentBufferSize = 20 << 20 })
                File.WriteAllBytes(file, await http.GetByteArrayAsync(Url));
            if (Fake == "tampered") { var b = File.ReadAllBytes(file); b[b.Length / 2] ^= 0xFF; File.WriteAllBytes(file, b); }
            progress(.3, "Checking it");
            // Held open so it can't be swapped between being checked and being run.
            using (var hold = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.Read))
            {
                if (!SignedByMicrosoft(file)) throw new InvalidOperationException("The WebView2 download didn't have Microsoft's signature, so it wasn't run. Check your connection and try again.");
                progress(.45, "Installing WebView2. This can take a minute");
                if (Fake.Length > 0) { await Task.Delay(800); fakeDone = true; }
                else
                {
                    using var p = Process.Start(new ProcessStartInfo(file, "/silent /install") { UseShellExecute = false, CreateNoWindow = true, WorkingDirectory = dir })!;
                    using var limit = new System.Threading.CancellationTokenSource(TimeSpan.FromMinutes(10));
                    try { await p.WaitForExitAsync(limit.Token); } catch (OperationCanceledException) { throw new InvalidOperationException("Microsoft's WebView2 installer is taking too long. Give it a minute, then try again."); }
                    for (int i = 0; i < 20 && !Present; i++) await Task.Delay(500);
                    if (!Present) throw new InvalidOperationException("WebView2 didn't install (code " + p.ExitCode + "). You can get it from Microsoft instead.");
                }
            }
            progress(1, "WebView2 is ready");
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException) { throw new InvalidOperationException("Couldn't reach Microsoft to get WebView2. Check your connection and try again."); }
        finally { try { Directory.Delete(dir, true); } catch { } }
    }

    private static bool SignedByMicrosoft(string file)
    {
        var info = new FileInfoW { size = Marshal.SizeOf<FileInfoW>(), path = file };
        IntPtr pInfo = Marshal.AllocHGlobal(info.size);
        try
        {
            Marshal.StructureToPtr(info, pInfo, false);
            // No window, check the whole chain for revocation, one file, verify and forget.
            var data = new TrustData { size = Marshal.SizeOf<TrustData>(), ui = 2, revocation = 1, choice = 1, file = pInfo, action = 0, flags = 0x80 };
            var generic = new Guid("00AAC56B-CD44-11d0-8CC2-00C04FC295EE");
            if (WinVerifyTrust(new IntPtr(-1), ref generic, ref data) != 0) return false;
#pragma warning disable SYSLIB0057
            using var cert = new X509Certificate2(X509Certificate.CreateFromSignedFile(file));
#pragma warning restore SYSLIB0057
            return cert.GetNameInfo(X509NameType.SimpleName, false) == "Microsoft Corporation";
        }
        catch (Exception e) { Program.Log("WebView2 signature: " + e.Message); return false; }
        finally { Marshal.DestroyStructure<FileInfoW>(pInfo); Marshal.FreeHGlobal(pInfo); }
    }

    [StructLayout(LayoutKind.Sequential)] private struct FileInfoW { public int size; [MarshalAs(UnmanagedType.LPWStr)] public string path; public IntPtr handle, subject; }
    [StructLayout(LayoutKind.Sequential)] private struct TrustData { public int size; public IntPtr policy, sip; public int ui, revocation, choice; public IntPtr file; public int action; public IntPtr state, url; public int flags, context; public IntPtr settings; }
    [DllImport("wintrust.dll", CharSet = CharSet.Unicode)] private static extern int WinVerifyTrust(IntPtr window, ref Guid action, ref TrustData data);
}
