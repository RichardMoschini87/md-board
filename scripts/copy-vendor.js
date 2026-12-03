'use strict';

const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const vendorDir = path.join(root, 'renderer', 'vendor');

const sources = [
  ['node_modules/marked/lib/marked.umd.js', 'marked.umd.js'],
  ['node_modules/dompurify/dist/purify.min.js', 'purify.min.js'],
];

fs.mkdirSync(vendorDir, { recursive: true });
for (const [from, to] of sources) {
  const source = path.join(root, from);
  const target = path.join(vendorDir, to);
  if (!fs.existsSync(source)) {
    if (fs.existsSync(target)) {
      console.warn(`[vendor] sorgente mancante: ${from} — uso la copia già presente`);
      continue;
    }
    console.error(`[vendor] sorgente mancante: ${from} (esegui npm install)`);
    process.exit(1);
  }
  fs.copyFileSync(source, target);
  const size = (fs.statSync(target).size / 1024).toFixed(1);
  console.log(`[vendor] ${to} (${size} KB)`);
}
