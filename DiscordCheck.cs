using System;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;
using System.Threading.Tasks;

namespace Amethyst.Arcade;

/// <summary>Checks a Discord application ID with the Discord app on this PC (the same handshake the stand-ins do).</summary>
public static class DiscordCheck
{
    public static Task<object> Test(string id) => Task.Run<object>(() =>
    {
        if (id.Length is < 17 or > 20) return new { ok = false, message = "That isn't an application ID: they're 17 to 20 digits long" };
        for (int i = 0; i < 10; i++)
        {
            using var pipe = new NamedPipeClientStream(".", "discord-ipc-" + i, PipeDirection.InOut);
            try { pipe.Connect(300); } catch { continue; }
            byte[] body = Encoding.UTF8.GetBytes("{\"v\":1,\"client_id\":\"" + id + "\"}");
            pipe.Write(BitConverter.GetBytes(0)); pipe.Write(BitConverter.GetBytes(body.Length)); pipe.Write(body); pipe.Flush();
            var head = new byte[8];
            if (!ReadAll(pipe, head)) return new { ok = false, message = "Discord closed the connection: it doesn't know that application ID" };
            var reply = new byte[BitConverter.ToInt32(head, 4)];
            ReadAll(pipe, reply);
            var json = JsonNode.Parse(Encoding.UTF8.GetString(reply));
            if (json?["evt"]?.ToString() == "READY")
            {
                var user = json["data"]?["user"];
                return new { ok = true, message = "Works. Connected to Discord as " + (user?["global_name"]?.ToString() ?? user?["username"]?.ToString() ?? "you") };
            }
            return new { ok = false, message = "Discord said: " + (json?["message"]?.ToString() ?? json?["data"]?["message"]?.ToString() ?? "it doesn't know that application ID") };
        }
        return new { ok = false, message = "Discord isn't open on this PC" };
    });

    private static bool ReadAll(NamedPipeClientStream pipe, byte[] buffer)
    {
        int got = 0;
        while (got < buffer.Length)
        {
            int n = pipe.Read(buffer, got, buffer.Length - got);
            if (n <= 0) return false;
            got += n;
        }
        return true;
    }
}
