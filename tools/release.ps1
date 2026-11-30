# Builds a release:  powershell -ExecutionPolicy Bypass -File tools\release.ps1 -Version 1.0.1 -Repo owner/rook
# Upload the three files in release\ to a GitHub release. Installed copies pick it up by themselves.
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version, [Parameter(Mandatory)][ValidatePattern('^[\w.-]+/[\w.-]+$')][string]$Repo, [string]$Key = "$env:USERPROFILE\.rook-release\private-key.pem")
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot; $out = Join-Path $root 'release'
if (-not (Test-Path $Key)) { throw "The signing key isn't at $Key" }
$local = "$env:LOCALAPPDATA\Microsoft\dotnet\dotnet.exe"
$dotnet = if (Test-Path $local) { $env:DOTNET_ROOT = Split-Path $local; $local } else { 'dotnet' }
$proj = (Get-ChildItem $root -Filter *.csproj | Select-Object -First 1).FullName
& $dotnet publish $proj -c Release -r win-x64 --self-contained -p:PublishSingleFile=true "-p:Version=$Version" "-p:RookRepo=$Repo" -o (Join-Path $root 'dist')
if ($LASTEXITCODE) { throw 'Build failed' }
New-Item -ItemType Directory -Force $out | Out-Null
Copy-Item (Join-Path $root 'dist\Rook.exe') (Join-Path $out 'RookSetup.exe') -Force
node (Join-Path $PSScriptRoot 'sign.mjs') (Join-Path $out 'RookSetup.exe') $Version $out $Key
if ($LASTEXITCODE) { throw 'Signing failed' }
Write-Host "Ready in $out"
