// Tells the island about volume, music, battery, notifications, microphone and
// camera use, and full screen apps. Writes one JSON object per line to stdout and reads commands from stdin.
// Built with the C# 5 compiler that ships with Windows (see build.ps1).
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using Microsoft.Win32;
using Microsoft.Win32.SafeHandles;
using Windows.Foundation;
using Windows.Media.Control;
using Windows.Storage.Streams;
using Windows.UI.Notifications;
using Windows.UI.Notifications.Management;

static class Out
{
    static readonly StreamWriter w = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = true };

    public static void Send(string json)
    {
        lock (w) { try { w.Write(json + "\n"); } catch (IOException) { Environment.Exit(0); } }
    }
    public static string Str(string s)
    {
        var b = new StringBuilder("\"");
        foreach (char c in s ?? "")
        {
            if (c == '"' || c == '\\') b.Append('\\').Append(c);
            else if (c < 32 || c == 0x2028 || c == 0x2029 || char.IsSurrogate(c)) b.Append("\\u").Append(((int)c).ToString("x4"));
            else b.Append(c);
        }
        return b.Append('"').ToString();
    }
    public static string Bool(bool v) { return v ? "true" : "false"; }
}

static class Async
{
    // Lets this compiler await Windows Runtime calls.
    public static Task<T> Go<T>(this IAsyncOperation<T> op)
    {
        var t = new TaskCompletionSource<T>();
        op.Completed = delegate(IAsyncOperation<T> o, AsyncStatus s)
        {
            try
            {
                if (s == AsyncStatus.Completed) t.TrySetResult(o.GetResults());
                else t.TrySetException(o.ErrorCode ?? new OperationCanceledException());
            }
            catch (Exception e) { t.TrySetException(e); }
        };
        return t.Task;
    }
}

