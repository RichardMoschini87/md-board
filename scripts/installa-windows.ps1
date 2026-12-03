#Requires -Version 5.1
<#
.SYNOPSIS
  Installa MD Board nella cartella utente, sblocca i file e crea le scorciatoie.

.DESCRIPTION
  Windows 11 con Smart App Control attivo blocca QUALSIASI eseguibile non firmato
  ("Code Integrity ... did not meet the Enterprise signing level requirements").
  Questo script installa l'app e verifica lo stato di Smart App Control e Defender,
  spiegando cosa fare se il blocco e' attivo.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File installa-windows.ps1

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File installa-windows.ps1 -AddDefenderExclusion
#>
[CmdletBinding()]
param(
  [string]$ZipPath,
  [string]$TargetDir = (Join-Path $env:LOCALAPPDATA 'Programs\MD Board'),
  [switch]$Uninstall,
  [switch]$NoShortcuts,
  [switch]$AddDefenderExclusion
)

$ErrorActionPreference = 'Stop'

$AppName = 'MD Board'
$ExeName = 'MD Board.exe'
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = Split-Path -Parent $ScriptDir

function Write-Step($text) { Write-Host "  $text" }
function Write-Ok($text) { Write-Host "  [ok] $text" -ForegroundColor Green }
function Write-Warn2($text) { Write-Host "  [!] $text" -ForegroundColor Yellow }
function Write-Err($text) { Write-Host "  [x] $text" -ForegroundColor Red }

function Get-SacState {
  try {
    $value = (Get-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\CI\Policy' `
        -Name VerifiedAndReputablePolicyState -ErrorAction Stop).VerifiedAndReputablePolicyState
    switch ($value) {
      0 { return 'off' }
      1 { return 'on' }
      2 { return 'evaluation' }
      default { return "unknown($value)" }
    }
  } catch {
    return 'unavailable'
  }
}

