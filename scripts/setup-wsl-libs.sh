#!/usr/bin/env bash
# Scarica (senza sudo) le librerie di sistema che Electron richiede su WSL
# e le estrae in ~/.local/share/mdboard-libs.
set -euo pipefail

LIB_DIR="${MDBOARD_LIB_DIR:-$HOME/.local/share/mdboard-libs}"
APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ELECTRON_BIN="$APP_DIR/node_modules/electron/dist/electron"

if [ ! -x "$ELECTRON_BIN" ]; then
  echo "Prima esegui 'npm install' in $APP_DIR" >&2
  exit 1
fi

if ! ldd "$ELECTRON_BIN" 2>/dev/null | grep -q 'not found'; then
  echo "Tutte le librerie sono gia' disponibili: niente da fare."
  exit 0
fi

if ! command -v apt-get >/dev/null || ! command -v dpkg-deb >/dev/null; then
  echo "Servono apt-get e dpkg-deb (Ubuntu/Debian)." >&2
  exit 1
fi

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT
cd "$WORK_DIR"

PACKAGES=(libnss3 libnspr4)
if apt-cache show libasound2t64 >/dev/null 2>&1; then
  PACKAGES+=(libasound2t64)
else
  PACKAGES+=(libasound2)
fi

echo "Scarico: ${PACKAGES[*]}"
if ! apt-get download "${PACKAGES[@]}" >/dev/null 2>&1; then
  echo "Liste apt non aggiornate: riprovo con liste temporanee..."
  mkdir -p lists/partial
  apt-get update -o Dir::State::Lists="$WORK_DIR/lists" -o Dir::Cache="$WORK_DIR/cache" >/dev/null
  apt-get download -o Dir::State::Lists="$WORK_DIR/lists" "${PACKAGES[@]}" >/dev/null
fi

mkdir -p "$LIB_DIR"
for deb in ./*.deb; do
  dpkg-deb -x "$deb" "$LIB_DIR"
done

echo "Librerie estratte in: $LIB_DIR"
LD_LIBRARY_PATH="$LIB_DIR/usr/lib/x86_64-linux-gnu" ldd "$ELECTRON_BIN" | grep 'not found' && {
  echo "Alcune librerie restano mancanti: installale con sudo apt-get." >&2
  exit 1
}

echo "Fatto: ora 'bash scripts/avvia-wsl.sh' (o 'npm start') avvia l'app."
