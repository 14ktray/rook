using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

// Reads and sets the positions of the icons on the Windows desktop (through the desktop's own folder view).
public static class DesktopIcons
{
    [ComImport, Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")] class ShellWindowsClass { }
    [ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsIDispatch)]
    interface IShellWindows
    {
        [DispId(0x60020000)] int Count { get; }
        [DispId(0)] object Item(object index);
        [DispId(0x60020002)] object _NewEnum();
        [DispId(0x60020003)] void Register(object pid, int hwnd, int swClass, out int cookie);
        [DispId(0x60020004)] void RegisterPending(int threadId, ref object loc, ref object root, int swClass, out int cookie);
        [DispId(0x60020005)] void Revoke(int cookie);
        [DispId(0x60020006)] void OnNavigate(int cookie, ref object loc);
        [DispId(0x60020007)] void OnActivated(int cookie, bool active);
        [DispId(0x60020008)] [return: MarshalAs(UnmanagedType.IDispatch)] object FindWindowSW(ref object loc, ref object root, int swClass, out int hwnd, int options);
    }
    [ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IServiceProvider { [PreserveSig] int QueryService(ref Guid service, ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object obj); }
    [ComImport, Guid("000214E2-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellBrowser
    {
        void GetWindow(out IntPtr h); void ContextSensitiveHelp(bool f); void InsertMenusSB(IntPtr a, IntPtr b); void SetMenuSB(IntPtr a, IntPtr b, IntPtr c); void RemoveMenusSB(IntPtr a);
        void SetStatusTextSB(IntPtr a); void EnableModelessSB(bool a); void TranslateAcceleratorSB(IntPtr a, short b); void BrowseObject(IntPtr a, uint b); void GetViewStateStream(uint a, out IntPtr b);
        void GetControlWindow(uint a, out IntPtr b); void SendControlMsg(uint a, uint b, IntPtr c, IntPtr d, out IntPtr e);
        void QueryActiveShellView([MarshalAs(UnmanagedType.Interface)] out object view);
    }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }
    [ComImport, Guid("cde725b0-ccc9-4519-917e-325d72fab4ce"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFolderView
    {
        void GetCurrentViewMode(out uint mode); void SetCurrentViewMode(uint mode);
        void GetFolder(ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object folder);
        void Item(int index, out IntPtr pidl); void ItemCount(uint flags, out int count); void Items(uint flags, ref Guid riid, out IntPtr items);
        void GetSelectionMarkedItem(out int item); void GetFocusedItem(out int item);
        void GetItemPosition(IntPtr pidl, out POINT pt); void GetSpacing(ref POINT pt); void GetDefaultSpacing(out POINT pt); void GetAutoArrange();
        void SelectItem(int item, uint flags); void SelectAndPositionItems(uint count, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] pidls, [MarshalAs(UnmanagedType.LPArray)] POINT[] pts, uint flags);
    }
    [ComImport, Guid("1af3a467-214f-4298-908e-06b03e0b39f9"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IFolderView2
    {
        void GetCurrentViewMode(out uint mode); void SetCurrentViewMode(uint mode);
        void GetFolder(ref Guid riid, [MarshalAs(UnmanagedType.Interface)] out object folder);
        void Item(int index, out IntPtr pidl); void ItemCount(uint flags, out int count); void Items(uint flags, ref Guid riid, out IntPtr items);
        void GetSelectionMarkedItem(out int item); void GetFocusedItem(out int item);
        void GetItemPosition(IntPtr pidl, out POINT pt); void GetSpacing(ref POINT pt); void GetDefaultSpacing(out POINT pt); [PreserveSig] int GetAutoArrange();
        void SelectItem(int item, uint flags); void SelectAndPositionItems(uint count, [MarshalAs(UnmanagedType.LPArray)] IntPtr[] pidls, [MarshalAs(UnmanagedType.LPArray)] POINT[] pts, uint flags);
        void SetGroupBy(IntPtr key, bool asc); void GetGroupBy(out IntPtr key, out bool asc); void SetViewProperty(IntPtr pidl, IntPtr key, IntPtr v); void GetViewProperty(IntPtr pidl, IntPtr key, IntPtr v);
        void SetTileViewProperties(IntPtr pidl, string s); void SetExtendedTileViewProperties(IntPtr pidl, string s); void SetText(int what, string s);
        void SetCurrentFolderFlags(uint mask, uint flags); void GetCurrentFolderFlags(out uint flags);
    }
    [ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IShellFolder
    {
        void ParseDisplayName(IntPtr h, IntPtr b, [MarshalAs(UnmanagedType.LPWStr)] string name, IntPtr eaten, out IntPtr pidl, IntPtr attrs);
        void EnumObjects(IntPtr h, int flags, out IntPtr e); void BindToObject(IntPtr p, IntPtr b, ref Guid r, out IntPtr o); void BindToStorage(IntPtr p, IntPtr b, ref Guid r, out IntPtr o);
        [PreserveSig] int CompareIDs(IntPtr l, IntPtr a, IntPtr b); void CreateViewObject(IntPtr h, ref Guid r, out IntPtr o); void GetAttributesOf(uint c, IntPtr[] a, ref uint f);
        void GetUIObjectOf(IntPtr h, uint c, IntPtr[] a, ref Guid r, IntPtr x, out IntPtr o);
        void GetDisplayNameOf(IntPtr pidl, uint flags, IntPtr strret);
        void SetNameOf(IntPtr h, IntPtr p, string n, uint f, out IntPtr o);
    }
    [DllImport("shlwapi.dll", CharSet = CharSet.Unicode)] static extern int StrRetToBuf(IntPtr strret, IntPtr pidl, StringBuilder buf, int len);

    static IFolderView2 View()
    {
        var sw = (IShellWindows)new ShellWindowsClass();
        object loc = 0, root = Type.Missing; int hwnd;
        object disp = sw.FindWindowSW(ref loc, ref root, 8 /* SWC_DESKTOP */, out hwnd, 1 /* SWFO_NEEDDISPATCH */);
        var sp = (IServiceProvider)disp;
        Guid top = new Guid("4C96BE40-915C-11CF-99D3-00AA004AE837"), ib = typeof(IShellBrowser).GUID;
        object browser;
        Marshal.ThrowExceptionForHR(sp.QueryService(ref top, ref ib, out browser));
        object view;
        ((IShellBrowser)browser).QueryActiveShellView(out view);
        return (IFolderView2)view;
    }

    public class Icon { public string Name; public int X, Y; public IntPtr Pidl; }

    static List<Icon> Read(IFolderView2 v)
    {
        Guid isf = typeof(IShellFolder).GUID; object f;
        v.GetFolder(ref isf, out f);
        var folder = (IShellFolder)f;
        int count; v.ItemCount(2 /* SVGIO_ALLVIEW */, out count);
        var list = new List<Icon>();
        IntPtr strret = Marshal.AllocCoTaskMem(1024);
        for (int i = 0; i < count; i++)
        {
            IntPtr pidl; v.Item(i, out pidl);
            POINT pt; v.GetItemPosition(pidl, out pt);
            folder.GetDisplayNameOf(pidl, 0x0001 /* SHGDN_INFOLDER */ | 0x8000 /* FORPARSING */, strret);
            var sb = new StringBuilder(520); StrRetToBuf(strret, pidl, sb, sb.Capacity);
            list.Add(new Icon { Name = sb.ToString(), X = pt.X, Y = pt.Y, Pidl = pidl });
        }
        Marshal.FreeCoTaskMem(strret);
        return list;
    }

    /// <summary>Every icon as "name|x|y", one per line.</summary>
    public static string List()
    {
        var v = View();
        var sb = new StringBuilder();
        POINT sp = new POINT(); v.GetSpacing(ref sp);
        sb.AppendLine("#spacing|" + sp.X + "|" + sp.Y + "|auto=" + (v.GetAutoArrange() == 0 ? "on" : "off"));
        foreach (var i in Read(v)) sb.AppendLine(i.Name + "|" + i.X + "|" + i.Y);
        return sb.ToString();
    }

    /// <summary>Moves icons: lines of "name|x|y". Turns off auto-arrange first so they stay put.</summary>
    public static int Place(string layout)
    {
        var v = View();
        v.SetCurrentFolderFlags(0x1 /* FWF_AUTOARRANGE */, 0);
        var byName = new Dictionary<string, Icon>(StringComparer.OrdinalIgnoreCase);
        foreach (var i in Read(v)) byName[i.Name] = i;
        var pidls = new List<IntPtr>(); var pts = new List<POINT>();
        foreach (var line in layout.Split('\n'))
        {
            var parts = line.Trim().Split('|');
            if (parts.Length != 3) continue;
            Icon icon;
            if (!byName.TryGetValue(parts[0], out icon)) continue;
            pidls.Add(icon.Pidl); pts.Add(new POINT { X = int.Parse(parts[1]), Y = int.Parse(parts[2]) });
        }
        for (int i = 0; i < pidls.Count; i++)
            v.SelectAndPositionItems(1, new[] { pidls[i] }, new[] { pts[i] }, 0 /* SVSI_DESELECT */ | 4 /* SVSI_DESELECTOTHERS */ );
        v.SelectItem(-1, 4);
        return pidls.Count;
    }
}
