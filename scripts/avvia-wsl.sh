#!/usr/bin/env bash
# Avvia MD Board sfruttando il binario Electron locale (nessuna installazione).
# Funziona anche con Smart App Control attivo su Windows, perché non esegue
# alcun eseguibile Windows: il processo gira dentro WSL e la finestra viene
# mostrata dal server grafico (WSLg).
set -euo pipefail

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ELECTRON_BIN="$APP_DIR/node_modules/electron/dist/electron"
LIB_DIR="${MDBOARD_LIB_DIR:-$HOME/.local/share/mdboard-libs}"

cd "$APP_DIR"

if [ ! -x "$ELECTRON_BIN" ]; then
  cat >&2 <<EOF
Binario Electron mancante in: $ELECTRON_BIN

Sistema il progetto con:
  cd "$APP_DIR"
  npm install
EOF
  exit 1
fi

# Su WSL alcune librerie di sistema possono mancare: se abbiamo la copia
# locale (scripts/setup-wsl-libs.sh) la usiamo, altrimenti diamo istruzioni.
missing="$(ldd "$ELECTRON_BIN" 2>/dev/null | grep 'not found' || true)"
if [ -n "$missing" ]; then
  if [ -d "$LIB_DIR/usr/lib/x86_64-linux-gnu" ]; then
    export LD_LIBRARY_PATH="$LIB_DIR/usr/lib/x86_64-linux-gnu${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
  else
    cat >&2 <<EOF
Librerie di sistema mancanti:
$(echo "$missing" | sed 's/^/  /')

Due possibilità:
  1) (consigliata, senza sudo) bash "$APP_DIR/scripts/setup-wsl-libs.sh"
  2) con sudo: sudo apt-get install -y libnss3 libnspr4 libasound2t64
EOF
    exit 1
  fi
fi

exec "$ELECTRON_BIN" "$APP_DIR" "$@"
