@echo off
rem Avvia MD Board dentro WSL: nessun eseguibile Windows non firmato,
rem quindi Smart App Control non blocca nulla.
setlocal enabledelayedexpansion

set "HERE=%~dp0"
set "WPATH="
for /f "usebackq delims=" %%p in (`wsl.exe -e wslpath -a "%HERE%." 2^>nul`) do set "WPATH=%%p"

if not defined WPATH (
  echo.
  echo WSL non risulta disponibile su questo PC.
  echo In alternativa: estrai lo zip e usa installa-md-board.bat
  echo ^(Smart App Control deve essere disattivato per eseguire i file .exe non firmati^).
  echo.
  pause
  exit /b 1
)

wsl.exe -e bash -lc "cd '!WPATH!' && ./avvia-wsl.sh"
if errorlevel 1 (
  echo.
  echo Avvio non riuscito: vedi il messaggio sopra.
  pause
  exit /b 1
)
exit /b 0
