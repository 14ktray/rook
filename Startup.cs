using System;
using System.IO;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>Opening with Windows, for this Windows account only.</summary>
public static class Startup
{
    private static string Key => Install.Test != null ? @"Software\RookTestRun" : @"Software\Microsoft\Windows\CurrentVersion\Run";
    // Where Task Manager and Settings keep what you've switched off there.
    private static string Approved => Install.Test != null ? @"Software\RookTestRun\Approved" : @"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
    private const string Name = "Rook";

    public static bool On
    {
        get
        {
            try
            {
                using var k = Registry.CurrentUser.OpenSubKey(Key);
                if (k?.GetValue(Name) is not string cmd || cmd.Length < 3) return false;
                string exe = cmd[0] == '"' ? cmd[1..Math.Max(1, cmd.IndexOf('"', 1))] : cmd.Split(" --")[0];
                if (!File.Exists(exe)) return false;
                using var a = Registry.CurrentUser.OpenSubKey(Approved);
                return !(a?.GetValue(Name) is byte[] { Length: > 0 } b && (b[0] & 1) == 1);
            }
            catch (Exception e) { Program.Log("Startup: " + e.Message); return false; }
        }
    }

    public static bool Set(bool on, string? exe = null)
    {
        using (var k = Registry.CurrentUser.CreateSubKey(Key))
        {
            if (on) k.SetValue(Name, "\"" + (exe ?? (Install.Existing ? Install.Exe : Environment.ProcessPath!)) + "\" --startup");
            else k.DeleteValue(Name, false);
        }
        // Switching it on here also undoes having switched it off in Task Manager.
        using var a = Registry.CurrentUser.OpenSubKey(Approved, true);
        a?.DeleteValue(Name, false);
        return On;
    }

    /// <summary>When uninstalling: only Rook's own entry, and only if it opens the installed copy.</summary>
    public static void RemoveInstalled()
    {
        using var k = Registry.CurrentUser.OpenSubKey(Key, true);
        if (k?.GetValue(Name) is string cmd && cmd.Contains(Install.Exe, StringComparison.OrdinalIgnoreCase)) Set(false);
    }
}
