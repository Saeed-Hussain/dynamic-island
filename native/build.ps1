# Builds helper.exe with the C# compiler that is part of Windows.
$ErrorActionPreference = 'Stop'
$fw = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$meta = "$env:WINDIR\System32\WinMetadata"
$gac = "$env:WINDIR\Microsoft.NET\assembly\GAC_MSIL"
$refs = @("$fw\System.Runtime.WindowsRuntime.dll")
$refs += 'System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime', 'System.Threading.Tasks' | ForEach-Object {
    (Get-ChildItem "$gac\$_" -Recurse -Filter "$_.dll" | Select-Object -First 1).FullName
}
$refs += 'Foundation', 'ApplicationModel', 'Media', 'Storage', 'UI', 'Data' | ForEach-Object { "$meta\Windows.$_.winmd" }
$list = $refs | ForEach-Object { "/r:$_" }
& "$fw\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /warn:4 "/out:$PSScriptRoot\helper.exe" $list "$PSScriptRoot\helper.cs"
if ($LASTEXITCODE) { exit 1 }
Get-Item "$PSScriptRoot\helper.exe" | Select-Object Name, Length
