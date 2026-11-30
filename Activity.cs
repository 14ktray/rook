using System;
using System.Linq;
using System.Text.Json.Nodes;

namespace Amethyst.Arcade;

/// <summary>
/// Turns the page's Discord options into a Rich Presence activity: Playing / Listening to / Watching / Competing in,
/// two text lines, party size, an elapsed or countdown timer, picture and up to two buttons.
/// </summary>
public static class Activity
{
    // Placeholders a stand-in app swaps for real times when it starts.
    public const long StartMark = 1111111111, EndMark = 2222222222;

    static string Text(JsonNode? o, string key, int max = 128)
    {
        string s = (o?[key]?.ToString() ?? "").Trim();
        if (s.Length > max) s = s[..max];
        return s.Length >= 2 ? s : "";      // Discord refuses 1-character lines
    }
    static int Int(JsonNode? o, string key, int fallback) => int.TryParse(o?[key]?.ToString(), out int v) ? v : fallback;

    public static string Name(JsonNode? o, string fallback = "Game") => Text(o, "name") is { Length: > 0 } n ? n : fallback;
    public static int Type(JsonNode? o) => Int(o, "type", 0) is var t && (t == 0 || t == 2 || t == 3 || t == 5) ? t : 0;
    /// <summary>"Started 40 minutes ago": how far back the elapsed timer begins.</summary>
    public static int AgoSeconds(JsonNode? o) => o?["timer"]?.ToString() is "elapsed" or null ? Math.Clamp(Int(o, "ago", 0), 0, 99 * 60) * 60 : 0;
    public static int CountdownSeconds(JsonNode? o) => o?["timer"]?.ToString() == "countdown" ? Math.Clamp(Int(o, "minutes", 30), 1, 24 * 60) * 60 : 0;

    /// <param name="start">Unix seconds the activity began (or StartMark for a stand-in, which fills it in itself).</param>
    public static JsonObject Build(JsonNode? o, long start)
    {
        string name = Name(o);
        var a = new JsonObject
        {
            ["name"] = name,
            ["type"] = Type(o),
            ["status_display_type"] = o?["show"]?.ToString() switch { "details" => 2, "state" => 1, _ => 0 },
        };
        if (Text(o, "details") is { Length: > 0 } d) a["details"] = d;
        if (Text(o, "state") is { Length: > 0 } s) a["state"] = s;
        switch (o?["timer"]?.ToString())
        {
            case "none": break;
            case "countdown":
                a["timestamps"] = new JsonObject { ["start"] = start, ["end"] = start == StartMark ? EndMark : start + CountdownSeconds(o) };
                break;
            default:
                a["timestamps"] = new JsonObject { ["start"] = start == StartMark ? StartMark : start - AgoSeconds(o) };
                break;
        }
        if (o?["party"]?.GetValue<bool>() == true)
        {
            int max = Math.Clamp(Int(o, "partyMax", 4), 1, 999), cur = Math.Clamp(Int(o, "partyCur", 1), 1, max);
            a["party"] = new JsonObject { ["id"] = "amethyst-" + Guid.NewGuid().ToString("N")[..12], ["size"] = new JsonArray(cur, max) };
        }
        string image = o?["image"]?.ToString() ?? "";
        if (image.StartsWith("https://"))
            a["assets"] = new JsonObject { ["large_image"] = image, ["large_text"] = Text(o, "imageText") is { Length: > 0 } it ? it : name };
        var buttons = new JsonArray();
        foreach (var b in (o?["buttons"] as JsonArray ?? new JsonArray()).Take(2))
        {
            string label = (b?["label"]?.ToString() ?? "").Trim(), url = (b?["url"]?.ToString() ?? "").Trim();
            if (label.Length is >= 1 and <= 32 && url.StartsWith("https://") && url.Length <= 512) buttons.Add(new JsonObject { ["label"] = label, ["url"] = url });
        }
        if (buttons.Count > 0) a["buttons"] = buttons;
        return a;
    }
}
