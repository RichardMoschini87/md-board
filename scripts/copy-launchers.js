'use strict';

/**
 * Copia installer e launcher nella cartella dist/ dopo la build.
 *
 *   node scripts/copy-launchers.js
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'dist');
const files = [
  ['scripts/installa-windows.ps1', 'installa-md-board.ps1'],
  ['scripts/installa-md-board.bat', 'installa-md-board.bat'],
  ['scripts/avvia-md-board-wsl.bat', 'avvia-md-board-wsl.bat'],
  ['scripts/avvia-md-board-wsl.vbs', 'avvia-md-board-wsl.vbs'],
  ['scripts/avvia-wsl.sh', 'avvia-wsl.sh'],
];

if (!fs.existsSync(dist)) {
  console.log('[launchers] dist/ non esiste: niente da fare');
  process.exit(0);
}

for (const [from, to] of files) {
  const source = path.join(root, from);
  if (!fs.existsSync(source)) {
    console.warn(`[launchers] manca ${from}`);
    continue;
  }
  fs.copyFileSync(source, path.join(dist, to));
  console.log(`[launchers] ${to}`);
}

const zip = fs
  .readdirSync(dist)
  .filter((name) => /^MD-Board-.*-x64\.zip$/.test(name))
  .sort()
  .pop();

console.log('\nSu Windows:');
console.log('  1. estrai lo zip (o esegui installa-md-board.bat come utente normale)');
console.log('  2. se Smart App Control e\' attivo, usa avvia-md-board-wsl.vbs');
if (zip) console.log(`  zip pronto: dist/${zip}`);
