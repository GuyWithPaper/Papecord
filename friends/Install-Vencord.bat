@echo off
rem Installs this Vencord fork into Discord on Windows (Stable, PTB, Canary).
rem Usage: double-click to install.  "Install-Vencord.bat uninstall" to remove.
set "VC_SELF=%~f0"
set "VC_ARG=%~1"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s = [IO.File]::ReadAllText($env:VC_SELF); $i = $s.LastIndexOf('#PS' + '1START'); Invoke-Expression $s.Substring($i)"
echo.
pause
exit /b

#PS1START
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$Repo = 'GuyWithPaper/Vencord'
$Dist = Join-Path $env:APPDATA 'Vencord\dist'
$Files = 'patcher.js', 'preload.js', 'renderer.js', 'renderer.css'
$Uninstall = $env:VC_ARG -eq 'uninstall'

function Get-DiscordInstalls {
    foreach ($name in 'Discord', 'DiscordPTB', 'DiscordCanary') {
        $root = Join-Path $env:LOCALAPPDATA $name
        if (-not (Test-Path $root)) { continue }
        $app = Get-ChildItem $root -Directory -Filter 'app-*' |
            Sort-Object { [version]($_.Name.Substring(4)) } -Descending |
            Select-Object -First 1
        if ($app) {
            [pscustomobject]@{ Name = $name; Root = $root; Resources = Join-Path $app.FullName 'resources' }
        }
    }
}

# A Vencord injector is a tiny app.asar whose index.js requires patcher.js
function Test-Injector([string]$Path) {
    (Test-Path $Path) -and ((Get-Item $Path).Length -lt 10KB) -and ([IO.File]::ReadAllText($Path) -match 'patcher\.js')
}

# Same asar layout the official Vencord installer writes: index.js requiring our patcher + package.json
function New-InjectorAsar([string]$Path, [string]$PatcherPath) {
    $utf8 = New-Object Text.UTF8Encoding($false)
    $index = $utf8.GetBytes('require(' + (ConvertTo-Json $PatcherPath) + ')')
    $pkg = $utf8.GetBytes('{"name":"discord","main":"index.js"}')
    $header = $utf8.GetBytes('{"files":{"index.js":{"size":' + $index.Length + ',"offset":"0"},"package.json":{"size":' + $pkg.Length + ',"offset":"' + $index.Length + '"}}}')
    $pad = (4 - $header.Length % 4) % 4
    $headerPayload = 4 + $header.Length + $pad

    $ms = New-Object IO.MemoryStream
    $w = New-Object IO.BinaryWriter($ms)
    $w.Write([uint32]4)
    $w.Write([uint32](4 + $headerPayload))
    $w.Write([uint32]$headerPayload)
    $w.Write([uint32]$header.Length)
    $w.Write($header)
    $w.Write((New-Object byte[] $pad))
    $w.Write($index)
    $w.Write($pkg)
    $w.Flush()
    [IO.File]::WriteAllBytes($Path, $ms.ToArray())
}

$installs = @(Get-DiscordInstalls)
if ($installs.Count -eq 0) { Write-Host 'No Discord install found in %LOCALAPPDATA% (Stable, PTB or Canary).' -ForegroundColor Red; return }

Write-Host 'Closing Discord...'
Get-Process Discord, DiscordPTB, DiscordCanary -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 2

if ($Uninstall) {
    foreach ($d in $installs) {
        $asar = Join-Path $d.Resources 'app.asar'
        $orig = Join-Path $d.Resources '_app.asar'
        if ((Test-Injector $asar) -and (Test-Path $orig)) {
            Remove-Item $asar -Force
            Move-Item $orig $asar
            Write-Host "Removed Vencord from $($d.Name)" -ForegroundColor Green
        } else {
            Write-Host "$($d.Name): Vencord not installed, nothing to do"
        }
    }
    Write-Host 'Your Vencord settings in %APPDATA%\Vencord were kept.'
    return
}

Write-Host "Downloading Vencord from github.com/$Repo ..."
New-Item -ItemType Directory -Force $Dist | Out-Null
foreach ($f in $Files) {
    Invoke-WebRequest -UseBasicParsing "https://github.com/$Repo/releases/download/devbuild/$f" -OutFile (Join-Path $Dist "$f.download")
}
foreach ($f in $Files) { Move-Item (Join-Path $Dist "$f.download") (Join-Path $Dist $f) -Force }
Set-Content -Path (Join-Path $Dist 'package.json') -Value '{}' -NoNewline -Encoding Ascii

$patcher = Join-Path $Dist 'patcher.js'
foreach ($d in $installs) {
    $asar = Join-Path $d.Resources 'app.asar'
    $orig = Join-Path $d.Resources '_app.asar'
    if (-not (Test-Injector $asar)) {
        if (-not (Test-Path $asar)) { Write-Host "$($d.Name): app.asar missing, skipped" -ForegroundColor Yellow; continue }
        Move-Item $asar $orig -Force   # Discord's own app moves to _app.asar, exactly like the official installer
    }
    New-InjectorAsar $asar $patcher
    Write-Host "Installed into $($d.Name)" -ForegroundColor Green
    Start-Process (Join-Path $d.Root 'Update.exe') -ArgumentList '--processStart', "$($d.Name).exe"
}
Write-Host 'Done. Vencord will keep itself updated from the same GitHub repo.'
