using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net.Http;
using System.Text;
using System.Threading.Tasks;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>The Steam account signed in on this PC and its friends list, read from Steam's own files (no password, no key).</summary>
public static class SteamAccount
{
    private const long Base = 76561197960265728;

    public static object? Read()
    {
        try
        {
            string? steam = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Valve\Steam", "SteamPath", null) as string;
            if (steam == null) return null;
            steam = steam.Replace('/', '\\');
            string users = Path.Combine(steam, "config", "loginusers.vdf");
            if (!File.Exists(users)) return null;
            var all = Vdf.Parse(File.ReadAllText(users)).GetValueOrDefault("users") as Dictionary<string, object>;
            if (all == null || all.Count == 0) return null;
            // The account Steam signs in with: "MostRecent", else auto sign-in, else the newest.
            var pick = all
                .Select(kv => (id: kv.Key, d: kv.Value as Dictionary<string, object> ?? new()))
                .OrderByDescending(u => u.d.GetValueOrDefault("MostRecent") as string == "1")
                .ThenByDescending(u => u.d.GetValueOrDefault("AutoLogin") as string == "1")
                .ThenByDescending(u => long.TryParse(u.d.GetValueOrDefault("Timestamp") as string ?? u.d.GetValueOrDefault("timestamp") as string, out long t) ? t : 0)
                .First();
            if (!long.TryParse(pick.id, out long id64)) return null;
            long account = id64 - Base;
            var friends = new List<object>();
            string cfg = Path.Combine(steam, "userdata", account.ToString(), "config", "localconfig.vdf");
            if (File.Exists(cfg))
            {
                var root = Vdf.Parse(File.ReadAllText(cfg));
                var store = root.Values.OfType<Dictionary<string, object>>().FirstOrDefault() ?? root;
                if (store.GetValueOrDefault("friends") is Dictionary<string, object> fr)
                {
                    foreach (var (k, v) in fr)
                    {
                        if (!long.TryParse(k, out long acc) || acc == account || v is not Dictionary<string, object> f) continue;
                        friends.Add(new { id64 = (Base + acc).ToString(), name = f.GetValueOrDefault("name") as string ?? "" });
                    }
                }
            }
            return new { id64 = id64.ToString(), name = pick.d.GetValueOrDefault("PersonaName") as string ?? "", friends };
        }
        catch (Exception e)
        {
            Program.Log("Steam account: " + e.Message);
            return null;
        }
    }
}

/// <summary>Talks to the user's own leaderboard server (only the https address they typed in Settings).</summary>
public static class LeaderboardServer
{
    private static readonly HttpClient Client = new() { Timeout = TimeSpan.FromSeconds(15) };

    public static async Task<string> Send(string method, string url, string? body)
    {
        var uri = new Uri(url);
        if (uri.Scheme != "https") throw new InvalidOperationException("The leaderboard server must use https");
        using var req = new HttpRequestMessage(method == "POST" ? HttpMethod.Post : method == "DELETE" ? HttpMethod.Delete : HttpMethod.Get, uri);
        if (body != null) req.Content = new StringContent(body, Encoding.UTF8, "application/json");
        req.Headers.UserAgent.ParseAdd("Rook/1.0 (personal game launcher)");
        using var res = await Client.SendAsync(req);
        string text = await res.Content.ReadAsStringAsync();
        if (!res.IsSuccessStatusCode) throw new InvalidOperationException($"Server said {(int)res.StatusCode}");
        return text;
    }
}
