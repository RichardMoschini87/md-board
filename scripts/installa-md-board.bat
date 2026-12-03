@echo off
rem Installa MD Board per l'utente corrente (copia in %LOCALAPPDATA%\Programs,
rem sblocca i file, crea le scorciatoie) e mostra lo stato di Smart App Control.
setlocal

set "PS="
if exist "%~dp0installa-md-board.ps1" set "PS=%~dp0installa-md-board.ps1"
if not defined PS if exist "%~dp0installa-windows.ps1" set "PS=%~dp0installa-windows.ps1"

if not defined PS (
  echo Script PowerShell di installazione non trovato accanto a questo file.
  pause
  exit /b 1
)

powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%PS%" %*
set "RC=%ERRORLEVEL%"

echo.
if "%RC%"=="0" (
  echo Installazione completata. Trovi la scorciatoia sul Desktop.
) else (
  echo Installazione terminata con codice %RC%: leggi i messaggi sopra.
)
pause
exit /b %RC%
