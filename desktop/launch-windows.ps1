<#
.SYNOPSIS
  Launch maimai B50 Video Studio Desktop (Chromeless WebView + Local Hardware Renderer, Zero GitHub Dependency)
.DESCRIPTION
  Starts desktop/server.mjs on an ephemeral loopback port (127.0.0.1), waits until ready,
  and opens a dedicated lightweight Edge/Chrome WebView app window (--app=...).
  When the app window closes, the local Node bridge shuts down cleanly.
#>
[CmdletBinding()]
param(
  [int]$Port = 0,
  [switch]$NoWait,
  [switch]$SkipBuildCheck
)

$ErrorActionPreference = "Stop"

$DesktopDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $DesktopDir
$ServerScript = Join-Path $DesktopDir "server.mjs"
$EditorDir = Join-Path $ProjectRoot "editor"
$EditorDistIndex = Join-Path $EditorDir "dist\index.html"
$RuntimeDir = Join-Path $DesktopDir ".runtime"

# 1. Check Node.js
$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
  Write-Host "[ERROR] Node.js 22+ is required. Please install from https://nodejs.org/" -ForegroundColor Red
  Read-Host "Press Enter to exit"
  exit 1
}

# 2. Check FFmpeg (warn only so editor still opens for editing/preview)
$ffmpegCmd = Get-Command ffmpeg -ErrorAction SilentlyContinue
if (-not $ffmpegCmd) {
  Write-Host "[WARN] FFmpeg was not found in PATH. Editing & B50 import will work, but local video rendering requires FFmpeg." -ForegroundColor Yellow
}

# 3. Auto-build editor/dist if missing
if (-not $SkipBuildCheck -and -not (Test-Path $EditorDistIndex)) {
  Write-Host "[Desktop] editor/dist not found — building editor UI once..." -ForegroundColor Cyan
  Push-Location $EditorDir
  try {
    if (-not (Test-Path (Join-Path $EditorDir "node_modules"))) {
      npm install
    }
    $env:VITE_BASE = "/"
    npm run build
  } finally {
    Pop-Location
  }
}

# 4. Prepare runtime directory & ready-file
New-Item -ItemType Directory -Path $RuntimeDir -Force | Out-Null
$readyFile = Join-Path $RuntimeDir ("ready-" + [guid]::NewGuid().ToString("N") + ".json")
$stdoutLog = Join-Path $RuntimeDir "server.stdout.log"
$stderrLog = Join-Path $RuntimeDir "server.stderr.log"

$serverArgs = @($ServerScript, "--port", "$Port", "--ready-file", $readyFile)
$serverProc = Start-Process -FilePath $nodeCmd.Source `
  -ArgumentList $serverArgs `
  -WorkingDirectory $ProjectRoot `
  -RedirectStandardOutput $stdoutLog `
  -RedirectStandardError $stderrLog `
  -WindowStyle Hidden `
  -PassThru

try {
  # 5. Wait up to 20s for bridge readiness (includes 1-frame hardware encoder probe)
  $deadline = (Get-Date).AddSeconds(20)
  $ready = $null
  while ((Get-Date) -lt $deadline) {
    if ($serverProc.HasExited) {
      $errText = if (Test-Path $stderrLog) { Get-Content $stderrLog -Raw } else { "" }
      throw "Desktop bridge exited unexpectedly (code $($serverProc.ExitCode)): $errText"
    }
    if (Test-Path $readyFile) {
      try {
        $raw = Get-Content $readyFile -Raw
        if ($raw) {
          $ready = $raw | ConvertFrom-Json
          break
        }
      } catch {
        # file still being written
      }
    }
    Start-Sleep -Milliseconds 150
  }

  if (-not $ready -or -not $ready.url) {
    throw "Timed out waiting for desktop bridge server to become ready."
  }

  $appUrl = $ready.url
  Write-Host "[Desktop] Ready at $appUrl (recommended encoder: $($ready.recommendedEncoder))" -ForegroundColor Green

  # 6. Locate native Chromium WebView browser (Edge preinstalled on Windows 10/11)
  $browserCandidates = @(
    "$env:ProgramFiles(x86)\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe",
    "$env:LocalAppData\Google\Chrome\Application\chrome.exe",
    "$env:ProgramFiles\BraveSoftware\Brave-Browser\Application\brave.exe"
  )
  $browserExe = $browserCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

  if ($browserExe) {
    $profileDir = Join-Path $env:LocalAppData "MaimaiB50Studio\webview-profile"
    New-Item -ItemType Directory -Path $profileDir -Force | Out-Null

    $browserArgs = @(
      "--app=$appUrl",
      "--user-data-dir=$profileDir",
      "--window-size=1440,920",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check"
    )

    Write-Host "[Desktop] Launching WebView shell: $browserExe" -ForegroundColor Cyan
    $browserProc = Start-Process -FilePath $browserExe -ArgumentList $browserArgs -PassThru

    if (-not $NoWait) {
      $browserProc.WaitForExit()
    } else {
      Write-Host "[Desktop] Running in background (-NoWait). Server PID: $($serverProc.Id)" -ForegroundColor Gray
      return
    }
  } else {
    Write-Host "[Desktop] Edge/Chrome not found — opening in default browser: $appUrl" -ForegroundColor Yellow
    Start-Process $appUrl
    if (-not $NoWait) {
      Write-Host "Press Ctrl+C or Enter to stop the local Desktop Bridge server..." -ForegroundColor Yellow
      Read-Host | Out-Null
    } else {
      return
    }
  }
} finally {
  if (Test-Path $readyFile) {
    Remove-Item $readyFile -Force -ErrorAction SilentlyContinue
  }
  if (-not $NoWait -and $serverProc -and -not $serverProc.HasExited) {
    Write-Host "[Desktop] Stopping local bridge server (PID $($serverProc.Id))..." -ForegroundColor Gray
    Stop-Process -Id $serverProc.Id -Force -ErrorAction SilentlyContinue
  }
}
