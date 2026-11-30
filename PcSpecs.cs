using System;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using Microsoft.Win32;

namespace Amethyst.Arcade;

/// <summary>What this PC has, for "Can you run it?": CPU, graphics card, memory, free space and Windows version.</summary>
public static class PcSpecs
{
    [StructLayout(LayoutKind.Sequential)]
    private struct MEMORYSTATUSEX { public uint dwLength, dwMemoryLoad; public ulong ullTotalPhys, a, b, c, d, e, f; }
    [DllImport("kernel32.dll")] private static extern bool GlobalMemoryStatusEx(ref MEMORYSTATUSEX m);

    private static object? cached;

    public static object Read()
    {
        if (cached != null) return cached;
        string cpu = "";
        int mhz = 0;
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
            cpu = (k?.GetValue("ProcessorNameString") as string ?? "").Trim();
            mhz = k?.GetValue("~MHz") is int m ? m : 0;
        }
        catch
        {
        }
        // The graphics card with the most memory (the gaming card rather than the one built into the CPU).
        string gpu = "";
        double vram = 0;
        try
        {
            using var cls = Registry.LocalMachine.OpenSubKey(@"SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}");
            foreach (var sub in cls?.GetSubKeyNames() ?? Array.Empty<string>())
            {
                if (sub.Length != 4 || !char.IsDigit(sub[0])) continue;
                try
                {
                    using var k = cls!.OpenSubKey(sub);
                    if (k?.GetValue("DriverDesc") is not string name || name.Contains("Basic Display", StringComparison.OrdinalIgnoreCase) || name.Contains("Remote", StringComparison.OrdinalIgnoreCase)) continue;
                    long mem = k.GetValue("HardwareInformation.qwMemorySize") switch
                    {
                        long l => l,
                        byte[] b when b.Length >= 8 => BitConverter.ToInt64(b, 0),
                        byte[] b when b.Length >= 4 => BitConverter.ToUInt32(b, 0),
                        int i => (uint)i,
                        _ => 0,
                    };
                    if (mem == 0 && k.GetValue("HardwareInformation.MemorySize") is byte[] small && small.Length >= 4) mem = BitConverter.ToUInt32(small, 0);
                    if (gpu.Length == 0 || mem / 1073741824.0 > vram) { gpu = name.Trim(); vram = mem / 1073741824.0; }
                }
                catch
                {
                }
            }
        }
        catch
        {
        }
        var m2 = new MEMORYSTATUSEX { dwLength = (uint)Marshal.SizeOf<MEMORYSTATUSEX>() };
        GlobalMemoryStatusEx(ref m2);
        double ram = m2.ullTotalPhys / 1073741824.0;
        var drives = DriveInfo.GetDrives().Where(d => d.DriveType == DriveType.Fixed && d.IsReady).Select(d => new { name = d.Name.TrimEnd('\\'), free = d.AvailableFreeSpace / 1073741824.0 }).ToArray();
        string os = "Windows";
        try
        {
            using var k = Registry.LocalMachine.OpenSubKey(@"SOFTWARE\Microsoft\Windows NT\CurrentVersion");
            int build = int.TryParse(k?.GetValue("CurrentBuildNumber") as string, out var b) ? b : 0;
            os = (build >= 22000 ? "Windows 11" : "Windows 10") + " " + (k?.GetValue("DisplayVersion") as string ?? "");
        }
        catch
        {
        }
        cached = new
        {
            cpu, threads = Environment.ProcessorCount, mhz, gpu, vram = Math.Round(vram, 1), ram = Math.Round(ram), drives,
            freeBest = drives.Length > 0 ? Math.Round(drives.Max(d => d.free)) : 0, os = os.Trim(), x64 = Environment.Is64BitOperatingSystem,
        };
        return cached;
    }
}
