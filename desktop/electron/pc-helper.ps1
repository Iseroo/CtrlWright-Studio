# Does things on the PC for electron/main.cjs, which starts it once and sends one command per line:
#   <id> TYPE <base64 UTF-8>          type text into the program in front (any characters, any keyboard layout)
#   <id> OUTPUTS                      list the playback devices
#   <id> SETOUT <base64 name>         make a playback device the default ("" = the next one)
#   <id> MIC <toggle|on|off>          mute or unmute the default microphone
#   <id> APPVOL <base64 exe> <change> change one program's volume: +10, -10, 50 (set) or mute (toggle)
# It answers each with "<id> OK <details>" or "<id> ERR <reason>" (details and reasons are base64 UTF-8 text).
# Needs nothing beyond the PowerShell that ships with Windows.
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Diagnostics;

// ---------------------------------------------------------------- typing
public static class Typist {
    [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx, dy; public uint mouseData, dwFlags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Sequential)] struct KEYBDINPUT { public ushort wVk, wScan; public uint dwFlags, time; public IntPtr extra; }
    [StructLayout(LayoutKind.Explicit)] struct UNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
    [StructLayout(LayoutKind.Sequential)] struct INPUT { public uint type; public UNION u; }
    [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);

    static INPUT Key(ushort vk, ushort scan, uint flags) {
        var i = new INPUT { type = 1 };
        i.u.ki = new KEYBDINPUT { wVk = vk, wScan = scan, dwFlags = flags };
        return i;
    }

    public static void Type(string text) {
        var list = new List<INPUT>();
        foreach (char c in text.Replace("\r\n", "\n")) {
            if (c == '\n' || c == '\r') { list.Add(Key(0x0D, 0, 0)); list.Add(Key(0x0D, 0, 2)); }
            else if (c == '\t') { list.Add(Key(0x09, 0, 0)); list.Add(Key(0x09, 0, 2)); }
            else { list.Add(Key(0, c, 4)); list.Add(Key(0, c, 4 | 2)); }      // KEYEVENTF_UNICODE (| KEYUP)
        }
        // in small batches, so busy programs do not drop characters
        for (int i = 0; i < list.Count; i += 32) {
            var part = list.GetRange(i, Math.Min(32, list.Count - i)).ToArray();
            SendInput((uint)part.Length, part, Marshal.SizeOf(typeof(INPUT)));
            System.Threading.Thread.Sleep(4);
        }
    }
}

// ---------------------------------------------------------------- Core Audio
[StructLayout(LayoutKind.Sequential)] public struct PROPERTYKEY { public Guid fmtid; public int pid; }
[StructLayout(LayoutKind.Sequential)] public struct PROPVARIANT { public short vt; short r1, r2, r3; public IntPtr p; public IntPtr p2; }

[ComImport, Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPropertyStore {
    int GetCount(out int count);
    int GetAt(int index, out PROPERTYKEY key);
    int GetValue(ref PROPERTYKEY key, out PROPVARIANT value);
}

[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int context, IntPtr parameters, [MarshalAs(UnmanagedType.IUnknown)] out object result);
    int OpenPropertyStore(int access, out IPropertyStore store);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
    int GetState(out int state);
}

[ComImport, Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceCollection {
    int GetCount(out int count);
    int Item(int index, out IMMDevice device);
}

[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int flow, int mask, out IMMDeviceCollection devices);
    int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
}