function Test-IsAdmin {
  $identity = [Security.Principal.WindowsIdentity]::GetCurrent()
  return ([Security.Principal.WindowsPrincipal] $identity).IsInRole(
    [Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Remove-Shortcuts {
  $paths = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"),
    (Join-Path ([Environment]::GetFolderPath('Programs')) "$AppName.lnk")
  )
  foreach ($path in $paths) {
    if (Test-Path -LiteralPath $path) {
      Remove-Item -LiteralPath $path -Force
      Write-Step "rimossa scorciatoia: $path"
    }
  }
}

function New-Shortcuts($exePath, $workDir) {
  $shell = New-Object -ComObject WScript.Shell
  $targets = @(
    (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk"),
    (Join-Path ([Environment]::GetFolderPath('Programs')) "$AppName.lnk")
  )
  foreach ($linkPath in $targets) {
    $shortcut = $shell.CreateShortcut($linkPath)
    $shortcut.TargetPath = $exePath
    $shortcut.WorkingDirectory = $workDir
    $shortcut.IconLocation = $exePath
    $shortcut.Description = 'Dashboard dei markdown di progetto'
    $shortcut.Save()
    Write-Step "scorciatoia: $linkPath"
  }
}

function Find-Zip {
  if ($ZipPath) {
    if (-not (Test-Path -LiteralPath $ZipPath)) { throw "zip non trovato: $ZipPath" }
    return (Resolve-Path -LiteralPath $ZipPath).Path
  }
  $searchDirs = @($ScriptDir, (Join-Path $RepoRoot 'dist'), (Get-Location).Path)
  foreach ($dir in $searchDirs) {
    if (-not (Test-Path -LiteralPath $dir)) { continue }
    $found = Get-ChildItem -LiteralPath $dir -Filter 'MD-Board-*-x64.zip' -ErrorAction SilentlyContinue |
      Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if ($found) { return $found.FullName }
  }
  throw "nessun MD-Board-*-x64.zip trovato: passa -ZipPath <file.zip>"
}

# --------------------------------------------------------------------------
Write-Host ""
Write-Host "$AppName - installazione per l'utente corrente" -ForegroundColor Cyan
Write-Host "destinazione: $TargetDir"
Write-Host ""

if ($Uninstall) {
  Remove-Shortcuts
  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
    Write-Ok "cartella rimossa: $TargetDir"
  } else {
    Write-Step "cartella gia' assente: $TargetDir"
  }
  exit 0
}

$zip = Find-Zip
Write-Step "pacchetto: $zip"

$temp = Join-Path ([System.IO.Path]::GetTempPath()) ("mdboard-install-" + [Guid]::NewGuid().ToString('N'))
try {
  New-Item -ItemType Directory -Path $temp -Force | Out-Null
  Write-Step "estrazione in corso..."
  Expand-Archive -LiteralPath $zip -DestinationPath $temp -Force

  if (Test-Path -LiteralPath $TargetDir) {
    Remove-Item -LiteralPath $TargetDir -Recurse -Force
  }
  New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
  Copy-Item -Path (Join-Path $temp '*') -Destination $TargetDir -Recurse -Force
  Write-Ok "file copiati in $TargetDir"
} finally {
  if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Recurse -Force -ErrorAction SilentlyContinue }
}

$exe = Join-Path $TargetDir $ExeName
if (-not (Test-Path -LiteralPath $exe)) { Write-Err "eseguibile non trovato: $exe"; exit 1 }

Write-Step "rimozione del blocco 'file scaricato' (Mark of the Web)..."
Get-ChildItem -LiteralPath $TargetDir -Recurse -File | Unblock-File -ErrorAction SilentlyContinue
Write-Ok "file sbloccati"

if (-not $NoShortcuts) { New-Shortcuts $exe $TargetDir }

if ($AddDefenderExclusion) {
  if (Test-IsAdmin) {
    try {
      Add-MpPreference -ExclusionPath $TargetDir -ErrorAction Stop
      Write-Ok "esclusione Defender aggiunta per $TargetDir"
    } catch {
      Write-Warn2 "impossibile aggiungere l'esclusione: $($_.Exception.Message)"
    }
  } else {
    Write-Warn2 "l'esclusione Defender richiede una console da amministratore: rilanciare lo script come admin"
  }
}

# --------------------------------------------------------------------------
$sac = Get-SacState
Write-Host ""
Write-Host "stato sicurezza di Windows" -ForegroundColor Cyan
Write-Step "Smart App Control: $sac"

if ($sac -eq 'on') {
  Write-Host ""
  Write-Err "Smart App Control e' ATTIVO: blocca gli eseguibili non firmati."
  Write-Host "  Sintomo nei log (CodeIntegrity/Operational):" -ForegroundColor Gray
  Write-Host "    'Smart App Control Block' / 'did not meet the Enterprise signing level requirements'" -ForegroundColor Gray
  Write-Host ""
  Write-Host "  Opzione A - disattivarlo (scelta tua, non annullabile senza reset di Windows):" -ForegroundColor Yellow
  Write-Host "    Impostazioni > Privacy e sicurezza > Sicurezza di Windows >"
  Write-Host "    Controllo app e browser > Impostazioni di Controllo intelligente delle app > Disattiva"
  Write-Host "    (Microsoft: una volta disattivato non si puo' riattivare senza reinstallare Windows)"
  Write-Host ""
  Write-Host "  Opzione B - usarlo da WSL, senza eseguibile Windows (funziona subito):" -ForegroundColor Yellow
  Write-Host "    doppio click su 'avvia-md-board-wsl.vbs' (o .bat) in questa cartella"
  Write-Host ""
  Write-Host "  Opzione C - firmare il codice con un certificato riconosciuto (a pagamento)." -ForegroundColor Yellow
  Write-Host ""
  exit 2
}

if ($sac -eq 'evaluation') {
  Write-Warn2 "Smart App Control in valutazione: se l'app viene bloccata, vedi le opzioni sopra."
}

try {
  $threats = Get-MpThreatDetection -ErrorAction Stop | Where-Object {
    $_.Resources -like '*MD-Board*' -or $_.Resources -like '*MD Board*'
  }
  if ($threats) {
    Write-Warn2 "Defender ha rilevato in passato l'eseguibile portable (auto-estraente in %TEMP%)."
    Write-Step "usa la build 'cartella' (questo zip): non estrae nulla e non viene flaggata."
    Write-Step "per pulire: Sicurezza di Windows > Protezione da virus e minacce > Cronologia protezione"
  }
} catch {
  Write-Step "cronologia Defender non leggibile (serve una console da amministratore)"
}

Write-Host ""
Write-Ok "installazione completata"
Write-Step "avvio: $exe"
Write-Step "disinstallazione: powershell -ExecutionPolicy Bypass -File `"$($MyInvocation.MyCommand.Path)`" -Uninstall"
exit 0
