using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>
/// Which Steam and Epic accounts belong to the person using this Windows account. Both launchers keep their files in folders
/// everyone on the PC can read, so without this a second Windows account would see the first one's games, hours and friends.
/// </summary>
public static class SteamUser
{
    private const long Base = 76561197960265728;

    // Tests stand in their own key for Steam's, so no real account is touched.
    private static readonly string Key = Install.Test != null && Environment.GetEnvironmentVariable("ROOK_TEST_STEAM") is { Length: > 0 } k ? k : @"Software\Valve\Steam";
    private static object? Value(string name, string sub = "") { using var key = Registry.CurrentUser.OpenSubKey(sub.Length > 0 ? Key + "\\" + sub : Key); return key?.GetValue(name); }
    private static string Remembered => Path.Combine(Program.Root, "steam-account.txt");

    public static string? Folder => Value("SteamPath") is string s && Directory.Exists(s) ? s.Replace('/', '\\') : null;

    /// <summary>The Steam account (its 32-bit number) this Windows account signs in with, or 0 when it has none.</summary>
    public static long Account
    {
        get
        {
            try
            {
                string? steam = Folder;
                if (steam == null) return 0;
                // Signed in right now. Remembered, for people who don't let Steam remember them.
                if (Value("ActiveUser", "ActiveProcess") is int active && active != 0)
                {
                    long now = (uint)active;
                    try { if (!File.Exists(Remembered) || File.ReadAllText(Remembered) != now.ToString()) { Directory.CreateDirectory(Program.Root); File.WriteAllText(Remembered, now.ToString()); } } catch { }
                    return now;
                }
                var all = Logins(steam);
                if (Value("AutoLoginUser") is string login && login.Length > 0)
                {
                    var match = all.FirstOrDefault(u => string.Equals(u.d.GetValueOrDefault("AccountName") as string, login, StringComparison.OrdinalIgnoreCase));
                    if (match.id > 0) return match.id - Base;
                }
                if (File.Exists(Remembered) && long.TryParse(File.ReadAllText(Remembered), out long before) && all.Any(u => u.id - Base == before)) return before;
                // Nobody else uses this PC, so Steam's last account can only be theirs.
                if (Profiles() == 1 && all.Count > 0) return all.OrderByDescending(u => u.d.GetValueOrDefault("MostRecent") as string == "1").ThenByDescending(u => long.TryParse(u.d.GetValueOrDefault("Timestamp") as string, out long t) ? t : 0).First().id - Base;
            }
            catch (Exception e) { Program.Log("Steam user: " + e.Message); }
            return 0;
        }
    }

    public static string Name(long account) { try { return Folder is { } s ? Logins(s).FirstOrDefault(u => u.id - Base == account).d?.GetValueOrDefault("PersonaName") as string ?? "" : ""; } catch { return ""; } }

    private static List<(long id, Dictionary<string, object> d)> Logins(string steam)
    {
        string file = Path.Combine(steam, "config", "loginusers.vdf");
        if (!File.Exists(file)) return new();
        var users = Vdf.Parse(File.ReadAllText(file)).GetValueOrDefault("users") as Dictionary<string, object> ?? new();
        return users.Where(kv => long.TryParse(kv.Key, out _)).Select(kv => (long.Parse(kv.Key), kv.Value as Dictionary<string, object> ?? new())).ToList();
    }

    /// <summary>How many people's accounts this PC has. If that can't be read, assume more than one.</summary>
    private static int Profiles()
    {
        if (Install.Test != null && Value("TestProfiles") is int fake) return fake;
        using var list = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion\ProfileList");
        return list?.GetSubKeyNames().Count(s => s.StartsWith("S-1-5-21-") || s.StartsWith("S-1-12-1-")) ?? 2;
    }

    /// <summary>Whether an installed game is this account's: it installed it, or has it in its own list.</summary>
    public static bool Mine(Dictionary<string, object> state, long account, ICollection<string> list) =>
        account > 0 && (state.GetValueOrDefault("LastOwner") as string == (Base + account).ToString() || list.Contains(state.GetValueOrDefault("appid") as string ?? ""));

    /// <summary>Whether this Windows account has used the Epic launcher.</summary>
    public static bool UsesEpic => Install.Test != null && Value("TestEpic") is int e ? e == 1
        : Directory.Exists(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EpicGamesLauncher", "Saved"));
}
