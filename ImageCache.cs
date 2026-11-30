using System;
using System.Collections.Concurrent;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace Amethyst.Arcade;

/// <summary>
/// Every picture the page shows goes through here (as https://img.amethyst.local/?u=...): fetched once over many
/// parallel HTTP/2 connections, then kept on disk so it appears instantly next time, even offline.
/// </summary>
public static class ImageCache
{
    private static readonly string Dir = Path.Combine(Program.Root, "images");
    private const long MaxBytes = 600L * 1024 * 1024;
    private static readonly HttpClient Client = new(new SocketsHttpHandler
    {
        MaxConnectionsPerServer = 24,
        EnableMultipleHttp2Connections = true,
        AutomaticDecompression = DecompressionMethods.All,
        PooledConnectionLifetime = TimeSpan.FromMinutes(10),
        ConnectTimeout = TimeSpan.FromSeconds(8),
    })
    { Timeout = TimeSpan.FromSeconds(25), DefaultRequestVersion = HttpVersion.Version20, DefaultVersionPolicy = HttpVersionPolicy.RequestVersionOrLower };
    private static readonly string[] Hosts =
    {
        "shared.akamai.steamstatic.com", "cdn.akamai.steamstatic.com", "store-images.s-microsoft.com", "upload.wikimedia.org", "thumb.wikimedia.org",
        "www.google.com", "t0.gstatic.com", "t1.gstatic.com", "t2.gstatic.com", "t3.gstatic.com", "icons.duckduckgo.com", "www.cheapshark.com",
        "steamcdn-a.akamaihd.net", "cdn.cloudflare.steamstatic.com", "i.ytimg.com",
        "shared.fastly.steamstatic.com", "sttc.gamersgate.com", "images.greenmangaming.com", "cdn.fanatical.com", "www.indiegalacdn.com", "cdn1.epicgames.com",
        "cdn2.unrealengine.com", "avatars.steamstatic.com", "avatars.fastly.steamstatic.com", "avatars.akamai.steamstatic.com", "avatars.cloudflare.steamstatic.com", "store.ubisoft.com", "cdn.humblebundle.com", "images.gog-statics.com", "www.gamerpower.com",
    };
    // Two requests for the same picture at once share one download.
    private static readonly ConcurrentDictionary<string, Task<(byte[] data, string type)?>> InFlight = new();
    private static readonly SemaphoreSlim WikiGate = new(6);
    private static int Logged;

    static ImageCache()
    {
        Client.DefaultRequestHeaders.UserAgent.ParseAdd("Rook/1.0 (personal game launcher)");
        Directory.CreateDirectory(Dir);
        // Trim the oldest pictures if the cache has grown past its size, in the background.
        Task.Run(() =>
        {
            try
            {
                var files = new DirectoryInfo(Dir).GetFiles().OrderByDescending(f => f.LastAccessTimeUtc).ToList();
                long total = 0;
                foreach (var f in files)
                {
                    total += f.Length;
                    if (total > MaxBytes) f.Delete();
                }
            }
            catch (Exception e)
            {
                Program.Log("Image cache trim: " + e.Message);
            }
        });
    }

    public static bool Allowed(string url) => Uri.TryCreate(url, UriKind.Absolute, out var u) && u.Scheme == "https" && Hosts.Contains(u.Host);

    public static Task<(byte[] data, string type)?> Get(string url) => InFlight.GetOrAdd(url, Load);

    private static async Task<(byte[] data, string type)?> Load(string url)
    {
        try
        {
            string key = Convert.ToHexString(SHA1.HashData(Encoding.UTF8.GetBytes(url)));
            string file = Path.Combine(Dir, key);
            if (File.Exists(file))
            {
                var bytes = await File.ReadAllBytesAsync(file);
                return (bytes, Sniff(bytes));
            }
            if (!Allowed(url)) return null;
            // Wikimedia's picture servers turn away apps that ask for too much at once: a few at a time, with retries.
            bool wiki = url.Contains("wikimedia.org");
            if (wiki) await WikiGate.WaitAsync();
            byte[] data;
            string? type;
            try
            {
                HttpResponseMessage? response = null;
                for (int attempt = 0; ; attempt++)
                {
                    response?.Dispose();
                    response = await Client.GetAsync(url);
                    if ((int)response.StatusCode == 429 && attempt < 3) { await Task.Delay(new[] { 1500, 4000, 8000 }[attempt]); continue; }
                    break;
                }
                using (response)
                {
                    if (!response.IsSuccessStatusCode) { if (Logged++ < 40) Program.Log($"Image {(int)response.StatusCode} {url}"); return null; }
                    data = await response.Content.ReadAsByteArrayAsync();
                    type = response.Content.Headers.ContentType?.MediaType;
                }
            }
            finally
            {
                if (wiki) WikiGate.Release();
            }
            if (data.Length == 0) return null;
            _ = File.WriteAllBytesAsync(file + ".tmp", data).ContinueWith(_ => { try { File.Move(file + ".tmp", file, true); } catch { } });
            return (data, type ?? Sniff(data));
        }
        catch (Exception e)
        {
            Program.Log("Image " + url + ": " + e.Message);
            return null;
        }
        finally
        {
            _ = Task.Delay(2000).ContinueWith(_ => InFlight.TryRemove(url, out var _));
        }
    }

    private static string Sniff(byte[] b) =>
        b.Length > 4 && b[0] == 0x89 && b[1] == 0x50 ? "image/png" :
        b.Length > 3 && b[0] == 0xFF && b[1] == 0xD8 ? "image/jpeg" :
        b.Length > 12 && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P' ? "image/webp" :
        b.Length > 3 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F' ? "image/gif" :
        b.Length > 4 && b[0] == 0 && b[1] == 0 && b[2] == 1 && b[3] == 0 ? "image/x-icon" : "application/octet-stream";

    public static object Clear()
    {
        foreach (var f in Directory.GetFiles(Dir)) { try { File.Delete(f); } catch { } }
        return true;
    }
}
