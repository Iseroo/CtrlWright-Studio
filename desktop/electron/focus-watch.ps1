# Prints the program in front whenever it (or its window title) changes, for automatic profile switching:
#   FG <base64 program file name> <base64 window title>
# Started by electron/main.cjs only while automatic profiles are on. Needs nothing beyond Windows' own PowerShell.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class Front {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder text, int max);
    public static uint Pid() { uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid); return pid; }
    public static string Title() { var sb = new StringBuilder(512); GetWindowText(GetForegroundWindow(), sb, 512); return sb.ToString(); }
}
'@
function B64([string]$text) { [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)) }
$last = $null
while ($true) {
    $procId = [Front]::Pid()
    if ($procId) {
        $name = (Get-Process -Id $procId).ProcessName
        if ($name) {
            $now = (B64 ($name + '.exe')) + ' ' + (B64 ([Front]::Title()))
            if ($now -ne $last) {
                $last = $now
                [Console]::Out.WriteLine('FG ' + $now)
                [Console]::Out.Flush()
            }
        }
    }
    Start-Sleep -Milliseconds 400
}
