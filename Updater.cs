using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using System.Threading.Tasks;

namespace Amethyst.Arcade;

/// <summary>
/// Updates from GitHub Releases. Each release has latest.json (version, size, SHA-256) and latest.sig, its signature.
/// The signature must match the key below, whose private half never leaves the developer's PC, so nobody can push an
/// update by taking over the download page. Only newer versions are accepted.
/// </summary>
public static class Updater
{
    private const string PublicKey = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEXZAXrxibPNP+F/U2cn7o0uyPgNQWZJfA635ky4pTK4XJ9gykAN9De9lcbeh41xNT1Pl7HFnL7m//l19L3jBknw==";
    private const long MaxSize = 400L << 20;

    public static string Repo { get; } = typeof(Updater).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "Repo")?.Value ?? "";
    public static Version Current { get; } = Normal(typeof(Updater).Assembly.GetName().Version ?? new Version(1, 0, 0));
    public static string State { get; private set; } = "idle";
    public static string Ready { get; private set; } = "";
    public static event Action? Changed;

    private static readonly System.Threading.SemaphoreSlim Gate = new(1, 1);
    private static string Dir => Path.Combine(Program.Root, "updates");
    private static string OldExe => Install.Exe + ".old";
    private static string TrialFile => Path.Combine(Dir, "trial.txt");
    private static string SkipFile => Path.Combine(Dir, "skip.txt");
    private static string Base => Install.Test != null && Environment.GetEnvironmentVariable("ROOK_TEST_FEED") is { Length: > 0 } feed ? feed : $"https://github.com/{Repo}/releases/latest/download/";

    /// <summary>Only an installed copy replaces itself; a copy you keep somewhere else is left alone.</summary>
    public static bool Enabled => Install.IsInstalledCopy && (Repo.Length > 0 || Install.Test != null);
    public static object Info => new { version = Current.ToString(3), repo = Repo, installed = Install.IsInstalledCopy, enabled = Enabled, state = State, ready = Ready };

    private static Version Normal(Version v) => new(v.Major, v.Minor, Math.Max(0, v.Build));
    private static void Set(string state) { State = state; try { Changed?.Invoke(); } catch { } }

    public static async Task<object> Check()
    {
        if (!Enabled || Ready.Length > 0) return Info;
        await Gate.WaitAsync();
        try
        {
            if (Ready.Length > 0) return Info;
            Set("checking");
            using var http = new HttpClient { Timeout = TimeSpan.FromMinutes(15) };
            http.DefaultRequestHeaders.UserAgent.ParseAdd("Rook/" + Current.ToString(3));
            byte[] json = await Small(http, "latest.json");
            byte[] sig = Convert.FromBase64String(System.Text.Encoding.ASCII.GetString(await Small(http, "latest.sig")).Trim());
            using (var key = ECDsa.Create())
            {
                key.ImportSubjectPublicKeyInfo(Convert.FromBase64String(PublicKey), out _);
                if (!key.VerifyData(json, sig, HashAlgorithmName.SHA256)) throw new InvalidDataException("The update's signature doesn't match, so it was ignored");
            }
            var m = JsonDocument.Parse(json).RootElement;
            var version = Normal(Version.Parse(m.GetProperty("version").GetString()!));
            long size = m.GetProperty("size").GetInt64();
            string hash = m.GetProperty("sha256").GetString()!, file = m.GetProperty("file").GetString()!;
            string skip = File.Exists(SkipFile) ? File.ReadAllText(SkipFile).Trim() : "";
            if (version <= Current || version.ToString(3) == skip) { Set("latest"); return Info; }
            if (size <= 0 || size > MaxSize || file != Path.GetFileName(file)) throw new InvalidDataException("The update's details aren't valid");
            Directory.CreateDirectory(Dir);
            string part = Path.Combine(Dir, "download.part");
            using (var res = await http.GetAsync(Base + file, HttpCompletionOption.ResponseHeadersRead))
            {
                res.EnsureSuccessStatusCode();
                using var src = await res.Content.ReadAsStreamAsync();
                using var dst = File.Create(part);
                var buf = new byte[1 << 17];
                long got = 0;
                int shown = -1;
                for (int n; (n = await src.ReadAsync(buf)) > 0;)
                {
                    if ((got += n) > size) throw new InvalidDataException("The update is bigger than it should be");
                    await dst.WriteAsync(buf.AsMemory(0, n));
                    int pct = (int)(got * 100 / size);
                    if (pct / 5 != shown) { shown = pct / 5; Set("downloading " + pct); }
                }
            }
            string actual;
            using (var f = File.OpenRead(part)) actual = Convert.ToHexString(await SHA256.HashDataAsync(f));
            if (new FileInfo(part).Length != size || !actual.Equals(hash, StringComparison.OrdinalIgnoreCase)) { File.Delete(part); throw new InvalidDataException("The download was damaged, so it was thrown away"); }
            Swap(part, version);
            Ready = version.ToString(3);
            Set("ready");
        }
        catch (HttpRequestException e) when (e.StatusCode == System.Net.HttpStatusCode.NotFound) { Set("latest"); }
        catch (Exception e) { Program.Log("Update: " + e.Message); Set("error " + (e is HttpRequestException or TaskCanceledException ? "Couldn't reach the update server" : e.Message)); }
        finally { Gate.Release(); }
        return Info;
    }

    private static async Task<byte[]> Small(HttpClient http, string name)
    {
        using var res = await http.GetAsync(Base + name, HttpCompletionOption.ResponseHeadersRead);
        res.EnsureSuccessStatusCode();
        using var s = await res.Content.ReadAsStreamAsync();
        var ms = new MemoryStream();
        var buf = new byte[4096];
        for (int n; (n = await s.ReadAsync(buf)) > 0;) { ms.Write(buf, 0, n); if (ms.Length > 65536) throw new InvalidDataException("The update's details aren't valid"); }
        return ms.ToArray();
    }

    /// <summary>A running program can be renamed, so the new one goes in next to it and takes over at the next start.</summary>
    private static void Swap(string fresh, Version v)
    {
        if (File.Exists(OldExe)) File.Delete(OldExe);
        string next = Install.Exe + ".new";
        File.Copy(fresh, next, true);
        File.Move(Install.Exe, OldExe);
        try { File.Move(next, Install.Exe); }
        catch { File.Move(OldExe, Install.Exe); throw; }
        File.Delete(fresh);
        File.WriteAllText(TrialFile, v.ToString(3) + " 0");
        Install.WriteUninstallEntry(v);
    }

    /// <summary>Before the window opens: a new version that failed to open twice is swapped back for the last one that worked.</summary>
    public static bool RolledBack()
    {
        try
        {
            if (!Install.IsInstalledCopy || !File.Exists(TrialFile)) return false;
            var t = File.ReadAllText(TrialFile).Split(' ');
            if (t[0] != Current.ToString(3)) return false;
            int tries = int.Parse(t[1]);
            if (tries < 2 || !File.Exists(OldExe)) { File.WriteAllText(TrialFile, t[0] + " " + (tries + 1)); return false; }
            File.Move(Install.Exe, Install.Exe + ".bad", true);
            File.Move(OldExe, Install.Exe);
            File.Delete(TrialFile);
            File.WriteAllText(SkipFile, t[0]);
            Program.Log("Update " + t[0] + " wouldn't open, so the last version was put back");
            Restart();
            return true;
        }
        catch (Exception e) { Program.Log("Update check at start: " + e.Message); return false; }
    }

    /// <summary>The page opened, so this version works and the old one can go.</summary>
    public static void Opened()
    {
        if (!Install.IsInstalledCopy) return;
        try
        {
            bool trial = File.Exists(TrialFile);
            if (trial && !File.ReadAllText(TrialFile).StartsWith(Current.ToString(3) + " ")) return;
            if (trial) File.Delete(TrialFile);
            foreach (var f in new[] { OldExe, Install.Exe + ".bad", Install.Exe + ".new" }) if (File.Exists(f)) File.Delete(f);
        }
        catch (Exception e) { Program.Log("Update tidy: " + e.Message); }
    }

    public static void Restart() => Process.Start(new ProcessStartInfo(Install.Exe, "--after " + Environment.ProcessId) { UseShellExecute = false });
}
