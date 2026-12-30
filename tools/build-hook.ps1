# Build OkkhorHook.exe from Hook.cs (Windows, .NET Framework csc).
# Usage: powershell -ExecutionPolicy Bypass -File tools\build-hook.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$csc = Get-ChildItem "$env:WINDIR\Microsoft.NET\Framework64\v4*\csc.exe" -ErrorAction SilentlyContinue | Select-Object -Last 1
if (-not $csc) { $csc = Get-ChildItem "$env:WINDIR\Microsoft.NET\Framework\v4*\csc.exe" | Select-Object -Last 1 }
if (-not $csc) { throw 'csc.exe not found. Install .NET Framework 4.x developer tools.' }
& $csc.FullName /nologo /optimize+ /target:exe "/out:$root\OkkhorHook.exe" "$root\Hook.cs"
if ($LASTEXITCODE -ne 0) { throw "Hook build failed ($LASTEXITCODE)" }
Write-Host "Built $root\OkkhorHook.exe"