[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumerator { }

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int RegisterControlChangeNotify(IntPtr notify);
    int UnregisterControlChangeNotify(IntPtr notify);
    int GetChannelCount(out uint count);
    int SetMasterVolumeLevel(float level, ref Guid context);
    int SetMasterVolumeLevelScalar(float level, ref Guid context);
    int GetMasterVolumeLevel(out float level);
    int GetMasterVolumeLevelScalar(out float level);
    int SetChannelVolumeLevel(uint channel, float level, ref Guid context);
    int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
    int GetChannelVolumeLevel(uint channel, out float level);
    int GetChannelVolumeLevelScalar(uint channel, out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

// undocumented but stable since Windows 7: how the Sound control panel sets the default device
[ComImport, Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IPolicyConfig {
    int GetMixFormat(string id, IntPtr format);
    int GetDeviceFormat(string id, int defaultFormat, IntPtr format);
    int ResetDeviceFormat(string id);
    int SetDeviceFormat(string id, IntPtr endpointFormat, IntPtr mixFormat);
    int GetProcessingPeriod(string id, int defaultPeriod, IntPtr defaultPeriodOut, IntPtr minimumPeriod);
    int SetProcessingPeriod(string id, IntPtr period);
    int GetShareMode(string id, IntPtr mode);
    int SetShareMode(string id, IntPtr mode);
    int GetPropertyValue(string id, IntPtr key, IntPtr value);
    int SetPropertyValue(string id, IntPtr key, IntPtr value);
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string id, int role);
    int SetEndpointVisibility(string id, int visible);
}

[ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")] class CPolicyConfigClient { }

[ComImport, Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionManager2 {
    int GetAudioSessionControl(IntPtr guid, int flags, out IntPtr control);
    int GetSimpleAudioVolume(IntPtr guid, int flags, out IntPtr volume);
    int GetSessionEnumerator(out IAudioSessionEnumerator sessions);
}

[ComImport, Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionEnumerator {
    int GetCount(out int count);
    int GetSession(int index, out IAudioSessionControl2 session);
}

[ComImport, Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioSessionControl2 {
    int GetState(out int state);
    int GetDisplayName(out IntPtr name);
    int SetDisplayName(string name, ref Guid context);
    int GetIconPath(out IntPtr path);
    int SetIconPath(string path, ref Guid context);
    int GetGroupingParam(out Guid param);
    int SetGroupingParam(ref Guid param, ref Guid context);
    int RegisterAudioSessionNotification(IntPtr notify);
    int UnregisterAudioSessionNotification(IntPtr notify);
    int GetSessionIdentifier(out IntPtr id);
    int GetSessionInstanceIdentifier(out IntPtr id);
    int GetProcessId(out uint pid);
}

[ComImport, Guid("87CE5498-68D6-44E5-9215-6DA47EF883D8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface ISimpleAudioVolume {
    int SetMasterVolume(float level, ref Guid context);
    int GetMasterVolume(out float level);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid context);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}

public static class Audio {
    const int RENDER = 0, CAPTURE = 1, ACTIVE = 1, CLSCTX_ALL = 23;
    static IMMDeviceEnumerator Enumerator() { return (IMMDeviceEnumerator)new MMDeviceEnumerator(); }

    static string Name(IMMDevice d) {
        IPropertyStore store;
        if (d.OpenPropertyStore(0, out store) != 0) return "";
        var key = new PROPERTYKEY { fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"), pid = 14 };
        PROPVARIANT v;
        if (store.GetValue(ref key, out v) != 0 || v.vt != 31) return "";
        return Marshal.PtrToStringUni(v.p);
    }

    static string DefaultId(int flow) {
        IMMDevice d;
        if (Enumerator().GetDefaultAudioEndpoint(flow, 1, out d) != 0 || d == null) return "";
        string id; d.GetId(out id);
        return id;
    }

    // "<id>\t<default 0|1>\t<name>" per playback device
    public static List<string[]> Outputs() {
        var list = new List<string[]>();
        IMMDeviceCollection all;
        Enumerator().EnumAudioEndpoints(RENDER, ACTIVE, out all);
        int n; all.GetCount(out n);
        string def = DefaultId(RENDER);
        for (int i = 0; i < n; i++) {
            IMMDevice d; all.Item(i, out d);
            string id; d.GetId(out id);
            list.Add(new string[] { id, id == def ? "1" : "0", Name(d) });
        }
        return list;
    }

    // name "" = the one after the current default
    public static string SetOutput(string name) {
        var outs = Outputs();
        if (outs.Count == 0) throw new Exception("No playback device found.");
        string[] pick = null;
        if (name == "") {
            int cur = outs.FindIndex(o => o[1] == "1");
            pick = outs[(cur + 1) % outs.Count];
        } else {
            pick = outs.Find(o => string.Equals(o[2], name, StringComparison.OrdinalIgnoreCase))
                ?? outs.Find(o => o[2].IndexOf(name, StringComparison.OrdinalIgnoreCase) >= 0);
            if (pick == null) throw new Exception("\"" + name + "\" is not connected.");
        }
        var policy = (IPolicyConfig)new CPolicyConfigClient();
        for (int role = 0; role < 3; role++) policy.SetDefaultEndpoint(pick[0], role);
        return pick[2];
    }

    static IAudioEndpointVolume EndpointVolume(int flow) {
        IMMDevice d;
        if (Enumerator().GetDefaultAudioEndpoint(flow, 1, out d) != 0 || d == null) throw new Exception(flow == CAPTURE ? "No microphone found." : "No playback device found.");
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        d.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out o);
        return (IAudioEndpointVolume)o;
    }

    // mode: toggle, on, off. Returns the new state.
    public static bool Mic(string mode) {
        var v = EndpointVolume(CAPTURE);
        bool muted; v.GetMute(out muted);
        bool next = mode == "on" ? true : mode == "off" ? false : !muted;
        Guid g = Guid.Empty;
        v.SetMute(next, ref g);
        return next;
    }

    // change: +n / -n (relative), n (set), mute (toggle). Returns "<sessions> <percent> <muted>".
    public static string AppVolume(string exe, string change) {
        string want = exe.ToLowerInvariant();
        if (want.EndsWith(".exe")) want = want.Substring(0, want.Length - 4);
        IMMDevice d;
        Enumerator().GetDefaultAudioEndpoint(RENDER, 1, out d);
        Guid iid = typeof(IAudioSessionManager2).GUID;
        object o;
        d.Activate(ref iid, CLSCTX_ALL, IntPtr.Zero, out o);
        var manager = (IAudioSessionManager2)o;
        IAudioSessionEnumerator sessions;
        manager.GetSessionEnumerator(out sessions);
        int n; sessions.GetCount(out n);
        int found = 0; float level = 0; bool mutedNow = false;
        Guid g = Guid.Empty;
        for (int i = 0; i < n; i++) {
            IAudioSessionControl2 s; sessions.GetSession(i, out s);
            uint pid; s.GetProcessId(out pid);
            if (pid == 0) continue;
            string pname;
            try { pname = Process.GetProcessById((int)pid).ProcessName.ToLowerInvariant(); } catch { continue; }
            if (pname != want) continue;
            var vol = (ISimpleAudioVolume)s;
            float cur; vol.GetMasterVolume(out cur);
            bool muted; vol.GetMute(out muted);
            if (change == "mute") { mutedNow = !muted; vol.SetMute(mutedNow, ref g); level = cur; }
            else {
                float next = change.StartsWith("+") || change.StartsWith("-") ? cur + float.Parse(change) / 100f : float.Parse(change) / 100f;
                next = Math.Max(0f, Math.Min(1f, next));
                vol.SetMasterVolume(next, ref g);
                if (muted && next > 0) vol.SetMute(false, ref g);
                level = next; mutedNow = false;
            }
            found++;
        }
        return found + " " + (int)Math.Round(level * 100) + " " + (mutedNow ? "1" : "0");
    }
}
'@

function B64([string]$text) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)) }
function FromB64([string]$b64) { if (-not $b64) { return '' } [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) }

[Console]::Out.WriteLine('READY')
[Console]::Out.Flush()
while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Split(' ')
    if ($parts.Length -lt 2) { continue }
    $id = $parts[0]
    try {
        switch ($parts[1]) {
            'TYPE' { [Typist]::Type((FromB64 $parts[2])); $out = '' }
            'OUTPUTS' {
                $out = (([Audio]::Outputs() | ForEach-Object { $_ -join "`t" }) -join "`n")
            }
            'SETOUT' { $out = [Audio]::SetOutput((FromB64 $(if ($parts.Length -gt 2) { $parts[2] } else { '' }))) }
            'MIC' { $out = if ([Audio]::Mic($parts[2])) { '1' } else { '0' } }
            'APPVOL' { $out = [Audio]::AppVolume((FromB64 $parts[2]), $parts[3]) }
            default { throw "Unknown command $($parts[1])" }
        }
        [Console]::Out.WriteLine("$id OK " + (B64 $out))
    } catch {
        [Console]::Out.WriteLine("$id ERR " + (B64 $_.Exception.Message))
    }
    [Console]::Out.Flush()
}