// ------------------------------------------------------------------ volume
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator
{
    [PreserveSig] int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices);
    [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    [PreserveSig] int GetDevice([MarshalAs(UnmanagedType.LPWStr)] string id, out IMMDevice device);
    [PreserveSig] int RegisterEndpointNotificationCallback(IMMNotificationClient client);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice
{
    [PreserveSig] int Activate(ref Guid iid, int context, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int OpenPropertyStore(int access, out IPropertyStore store);
    [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
}
[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection
{
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int Item(int i, out IMMDevice device);
}
[StructLayout(LayoutKind.Sequential)] struct PropVariant { public short type, r1, r2, r3; public IntPtr value, value2; }

[ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore
{
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetAt(int i, out PropertyKey key);
    [PreserveSig] int GetValue(ref PropertyKey key, out PropVariant v);
}
[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume
{
    [PreserveSig] int RegisterControlChangeNotify(IAudioEndpointVolumeCallback c);
    [PreserveSig] int UnregisterControlChangeNotify(IAudioEndpointVolumeCallback c);
    [PreserveSig] int GetChannelCount(out uint n);
    [PreserveSig] int SetMasterVolumeLevel(float db, ref Guid ctx);
    [PreserveSig] int SetMasterVolumeLevelScalar(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolumeLevel(out float db);
    [PreserveSig] int GetMasterVolumeLevelScalar(out float v);
    [PreserveSig] int SetChannelVolumeLevel(uint ch, float db, ref Guid ctx);
    [PreserveSig] int SetChannelVolumeLevelScalar(uint ch, float v, ref Guid ctx);
    [PreserveSig] int GetChannelVolumeLevel(uint ch, out float db);
    [PreserveSig] int GetChannelVolumeLevelScalar(uint ch, out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
}
[ComImport, Guid("657804FA-D6AD-4496-8A60-352752AF4F89"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolumeCallback { [PreserveSig] int OnNotify(IntPtr data); }

[StructLayout(LayoutKind.Sequential)] struct PropertyKey { public Guid id; public int pid; }

[ComImport, Guid("7991EEC9-7E89-4D85-8390-6C703CEC60C0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMNotificationClient
{
    [PreserveSig] int OnDeviceStateChanged(IntPtr id, int state);
    [PreserveSig] int OnDeviceAdded(IntPtr id);
    [PreserveSig] int OnDeviceRemoved(IntPtr id);
    [PreserveSig] int OnDefaultDeviceChanged(int flow, int role, IntPtr id);
    [PreserveSig] int OnPropertyValueChanged(IntPtr id, PropertyKey key);
}

class Volume : IAudioEndpointVolumeCallback, IMMNotificationClient
{
    readonly IMMDeviceEnumerator devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
    readonly object gate = new object();
    IAudioEndpointVolume ep;
    Guid self = Guid.NewGuid();

    public Volume() { devices.RegisterEndpointNotificationCallback(this); Bind(); }

    void Bind()
    {
        lock (gate)
        {
            if (ep != null) ep.UnregisterControlChangeNotify(this);
            ep = null;
            IMMDevice d;
            object o;
            var iid = typeof(IAudioEndpointVolume).GUID;
            if (devices.GetDefaultAudioEndpoint(0, 1, out d) == 0 && d.Activate(ref iid, 23, IntPtr.Zero, out o) == 0)
            {
                ep = (IAudioEndpointVolume)o;
                ep.RegisterControlChangeNotify(this);
                float v; bool m;
                ep.GetMasterVolumeLevelScalar(out v);
                ep.GetMute(out m);
                Report(v, m, true);
                Out.Send("{\"type\":\"output\",\"name\":" + Out.Str(Name(d)) + "}");
            }
        }
    }
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant v);
    public static string Name(IMMDevice d, int kind = 2)
    {
        IPropertyStore store;
        PropVariant v;
        var key = new PropertyKey { id = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = kind }; // 2: "Headphones", 14: "Headphones (maker)"
        if (d.OpenPropertyStore(0, out store) != 0 || store.GetValue(ref key, out v) != 0) return "";
        string s = v.type == 31 ? Marshal.PtrToStringUni(v.value) : "";
        PropVariantClear(ref v);
        return s;
    }
    IAudioEndpointVolume Mic()
    {
        IMMDevice d;
        object o;
        var iid = typeof(IAudioEndpointVolume).GUID;
        return devices.GetDefaultAudioEndpoint(1, 2, out d) == 0 && d.Activate(ref iid, 23, IntPtr.Zero, out o) == 0 ? (IAudioEndpointVolume)o : null;
    }
    // "on", "off", or "" without a microphone
    public string MicState()
    {
        bool m;
        var mic = Mic();
        return mic == null || mic.GetMute(out m) != 0 ? "" : m ? "off" : "on";
    }
    public void ToggleMic()
    {
        bool m;
        var mic = Mic();
        if (mic != null && mic.GetMute(out m) == 0) mic.SetMute(!m, ref self);
    }
    static void Report(float v, bool muted, bool quiet)
    {
        Out.Send("{\"type\":\"volume\",\"level\":" + v.ToString("0.###", CultureInfo.InvariantCulture) + ",\"muted\":" + Out.Bool(muted) + ",\"quiet\":" + Out.Bool(quiet) + "}");
    }
    public void Set(float v)
    {
        lock (gate)
        {
            if (ep == null) return;
            bool m;
            if (v > 0 && ep.GetMute(out m) == 0 && m) ep.SetMute(false, ref self);
            ep.SetMasterVolumeLevelScalar(Math.Max(0, Math.Min(1, v)), ref self);
        }
    }
    public void ToggleMute()
    {
        lock (gate) { bool m; if (ep != null && ep.GetMute(out m) == 0) ep.SetMute(!m, ref self); }
    }
    public int OnNotify(IntPtr p)
    {
        // struct: GUID context, BOOL muted, float volume, ...
        var f = new float[1];
        Marshal.Copy(IntPtr.Add(p, 20), f, 0, 1);
        Report(f[0], Marshal.ReadInt32(p, 16) != 0, false);
        return 0;
    }
    public int OnDefaultDeviceChanged(int flow, int role, IntPtr id)
    {
        if (flow == 0 && role == 1) ThreadPool.QueueUserWorkItem(delegate { try { Bind(); } catch (COMException) { } });
        return 0;
    }
    public int OnDeviceStateChanged(IntPtr id, int state) { return 0; }
    public int OnDeviceAdded(IntPtr id) { return 0; }
    public int OnDeviceRemoved(IntPtr id) { return 0; }
    public int OnPropertyValueChanged(IntPtr id, PropertyKey key) { return 0; }
}

// ------------------------------------------------- volume of each app
[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2
{
    [PreserveSig] int GetAudioSessionControl(IntPtr id, int flags, out IntPtr c);
    [PreserveSig] int GetSimpleAudioVolume(IntPtr id, int flags, out IntPtr v);
    [PreserveSig] int GetSessionEnumerator(out IAudioSessionEnumerator e);
}
[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator
{
    [PreserveSig] int GetCount(out int n);
    [PreserveSig] int GetSession(int i, [MarshalAs(UnmanagedType.IUnknown)] out object session);
}
[ComImport, Guid("BFB7FF88-7239-4FC9-8FA2-07C950BE9C6D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2
{
    [PreserveSig] int GetState(out int state);
    [PreserveSig] int GetDisplayName(out IntPtr s);
    [PreserveSig] int SetDisplayName(IntPtr s, IntPtr ctx);
    [PreserveSig] int GetIconPath(out IntPtr s);
    [PreserveSig] int SetIconPath(IntPtr s, IntPtr ctx);
    [PreserveSig] int GetGroupingParam(out Guid g);
    [PreserveSig] int SetGroupingParam(IntPtr g, IntPtr ctx);
    [PreserveSig] int RegisterAudioSessionNotification(IntPtr e);
    [PreserveSig] int UnregisterAudioSessionNotification(IntPtr e);
    [PreserveSig] int GetSessionIdentifier(out IntPtr s);
    [PreserveSig] int GetSessionInstanceIdentifier(out IntPtr s);
    [PreserveSig] int GetProcessId(out int pid);
    [PreserveSig] int IsSystemSoundsSession();
}
[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume
{
    [PreserveSig] int SetMasterVolume(float v, ref Guid ctx);
    [PreserveSig] int GetMasterVolume(out float v);
    [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool m, ref Guid ctx);
    [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool m);
}
// Not documented, but what every sound switcher uses: Windows has no other way.
[ComImport, Guid("870AF99C-171D-4F9E-AF0D-E63DF40C2BC9")] class PolicyConfig { }
[ComImport, Guid("F8679F50-850A-41CF-9C72-430F290290C8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig
{
    [PreserveSig] int a(); [PreserveSig] int b(); [PreserveSig] int c(); [PreserveSig] int d(); [PreserveSig] int e();
    [PreserveSig] int f(); [PreserveSig] int g(); [PreserveSig] int h(); [PreserveSig] int i(); [PreserveSig] int j();
    [PreserveSig] int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
}

// Only looks at apps and outputs while the sound tab is open.
static class Mixer
{
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder s, ref int n);

    class App { public string name; public float level; public bool muted; }
    public static volatile bool On;
    static readonly object gate = new object();
    static readonly Dictionary<string, string> names = new Dictionary<string, string>();
    static string last;
    static Guid self = Guid.NewGuid();

    static void Free(object o) { if (o != null) Marshal.ReleaseComObject(o); }
    static string FileOf(int pid)
    {
        IntPtr h = OpenProcess(0x1000, false, pid);
        if (h == IntPtr.Zero) return null;
        int n = 1024;
        var s = new StringBuilder(n);
        bool ok = QueryFullProcessImageName(h, 0, s, ref n);
        CloseHandle(h);
        return ok ? s.ToString() : null;
    }
    static string NameOf(string file)
    {
        string name;
        if (names.TryGetValue(file, out name)) return name;
        try { name = FileVersionInfo.GetVersionInfo(file).FileDescription; } catch (IOException) { }
        if (string.IsNullOrWhiteSpace(name)) name = Path.GetFileNameWithoutExtension(file);
        return names[file] = name.Trim();
    }
    // Calls back for everything that plays, or recently played, on the current output.
    static void Each(IMMDeviceEnumerator devices, Action<string, ISimpleAudioVolume> fn)
    {
        IMMDevice d = null;
        object o = null;
        IAudioSessionEnumerator e = null;
        int n;
        var iid = typeof(IAudioSessionManager2).GUID;
        try
        {
            if (devices.GetDefaultAudioEndpoint(0, 1, out d) != 0 || d.Activate(ref iid, 23, IntPtr.Zero, out o) != 0) return;
            if (((IAudioSessionManager2)o).GetSessionEnumerator(out e) != 0 || e.GetCount(out n) != 0) return;
            for (int i = 0; i < n; i++)
            {
                object session;
                if (e.GetSession(i, out session) != 0) continue;
                try
                {
                    var c = (IAudioSessionControl2)session;
                    int state, pid;
                    if (c.GetState(out state) != 0 || state == 2) continue; // the app has closed
                    string key = "system";
                    if (c.IsSystemSoundsSession() != 0 && (c.GetProcessId(out pid) < 0 || (key = FileOf(pid)) == null)) continue;
                    fn(key, (ISimpleAudioVolume)session);
                }
                finally { Free(session); }
            }
        }
        finally { Free(e); Free(o); Free(d); }
    }
    static void With(Action<IMMDeviceEnumerator> fn)
    {
        lock (gate)
        {
            var devices = (IMMDeviceEnumerator)new MMDeviceEnumerator();
            try { fn(devices); }
            catch (COMException) { } // a device was just unplugged
            catch (InvalidCastException) { }
            finally { Free(devices); }
        }
    }
    public static void Open() { last = null; On = true; Send(); }
    public static void Send()
    {
        With(delegate(IMMDeviceEnumerator devices)
        {
            var apps = new Dictionary<string, App>();
            Each(devices, delegate(string key, ISimpleAudioVolume v)
            {
                float level; bool muted; App a;
                if (v.GetMasterVolume(out level) != 0 || v.GetMute(out muted) != 0) return;
                if (!apps.TryGetValue(key, out a)) apps[key] = new App { name = key == "system" ? "System sounds" : NameOf(key), level = level, muted = muted };
                else { a.level = Math.Max(a.level, level); a.muted &= muted; } // one app can have several
            });
            var b = new StringBuilder("{\"type\":\"sound\",\"outputs\":[");
            IMMDevice d;
            IMMDeviceCollection all;
            string id, current = "";
            int n;
            if (devices.GetDefaultAudioEndpoint(0, 1, out d) == 0) { d.GetId(out current); Free(d); }
            if (devices.EnumAudioEndpoints(0, 1, out all) == 0)
            {
                all.GetCount(out n);
                for (int i = 0; i < n; i++)
                {
                    if (all.Item(i, out d) != 0) continue;
                    d.GetId(out id);
                    b.Append(b[b.Length - 1] == '[' ? "" : ",").Append("{\"id\":").Append(Out.Str(id)).Append(",\"name\":").Append(Out.Str(Volume.Name(d, 14))).Append(",\"on\":").Append(Out.Bool(id == current)).Append('}');
                    Free(d);
                }
                Free(all);
            }
            b.Append("],\"apps\":[");
            foreach (var a in apps)
                b.Append(b[b.Length - 1] == '[' ? "" : ",").Append("{\"key\":").Append(Out.Str(a.Key)).Append(",\"name\":").Append(Out.Str(a.Value.name)).Append(",\"level\":")
                    .Append(a.Value.level.ToString("0.##", CultureInfo.InvariantCulture)).Append(",\"muted\":").Append(Out.Bool(a.Value.muted)).Append('}');
            string s = b.Append("]}").ToString();
            if (s != last) Out.Send(last = s);
        });
    }
    public static void Set(string key, float level)
    {
        With(delegate(IMMDeviceEnumerator devices)
        {
            Each(devices, delegate(string k, ISimpleAudioVolume v)
            {
                if (k != key) return;
                v.SetMasterVolume(Math.Max(0, Math.Min(1, level)), ref self);
                if (level > 0) v.SetMute(false, ref self);
            });
        });
    }
    public static void Mute(string key, bool on)
    {
        With(delegate(IMMDeviceEnumerator devices)
        {
            Each(devices, delegate(string k, ISimpleAudioVolume v) { if (k == key) v.SetMute(on, ref self); });
        });
        Send();
    }
    public static void Output(string id)
    {
        lock (gate)
        {
            var p = (IPolicyConfig)new PolicyConfig();
            for (int role = 0; role < 3; role++) p.SetDefaultEndpoint(id, role);
            Free(p);
        }
        Send();
    }
}

// -------------------------------------------------- installed apps, icons
[ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItem
{
    [PreserveSig] int BindToHandler(IntPtr ctx, ref Guid handler, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [PreserveSig] int GetParent(out IShellItem parent);
    [PreserveSig] int GetDisplayName(uint kind, [MarshalAs(UnmanagedType.LPWStr)] out string name);
}
[ComImport, Guid("70629033-E363-4A28-A567-0DB78006E6D7"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IEnumShellItems { [PreserveSig] int Next(int n, out IShellItem item, out int got); }
[StructLayout(LayoutKind.Sequential)] struct Size { public int w, h; }
[ComImport, Guid("BCC18B79-BA16-442F-80C4-8A59C30C463B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IShellItemImageFactory { [PreserveSig] int GetImage(Size size, int flags, out IntPtr bitmap); }

// The list behind the Start menu, both classic and Store apps. Only read when search is opened.
static class Apps
{
    [StructLayout(LayoutKind.Sequential)] struct Header { public int size, w, h; public short planes, bits; public int a, b, c, d, e, f; }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHCreateItemFromParsingName(string name, IntPtr ctx, ref Guid iid, [MarshalAs(UnmanagedType.IUnknown)] out object o);
    [DllImport("gdi32.dll")] static extern int GetDIBits(IntPtr dc, IntPtr bitmap, int start, int lines, byte[] bits, ref Header h, int usage);
    [DllImport("gdi32.dll")] static extern bool DeleteObject(IntPtr o);
    [DllImport("user32.dll")] static extern IntPtr GetDC(IntPtr h);
    [DllImport("user32.dll")] static extern int ReleaseDC(IntPtr h, IntPtr dc);

    // The shell wants a thread of its own; it ends when the work is done.
    static void Run(ThreadStart work)
    {
        var t = new Thread(delegate()
        {
            try { work(); }
            catch (Exception e) { Out.Send("{\"type\":\"error\",\"where\":\"apps\",\"message\":" + Out.Str(e.Message) + "}"); }
        }, 512 * 1024) { IsBackground = true };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
    }
    public static void List() { Run(SendList); }
    static void SendList()
    {
        object folder, list;
        Guid item = typeof(IShellItem).GUID, handler = new Guid("94F60519-2850-4924-AA5A-D15E84868039"), items = typeof(IEnumShellItems).GUID;
        if (SHCreateItemFromParsingName("shell:AppsFolder", IntPtr.Zero, ref item, out folder) != 0) return;
        if (((IShellItem)folder).BindToHandler(IntPtr.Zero, ref handler, ref items, out list) != 0) return;
        var b = new StringBuilder("{\"type\":\"apps\",\"apps\":[");
        IShellItem i;
        int got;
        while (((IEnumShellItems)list).Next(1, out i, out got) == 0 && got == 1)
        {
            string name, id;
            if (i.GetDisplayName(0, out name) == 0 && i.GetDisplayName(0x80018001, out id) == 0)
                b.Append(b[b.Length - 1] == '[' ? "" : ",").Append("{\"id\":").Append(Out.Str(id)).Append(",\"name\":").Append(Out.Str(name)).Append('}');
            Marshal.ReleaseComObject(i);
        }
        Marshal.ReleaseComObject(list);
        Marshal.ReleaseComObject(folder);
        Out.Send(b.Append("]}").ToString());
    }
    public static void Icons(string[] names)
    {
        Run(delegate { foreach (string n in names) if (n != "") Icon(n); });
    }
    static void Icon(string name)
    {
        const int size = 48;
        object o;
        IntPtr bitmap;
        var iid = typeof(IShellItemImageFactory).GUID;
        if (SHCreateItemFromParsingName(name, IntPtr.Zero, ref iid, out o) != 0) return;
        int result = ((IShellItemImageFactory)o).GetImage(new Size { w = size, h = size }, 4, out bitmap); // the icon, not a preview
        Marshal.ReleaseComObject(o);
        if (result != 0) return;
        var bits = new byte[size * size * 4];
        var h = new Header { size = 40, w = size, h = -size, planes = 1, bits = 32 };
        IntPtr dc = GetDC(IntPtr.Zero);
        int lines = GetDIBits(dc, bitmap, 0, size, bits, ref h, 0);
        ReleaseDC(IntPtr.Zero, dc);
        DeleteObject(bitmap);
        if (lines == 0) return;
        bool clear = true;
        for (int i = 3; i < bits.Length && clear; i += 4) clear = bits[i] == 0;
        if (clear) for (int i = 3; i < bits.Length; i += 4) bits[i] = 255; // very old icons have no transparency
        Out.Send("{\"type\":\"icon\",\"name\":" + Out.Str(name) + ",\"size\":" + size + ",\"data\":\"" + Convert.ToBase64String(bits) + "\"}");
    }
}

// ------------------------------------------------------------------- music
class Music
{
    GlobalSystemMediaTransportControlsSessionManager mgr;
    GlobalSystemMediaTransportControlsSession session;
    readonly object gate = new object();
    int version;
    string artKey = "";

    public async Task Start()
    {
        mgr = await GlobalSystemMediaTransportControlsSessionManager.RequestAsync().Go();
        mgr.CurrentSessionChanged += delegate { Bind(); };
        Bind();
    }
    void Bind()
    {
        lock (gate)
        {
            try
            {
                if (session != null) { session.MediaPropertiesChanged -= OnSong; session.PlaybackInfoChanged -= OnPlayback; }
            }
            catch (Exception) { } // the player is already gone
            session = mgr.GetCurrentSession();
            if (session != null) { session.MediaPropertiesChanged += OnSong; session.PlaybackInfoChanged += OnPlayback; }
        }
        Refresh();
    }
    void OnSong(GlobalSystemMediaTransportControlsSession s, MediaPropertiesChangedEventArgs e) { Refresh(); }
    void OnPlayback(GlobalSystemMediaTransportControlsSession s, PlaybackInfoChangedEventArgs e) { Refresh(); }

    // {position, duration} in ms, moved forward to this moment; duration 0 when unknown
    static string Timeline(GlobalSystemMediaTransportControlsSession s, bool playing)
    {
        double pos = 0, len = 0;
        bool seek = false;
        try
        {
            var t = s.GetTimelineProperties();
            len = (t.EndTime - t.StartTime).TotalMilliseconds;
            pos = (t.Position - t.StartTime).TotalMilliseconds;
            double age = (DateTimeOffset.Now - t.LastUpdatedTime).TotalMilliseconds;
            if (playing && age > 0 && age < 86400000) pos += age;
            pos = Math.Max(0, Math.Min(pos, len));
            seek = s.GetPlaybackInfo().Controls.IsPlaybackPositionEnabled;
        }
        catch (Exception) { }
        return "\"position\":" + (long)pos + ",\"duration\":" + (long)Math.Max(0, len) + ",\"seek\":" + Out.Bool(seek);
    }
    public void SendTimeline()
    {
        var s = session;
        if (s == null) return;
        try
        {
            bool playing = s.GetPlaybackInfo().PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
            Out.Send("{\"type\":\"timeline\"," + Timeline(s, playing) + "}");
        }
        catch (Exception) { }
    }
    public async void Seek(double ms)
    {
        var s = session;
        if (s == null) return;
        try
        {
            await s.TryChangePlaybackPositionAsync(s.GetTimelineProperties().StartTime.Ticks + (long)(ms * 10000)).Go();
            await Task.Delay(400); // players report the new position a moment later
        }
        catch (Exception) { }
        SendTimeline();
    }

    async void Refresh()
    {
        int mine = Interlocked.Increment(ref version);
        var s = session;
        string json = "{\"type\":\"media\",\"has\":false}", art = null, key = "";
        try
        {
            if (s != null)
            {
                var p = await s.TryGetMediaPropertiesAsync().Go();
                var info = s.GetPlaybackInfo();
                bool playing = info != null && info.PlaybackStatus == GlobalSystemMediaTransportControlsSessionPlaybackStatus.Playing;
                if (p != null && !string.IsNullOrEmpty(p.Title))
                {
                    json = "{\"type\":\"media\",\"has\":true,\"playing\":" + Out.Bool(playing) + ",\"title\":" + Out.Str(p.Title) + ",\"artist\":" + Out.Str(p.Artist) + "," + Timeline(s, playing) + "}";
                    if (p.Thumbnail != null)
                    {
                        using (var stream = await p.Thumbnail.OpenReadAsync().Go())
                        {
                            if (stream.Size > 0 && stream.Size < 2000000)
                            {
                                var bytes = new byte[stream.Size];
                                using (var r = new DataReader(stream.GetInputStreamAt(0)))
                                {
                                    await r.LoadAsync((uint)bytes.Length).Go();
                                    r.ReadBytes(bytes);
                                }
                                key = p.Title + "\n" + p.Artist + "\n" + bytes.Length;
                                string mime = (stream.ContentType ?? "").StartsWith("image/") ? stream.ContentType.Split(';', ',')[0] : "image/png";
                                art = "data:" + mime + ";base64," + Convert.ToBase64String(bytes);
                            }
                        }
                    }
                }
            }
        }
        catch (Exception) { } // players may close or misbehave at any time
        lock (gate)
        {
            if (mine != version) return; // a newer refresh is on its way
            Out.Send(json);
            if (key != artKey)
            {
                artKey = key;
                Out.Send("{\"type\":\"art\",\"url\":" + Out.Str(art) + "}");
            }
        }
    }
    public async void Command(string c)
    {
        var s = session;
        if (s == null) return;
        try
        {
            if (c == "play") await s.TryTogglePlayPauseAsync().Go();
            else if (c == "next") await s.TrySkipNextAsync().Go();
            else await s.TrySkipPreviousAsync().Go();
        }
        catch (Exception) { }
    }
}

// ----------------------------------------------------------- notifications
class Notifications
{
    UserNotificationListener listener;
    HashSet<uint> seen;
    readonly string store = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), @"Microsoft\Windows\Notifications\wpndatabase.db-wal");
    int busy;
    string access, stamp = "";

    public async Task Start()
    {
        listener = UserNotificationListener.Current;
        await listener.RequestAccessAsync().Go();
        Poll();
    }
    // Windows refuses its "new notification" event to unpackaged apps, and reading the list
    // is costly, so read it only when Windows has written to its notification store. The file
    // must be opened to see that: until then its size and time are stale, also for file watchers.
    public void Check()
    {
        string now = "";
        try
        {
            using (var f = new FileStream(store, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
                now = f.Length + "/" + File.GetLastWriteTimeUtc(store).Ticks;
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        if (now == stamp) return;
        stamp = now;
        Poll();
    }
    public async void Poll()
    {
        if (listener == null) return;
        if (Interlocked.Exchange(ref busy, 1) == 1) { stamp = ""; return; } // look again on the next check
        try
        {
            string a = listener.GetAccessStatus().ToString();
            if (a != access) { access = a; Out.Send("{\"type\":\"access\",\"status\":" + Out.Str(a) + "}"); }
            if (a != "Allowed") return;
            var ids = new HashSet<uint>();
            foreach (var n in await listener.GetNotificationsAsync(NotificationKinds.Toast).Go())
            {
                ids.Add(n.Id);
                if (seen != null && !seen.Contains(n.Id)) Show(n);
            }
            seen = ids; // the first list only holds old notifications
        }
        catch (Exception) { }
        finally { busy = 0; }
    }
    static void Show(UserNotification n)
    {
        string app = "", title = "", body = "";
        try { app = n.AppInfo.DisplayInfo.DisplayName; } catch (Exception) { }
        try
        {
            var b = n.Notification.Visual.GetBinding(KnownNotificationBindings.ToastGeneric);
            if (b != null)
                foreach (var t in b.GetTextElements())
                {
                    if (title == "") title = t.Text;
                    else body += (body == "" ? "" : "\n") + t.Text;
                }
        }
        catch (Exception) { }
        if (app == "" && title == "") return;
        Out.Send("{\"type\":\"notification\",\"app\":" + Out.Str(app) + ",\"title\":" + Out.Str(title) + ",\"body\":" + Out.Str(body) + "}");
    }
}

// --------------------------------------------------- microphone and camera
// Windows keeps a record of which app uses which device; an app that is still
// using it has a start time but no stop time. This sleeps until that changes.
static class Privacy
{
    const string Root = @"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore";
    [DllImport("advapi32.dll")] static extern int RegNotifyChangeKeyValue(SafeRegistryHandle key, bool subtree, int filter, IntPtr ev, bool async);

    public static void Start()
    {
        new Thread(Watch, 128 * 1024) { IsBackground = true }.Start();
    }
    static void Watch()
    {
        string last = null;
        try
        {
            using (var root = Registry.CurrentUser.OpenSubKey(Root))
            {
                if (root == null) return;
                do
                {
                    string s = "{\"type\":\"privacy\",\"mic\":" + Out.Str(User(root, "microphone")) + ",\"camera\":" + Out.Str(User(root, "webcam")) + "}";
                    if (s != last) Out.Send(last = s);
                    Thread.Sleep(300); // several values change together
                }
                while (RegNotifyChangeKeyValue(root.Handle, true, 1 | 4, IntPtr.Zero, false) == 0);
            }
        }
        catch (Exception e) { Out.Send("{\"type\":\"error\",\"where\":\"privacy\",\"message\":" + Out.Str(e.Message) + "}"); }
    }
    static string User(RegistryKey root, string device)
    {
        using (var k = root.OpenSubKey(device))
        {
            if (k == null) return "";
            foreach (string name in k.GetSubKeyNames())
            {
                if (name == "NonPackaged") continue;
                if (InUse(k, name))
                {
                    string n = name.Split('_')[0];
                    return n.Substring(n.LastIndexOf('.') + 1);
                }
            }
            using (var desktop = k.OpenSubKey("NonPackaged"))
            {
                if (desktop == null) return "";
                foreach (string name in desktop.GetSubKeyNames())
                {
                    if (!InUse(desktop, name)) continue;
                    string path = name.Replace('#', '\\'), exe = Path.GetFileNameWithoutExtension(path);
                    var running = Process.GetProcessesByName(exe); // a crashed app never writes its stop time
                    foreach (var p in running) p.Dispose();
                    if (running.Length == 0) continue;
                    try
                    {
                        string d = FileVersionInfo.GetVersionInfo(path).FileDescription;
                        if (!string.IsNullOrWhiteSpace(d)) return d.Trim();
                    }
                    catch (IOException) { }
                    return exe;
                }
            }
        }
        return "";
    }
    static bool InUse(RegistryKey parent, string name)
    {
        using (var k = parent.OpenSubKey(name))
        {
            if (k == null) return false;
            object start = k.GetValue("LastUsedTimeStart"), stop = k.GetValue("LastUsedTimeStop");
            return start is long && stop is long && (long)start > 0 && (long)stop == 0;
        }
    }
}

// -------------------------------------------------------------- brightness
// Talks to the laptop panel directly; external monitors do not answer.
static class Brightness
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern SafeFileHandle CreateFile(string name, uint access, int share, IntPtr sec, int mode, int flags, IntPtr t);
    [DllImport("kernel32.dll")] static extern bool DeviceIoControl(SafeFileHandle h, int code, byte[] input, int inSize, byte[] output, int outSize, out int n, IntPtr o);

    static bool Ask(int code, byte[] input, byte[] output, out int n)
    {
        n = 0;
        using (var h = CreateFile(@"\\.\LCD", 0x80000000, 3, IntPtr.Zero, 3, 0, IntPtr.Zero))
            return !h.IsInvalid && DeviceIoControl(h, code, input, input.Length, output, output.Length, out n, IntPtr.Zero);
    }
    public static int Get()
    {
        int n;
        var b = new byte[3]; // power source, level plugged in, level on battery
        if (!Ask(0x230498, new byte[0], b, out n) || n < 3) return -1;
        return b[0] == 1 ? b[1] : b[2];
    }
    public static void Set(int percent)
    {
        int n, best = -1;
        var levels = new byte[256];
        if (!Ask(0x230494, new byte[0], levels, out n)) return;
        for (int i = 0; i < n; i++) if (best < 0 || Math.Abs(levels[i] - percent) < Math.Abs(best - percent)) best = levels[i];
        if (best >= 0) Ask(0x23049C, new byte[] { 3, (byte)best, (byte)best }, new byte[0], out n);
    }
}

// --------------------------------------------------------------- clipboard
// Windows tells this hidden window when something was copied. Nothing is stored here.
static class Clip
{
    delegate IntPtr Proc(IntPtr h, int m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Class { public int style; public Proc proc; public int a, b; public IntPtr inst, icon, cursor, brush; public string menu, name; }
    [StructLayout(LayoutKind.Sequential)] struct Msg { public IntPtr h; public int m; public IntPtr w, l; public int t, x, y; }
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern short RegisterClass(ref Class c);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr CreateWindowEx(int ex, string cls, string t, int s, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr p);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr h, int m, IntPtr w, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetMessage(out Msg m, IntPtr h, int a, int b);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DispatchMessage(ref Msg m);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int RegisterClipboardFormat(string s);
    [DllImport("user32.dll")] static extern bool AddClipboardFormatListener(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsClipboardFormatAvailable(int f);
    [DllImport("user32.dll")] static extern bool OpenClipboard(IntPtr h);
    [DllImport("user32.dll")] static extern bool CloseClipboard();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardData(int f);
    [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr h);

    public static volatile bool On;
    static Proc proc; // must not be collected
    static int secret, history;

    public static void Start() { new Thread(Run, 128 * 1024) { IsBackground = true }.Start(); }
    static void Run()
    {
        secret = RegisterClipboardFormat("ExcludeClipboardContentFromMonitorProcessing");
        history = RegisterClipboardFormat("CanIncludeInClipboardHistory");
        proc = Handle;
        var c = new Class { proc = proc, name = "IslandClipboard" };
        RegisterClass(ref c);
        IntPtr h = CreateWindowEx(0, c.name, "", 0, 0, 0, 0, 0, new IntPtr(-3), IntPtr.Zero, IntPtr.Zero, IntPtr.Zero);
        AddClipboardFormatListener(h);
        Msg m;
        while (GetMessage(out m, IntPtr.Zero, 0, 0) > 0) DispatchMessage(ref m);
    }
    static IntPtr Handle(IntPtr h, int m, IntPtr w, IntPtr l)
    {
        if (m == 0x031D && On) Read(h);
        return DefWindowProc(h, m, w, l);
    }
    static void Read(IntPtr h)
    {
        // password managers mark what they copy
        if (!IsClipboardFormatAvailable(13) || IsClipboardFormatAvailable(secret)) return;
        for (int i = 0; !OpenClipboard(h); i++) { if (i == 5) return; Thread.Sleep(20); }
        string text = null;
        try
        {
            IntPtr f = GetClipboardData(history), p;
            if (f != IntPtr.Zero && (p = GlobalLock(f)) != IntPtr.Zero)
            {
                bool allowed = Marshal.ReadInt32(p) != 0;
                GlobalUnlock(f);
                if (!allowed) return;
            }
            f = GetClipboardData(13);
            if (f != IntPtr.Zero && (p = GlobalLock(f)) != IntPtr.Zero) { text = Marshal.PtrToStringUni(p); GlobalUnlock(f); }
        }
        finally { CloseClipboard(); }
        if (!string.IsNullOrWhiteSpace(text) && text.Length <= 20000) Out.Send("{\"type\":\"clip\",\"text\":" + Out.Str(text) + "}");
    }
}

// ------------------------------------------ battery, load and full screen
static class Sys
{
    [StructLayout(LayoutKind.Sequential)]
    struct Power { public byte ac, flag, percent, saver; public int life, full; }
    [StructLayout(LayoutKind.Sequential)]
    struct Rect { public int l, t, r, b; }
    [StructLayout(LayoutKind.Sequential)]
    struct MonitorInfo { public int size; public Rect monitor, work; public int flags; }

    [DllImport("kernel32.dll")] static extern bool GetSystemPowerStatus(out Power p);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out Rect r);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h, int flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr m, ref MonitorInfo i);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr h, int index);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int max);
    [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);

    [StructLayout(LayoutKind.Sequential)]
    struct Memory { public int size, load; public ulong a, b, c, d, e, f, g; }
    [DllImport("kernel32.dll")] static extern bool GlobalMemoryStatusEx(ref Memory m);
    [DllImport("kernel32.dll")] static extern bool GetSystemTimes(out long idle, out long kernel, out long user);
    [DllImport("kernel32.dll")] static extern IntPtr OpenProcess(int access, bool inherit, int pid);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern bool SetProcessWorkingSetSize(IntPtr p, IntPtr min, IntPtr max);

    public static volatile bool SendLoad; // only while the island is open
    static long lastIdle, lastTotal, lastDown, lastUp, lastNet;
    public static void OpenLoad() { lastTotal = 0; Load(); SendLoad = true; } // the first reading is only a baseline

    public static void Load()
    {
        long idle, kernel, user;
        var m = new Memory { size = Marshal.SizeOf(typeof(Memory)) };
        if (!GetSystemTimes(out idle, out kernel, out user) || !GlobalMemoryStatusEx(ref m)) return;
        long total = kernel + user, dt = total - lastTotal; // kernel time includes idle time
        if (lastTotal != 0 && dt > 0)
            Out.Send("{\"type\":\"load\",\"cpu\":" + Math.Max(0, Math.Min(100, 100 - 100 * (idle - lastIdle) / dt)) + ",\"ram\":" + m.load + Net() + "}");
        else Net();
        lastIdle = idle;
        lastTotal = total;
    }
    // bytes per second of the busiest connection
    static string Net()
    {
        long down = 0, up = 0, now = Stopwatch.GetTimestamp();
        try
        {
            foreach (var n in System.Net.NetworkInformation.NetworkInterface.GetAllNetworkInterfaces())
            {
                if (n.OperationalStatus != System.Net.NetworkInformation.OperationalStatus.Up || n.NetworkInterfaceType == System.Net.NetworkInformation.NetworkInterfaceType.Loopback) continue;
                var s = n.GetIPStatistics();
                if (s.BytesReceived > down) { down = s.BytesReceived; up = s.BytesSent; }
            }
        }
        catch (System.Net.NetworkInformation.NetworkInformationException) { }
        double t = (now - lastNet) / (double)Stopwatch.Frequency;
        string r = ",\"down\":" + (long)Math.Max(0, (down - lastDown) / t) + ",\"up\":" + (long)Math.Max(0, (up - lastUp) / t);
        lastDown = down; lastUp = up; lastNet = now;
        return r;
    }
    // Hands memory that was only needed during startup back to Windows.
    public static void Trim(string[] pids)
    {
        GC.Collect();
        SetProcessWorkingSetSize(new IntPtr(-1), new IntPtr(-1), new IntPtr(-1));
        for (int i = 1; i < pids.Length; i++)
        {
            int pid;
            if (!int.TryParse(pids[i], out pid)) continue;
            IntPtr h = OpenProcess(0x0100 | 0x1000, false, pid);
            if (h == IntPtr.Zero) continue;
            SetProcessWorkingSetSize(h, new IntPtr(-1), new IntPtr(-1));
            CloseHandle(h);
        }
    }

    delegate bool WindowProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] static extern bool EnumWindows(WindowProc f, IntPtr l);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);

    // Gives the keyboard back to the window you used before typing in the island. Left alone,
    // Windows picks the taskbar, because that is also always on top.
    public static void FocusBack()
    {
        EnumWindows(delegate(IntPtr h, IntPtr l) // from front to back
        {
            const int topmost = 0x8, tool = 0x80, noActivate = 0x08000000;
            int hidden;
            if (!IsWindowVisible(h) || IsIconic(h) || (GetWindowLong(h, -20) & (topmost | tool | noActivate)) != 0) return true;
            if (DwmGetWindowAttribute(h, 14, out hidden, 4) == 0 && hidden != 0) return true; // on another desktop, or a sleeping Store app
            SetForegroundWindow(h);
            return false;
        }, IntPtr.Zero);
    }

    static string lastPower;
    static bool lastFull;

    public static void Battery()
    {
        Power p;
        if (!GetSystemPowerStatus(out p)) return;
        bool has = (p.flag & 128) == 0 && p.flag != 255 && p.percent <= 100;
        string s = "{\"type\":\"battery\",\"has\":" + Out.Bool(has) + ",\"percent\":" + (has ? p.percent : 0) + ",\"plugged\":" + Out.Bool(p.ac == 1) + "}";
        if (s != lastPower) Out.Send(lastPower = s);
    }
    public static void Fullscreen()
    {
        bool full = false;
        IntPtr h = GetForegroundWindow();
        if (h != IntPtr.Zero)
        {
            var c = new StringBuilder(64);
            GetClassName(h, c, 64);
            string cls = c.ToString();
            bool shell = cls == "Progman" || cls == "WorkerW" || cls == "XamlExplorerHostIslandWindow" || cls == "ForegroundStaging" || cls == "Windows.UI.Core.CoreWindow";
            Rect r;
            var i = new MonitorInfo { size = Marshal.SizeOf(typeof(MonitorInfo)) };
            const int caption = 0x00C00000;
            if (!shell && GetWindowRect(h, out r) && GetMonitorInfo(MonitorFromWindow(h, 2), ref i) && (i.flags & 1) == 1)
                full = r.l <= i.monitor.l && r.t <= i.monitor.t && r.r >= i.monitor.r && r.b >= i.monitor.b && (GetWindowLong(h, -16) & caption) != caption;
        }
        if (full != lastFull) { lastFull = full; Out.Send("{\"type\":\"fullscreen\",\"on\":" + Out.Bool(full) + "}"); }
    }
}

static class Program
{
    static async void Try(Func<Task> f, string name)
    {
        try { await f(); }
        catch (Exception e) { Out.Send("{\"type\":\"error\",\"where\":" + Out.Str(name) + ",\"message\":" + Out.Str(e.Message) + "}"); }
    }

    static void Controls(Volume volume)
    {
        Out.Send("{\"type\":\"controls\",\"brightness\":" + Brightness.Get() + ",\"mic\":" + Out.Str(volume == null ? "" : volume.MicState()) + "}");
    }

    [MTAThread]
    static void Main()
    {
        Sys.SetProcessDpiAwarenessContext(new IntPtr(-4));
        Volume volume = null;
        var music = new Music();
        var notes = new Notifications();
        Try(delegate { volume = new Volume(); return Task.FromResult(0); }, "volume");
        Try(music.Start, "music");
        Try(notes.Start, "notifications");
        Privacy.Start();
        Clip.Start();
        int tick = 0;
        var timer = new Timer(delegate
        {
            Sys.Fullscreen();
            if (Sys.SendLoad) Sys.Load();
            if (Mixer.On) Mixer.Send();
            if (tick % 60 == 59) notes.Poll(); // safety net
            else notes.Check();
            if (tick % 3 == 0) Sys.Battery();
            tick++;
        }, null, 0, 1000);

        var input = new StreamReader(Console.OpenStandardInput());
        string line;
        while ((line = input.ReadLine()) != null) // ends when the island closes
        {
            var a = line.Split(' ');
            float v;
            if (a[0] == "volume" && a.Length == 2 && volume != null && float.TryParse(a[1], NumberStyles.Float, CultureInfo.InvariantCulture, out v)) volume.Set(v);
            else if (a[0] == "mute" && volume != null) volume.ToggleMute();
            else if (a[0] == "seek" && a.Length == 2 && float.TryParse(a[1], NumberStyles.Float, CultureInfo.InvariantCulture, out v)) music.Seek(v);
            else if (a[0] == "open") { music.SendTimeline(); Controls(volume); }
            else if (a[0] == "load") Sys.OpenLoad();
            else if (a[0] == "unload") Sys.SendLoad = false;
            else if (a[0] == "brightness" && a.Length == 2 && float.TryParse(a[1], NumberStyles.Float, CultureInfo.InvariantCulture, out v)) Brightness.Set((int)v);
            else if (a[0] == "micmute" && volume != null) { volume.ToggleMic(); Controls(volume); }
            else if (a[0] == "clip" && a.Length == 2) Clip.On = a[1] == "on";
            else if (a[0] == "sound") { if (a.Length == 2 && a[1] == "on") Mixer.Open(); else Mixer.On = false; }
            else if (a[0] == "apps") Apps.List();
            else if (a[0] == "icons") Apps.Icons(line.Substring(a[0].Length).Trim().Split('\t'));
            else if (a[0] == "output" && a.Length == 2) Mixer.Output(a[1]);
            else if (a[0] == "appmute" && a.Length > 2) Mixer.Mute(line.Substring(a[0].Length + a[1].Length + 2), a[1] == "on"); // the name comes last, it can have spaces
            else if (a[0] == "appvolume" && a.Length > 2 && float.TryParse(a[1], NumberStyles.Float, CultureInfo.InvariantCulture, out v)) Mixer.Set(line.Substring(a[0].Length + a[1].Length + 2), v);
            else if (a[0] == "focusback") Sys.FocusBack();
            else if (a[0] == "trim") Sys.Trim(a);
            else if (a[0] == "play" || a[0] == "next" || a[0] == "prev") music.Command(a[0]);
        }
        GC.KeepAlive(timer);
        Environment.Exit(0);
    }
}
