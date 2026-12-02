# Builds Jarwo Terminal on Windows and puts its pieces where the app looks:
#   apps\jarwo-terminal\target\release\jarwo-terminal.exe   the app
#   conpty.dll + OpenConsole.exe beside it                   Microsoft's ConPTY
#   %LOCALAPPDATA%\JarwoTerminal\jarwo-terminal-hook.exe     the hook + MCP relay
#
# Needs: Rust (MSVC toolchain, 1.88+), Node.js 20+, WebView2 (part of Windows 11).
#
#   powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1 [-TargetDir D:\build\jarwo-terminal]
#
# -TargetDir sets CARGO_TARGET_DIR (keep build output off a small C: drive).
param(
    [string]$TargetDir = ""
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root "apps\jarwo-terminal"
$hook = Join-Path $root "apps\jarwo-terminal-hook"
$stateDir = Join-Path $env:LOCALAPPDATA "JarwoTerminal"

function Info($text) { Write-Host "==> $text" -ForegroundColor Cyan }

if ($TargetDir) { $env:CARGO_TARGET_DIR = $TargetDir }
$appTarget = if ($TargetDir) { $TargetDir } else { Join-Path $app "target" }
$hookTarget = if ($TargetDir) { $TargetDir } else { Join-Path $hook "target" }

Info "Building UI..."
Push-Location (Join-Path $app "ui")
npm ci --no-audit --no-fund
if ($LASTEXITCODE -eq 0) { npm run build }
$uiOk = $LASTEXITCODE -eq 0
Pop-Location
if (-not $uiOk) { Write-Host "==> UI build FAILED" -ForegroundColor Red; exit 1 }

Info "Stopping a running jarwo-terminal (its exe is about to be replaced)..."
Get-Process "jarwo-terminal" -ErrorAction SilentlyContinue | Stop-Process -Force

Info "Building jarwo-terminal (release)..."
Push-Location $app
cargo build --release
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Write-Host "==> Build FAILED" -ForegroundColor Red; exit $code }
$exe = Join-Path $appTarget "release\jarwo-terminal.exe"
Write-Host "==> Build OK: $exe" -ForegroundColor Green

# The built-in ConPTY left Claude Code blank; never blocks the build.
Info "ConPTY..."
& powershell.exe -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "install-conpty.ps1") -Dest (Split-Path $exe)

Info "Building jarwo-terminal-hook (hook + MCP relay)..."
Push-Location $hook
cargo build --release
$hookOk = $LASTEXITCODE -eq 0
Pop-Location
if (-not $hookOk) {
    Write-Host "==> jarwo-terminal-hook build FAILED; hooks and MCP keep the previous relay" -ForegroundColor Yellow
    exit 0
}
New-Item -ItemType Directory -Force -Path $stateDir | Out-Null
# An agent session keeps this exe running as its MCP server, so it can rarely be
# overwritten. A running exe can be renamed: open sessions keep the old file,
# new ones get this one. Old copies go once they are free.
$hookDest = Join-Path $stateDir "jarwo-terminal-hook.exe"
$hookNew = Join-Path $hookTarget "release\jarwo-terminal-hook.exe"
Get-ChildItem "$hookDest.old-*" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue
$hookOld = $null
try {
    if (Test-Path $hookDest) {
        $hookOld = "$hookDest.old-$(Get-Date -Format yyyyMMddHHmmss)"
        Rename-Item $hookDest (Split-Path $hookOld -Leaf) -ErrorAction Stop
    }
    Copy-Item $hookNew $hookDest -Force -ErrorAction Stop
    Write-Host "==> Relay installed: $hookDest" -ForegroundColor Green
} catch {
    if ($hookOld -and (Test-Path $hookOld) -and -not (Test-Path $hookDest)) { Rename-Item $hookOld (Split-Path $hookDest -Leaf) -ErrorAction SilentlyContinue }
    Write-Host "==> Relay NOT updated: $_" -ForegroundColor Red
}
# What agents will really be offered, asked of the installed relay itself.
$tools = '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | & $hookDest mcp-design 2>$null
if ("$tools" -match 'kanvas_tulis') { Write-Host "==> MCP tools OK. Start a NEW agent session to get them." -ForegroundColor Green }
else { Write-Host "==> MCP tools missing from $hookDest" -ForegroundColor Red }

Info "Done. Start: $exe"
