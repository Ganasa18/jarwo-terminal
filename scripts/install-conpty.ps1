# Puts Microsoft's own ConPTY (conpty.dll + OpenConsole.exe, the ones Windows
# Terminal and VS Code ship) next to jarwo-terminal.exe. portable-pty loads a
# conpty.dll beside the exe before the one built into Windows; the built-in
# one left Claude Code blank in Jarwo Terminal (owner 2026-10-25) while it ran
# fine in Windows Terminal.
#
# Source: NuGet package Microsoft.Windows.Console.ConPTY (MIT,
# github.com/microsoft/terminal), pinned version, SHA-256 checked. Cached
# under %LOCALAPPDATA%\JarwoTerminal\cache. Never fails the deploy: without it
# Jarwo Terminal uses Windows' built-in ConPTY.
#
#   powershell -ExecutionPolicy Bypass -File install-conpty.ps1 -Dest <folder of jarwo-terminal.exe>
param(
    [Parameter(Mandatory = $true)][string]$Dest
)
$ErrorActionPreference = "Stop"

$version = "1.25.260930003"
$packageSha256 = "02b07b349af66d801159bdf9e440d4a1ce78bb951f37fc8609731665afdae7ee"
$url = "https://api.nuget.org/v3-flatcontainer/microsoft.windows.console.conpty/$version/microsoft.windows.console.conpty.$version.nupkg"
$files = @{
    "conpty.dll"      = "runtimes/win-x64/native/conpty.dll"
    "OpenConsole.exe" = "build/native/runtimes/x64/OpenConsole.exe"
}

try {
    $cache = Join-Path $env:LOCALAPPDATA "JarwoTerminal\cache"
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $package = Join-Path $cache "conpty-$version.nupkg"
    $marker = Join-Path $Dest "conpty.version"

    if ((Test-Path $marker) -and ((Get-Content $marker -Raw).Trim() -eq $version) -and
        (Test-Path (Join-Path $Dest "conpty.dll")) -and (Test-Path (Join-Path $Dest "OpenConsole.exe"))) {
        Write-Host "==> ConPTY $version already next to jarwo-terminal.exe" -ForegroundColor Green
        exit 0
    }

    $ok = (Test-Path $package) -and ((Get-FileHash $package -Algorithm SHA256).Hash.ToLower() -eq $packageSha256)
    if (-not $ok) {
        Write-Host "==> Downloading ConPTY $version (Microsoft, NuGet)..."
        Invoke-WebRequest -Uri $url -OutFile $package -UseBasicParsing
        $hash = (Get-FileHash $package -Algorithm SHA256).Hash.ToLower()
        if ($hash -ne $packageSha256) {
            Remove-Item $package -Force
            throw "SHA-256 mismatch ($hash); package not used"
        }
    }

    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $zip = [System.IO.Compression.ZipFile]::OpenRead($package)
    try {
        foreach ($name in $files.Keys) {
            $entry = $zip.GetEntry($files[$name])
            if (-not $entry) { throw "$($files[$name]) missing from the package" }
            [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, (Join-Path $Dest $name), $true)
        }
    } finally {
        $zip.Dispose()
    }
    Set-Content -Path $marker -Value $version -NoNewline
    Write-Host "==> ConPTY $version installed next to jarwo-terminal.exe" -ForegroundColor Green
    exit 0
} catch {
    Write-Host "==> ConPTY not installed ($($_.Exception.Message)); Jarwo Terminal uses Windows' built-in ConPTY" -ForegroundColor Yellow
    exit 0
}
