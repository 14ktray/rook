using System;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Threading;

namespace Amethyst.Arcade;

/// <summary>
/// Discord mode: Arcade itself shows "Playing <game>" on your Discord profile through Rich Presence (the same
/// local connection games use), without a desktop stand-in. One activity at a time; it clears when you stop it or
/// close Arcade, and reconnects by itself if Discord restarts.
/// </summary>
public static class DiscordPresence
{
    private static readonly object Gate = new();
    private static Thread? worker;
    private static string clientId = "";
    private static JsonObject? activity;
    private static int version;
    public static string Status { get; private set; } = "Off";
    public static string Game => activity?["name"]?.ToString() ?? "";
    public static int Kind => (int?)activity?["type"] ?? 0;
    public static long Since { get; private set; }

    public static object Set(string id, JsonNode? options)
    {
        if (id.Length is < 17 or > 20) throw new InvalidOperationException("Discord application ID is missing");
        lock (Gate)
        {
            Since = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
            activity = Activity.Build(options, Since);
            Since -= Activity.AgoSeconds(options);
            bool newId = clientId != id;
            clientId = id;
            version++;
            Status = "Connecting to Discord...";
            if (worker == null)
            {
                worker = new Thread(Loop) { IsBackground = true, Name = "Discord presence" };
                worker.Start();
            }
            else if (newId) current?.Dispose();
        }
        return Snapshot();
    }

    public static object Clear()
    {
        lock (Gate)
        {
            activity = null;
            version++;
            Status = "Off";
        }
        return Snapshot();
    }

    public static object Snapshot() => new { game = Game, kind = Kind, status = Status, since = Since, on = activity != null };

    private static NamedPipeClientStream? current;

    private static void Loop()
    {
        string connectedId = "";
        int sent = -1;
        while (true)
        {
            try
            {
                if (current == null || !current.IsConnected || connectedId != clientId)
                {
                    current?.Dispose();
                    current = null;
                    if (activity == null) { Thread.Sleep(500); continue; }
                    for (int i = 0; i < 10 && current == null; i++)
                    {
                        var p = new NamedPipeClientStream(".", "discord-ipc-" + i, PipeDirection.InOut);
                        try { p.Connect(300); current = p; } catch { p.Dispose(); }
                    }
                    if (current == null) { Status = "Discord isn't open"; Thread.Sleep(4000); continue; }
                    connectedId = clientId;
                    Send(current, 0, "{\"v\":1,\"client_id\":\"" + connectedId + "\"}");
                    if (!Receive(current).Contains("\"READY\"")) { Status = "Discord didn't accept the application ID"; current.Dispose(); current = null; Thread.Sleep(10000); continue; }
                    sent = -1;
                }
                int v = version;
                if (v != sent)
                {
                    JsonNode? a;
                    lock (Gate) a = activity?.DeepClone();
                    var cmd = new JsonObject
                    {
                        ["cmd"] = "SET_ACTIVITY",
                        ["args"] = new JsonObject { ["pid"] = Environment.ProcessId, ["activity"] = a },
                        ["nonce"] = Guid.NewGuid().ToString(),
                    };
                    Send(current!, 1, cmd.ToJsonString());
                    string reply = Receive(current!);
                    sent = v;
                    Status = a == null ? "Off" : reply.Contains("\"evt\":\"ERROR\"") ? "Discord refused it" : "Showing on Discord";
                    if (a == null) { current!.Dispose(); current = null; }
                }
                Thread.Sleep(400);
            }
            catch (Exception e)
            {
                Program.Log("Discord presence: " + e.Message);
                try { current?.Dispose(); } catch { }
                current = null;
                if (activity != null) Status = "Reconnecting to Discord...";
                Thread.Sleep(2000);
            }
        }
    }

    private static void Send(NamedPipeClientStream pipe, int op, string json)
    {
        byte[] body = Encoding.UTF8.GetBytes(json);
        pipe.Write(BitConverter.GetBytes(op));
        pipe.Write(BitConverter.GetBytes(body.Length));
        pipe.Write(body);
        pipe.Flush();
    }

    private static string Receive(NamedPipeClientStream pipe)
    {
        var head = new byte[8];
        Fill(pipe, head);
        var body = new byte[BitConverter.ToInt32(head, 4)];
        Fill(pipe, body);
        return Encoding.UTF8.GetString(body);
    }

    private static void Fill(NamedPipeClientStream pipe, byte[] buffer)
    {
        int got = 0;
        while (got < buffer.Length)
        {
            int n = pipe.Read(buffer, got, buffer.Length - got);
            if (n <= 0) throw new Exception("Discord closed the connection");
            got += n;
        }
    }
}
