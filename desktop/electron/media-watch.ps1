# Prints what Windows reports as "now playing" (any app that shows in the volume flyout: Spotify, browsers, ...).
# One line per change:  MEDIA <base64 of UTF-8 "Artist - Title">   (empty when nothing is playing)
# Started by electron/main.cjs; needs nothing beyond the PowerShell that ships with Windows.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait(3000) | Out-Null
    $task.Result
}
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$manager = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$last = $null
while ($true) {
    $text = ''
    $session = $manager.GetCurrentSession()
    if ($session -and $session.GetPlaybackInfo().PlaybackStatus -eq 'Playing') {
        $props = Await ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
        if ($props) {
            if ($props.Artist) { $text = "$($props.Artist) - $($props.Title)" } else { $text = "$($props.Title)" }
        }
    }
    if ($text -ne $last) {
        $last = $text
        [Console]::Out.WriteLine('MEDIA ' + [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes($text)))
        [Console]::Out.Flush()
    }
    Start-Sleep -Milliseconds 2000
}
