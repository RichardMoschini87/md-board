---
title: MD Board — piano di realizzazione
status: done
agent: pi-coding-agent
updated: 2026-12-03
tags: [electron, markdown, dashboard, plan]
summary: Dashboard Electron per leggere una cartella di markdown (piani, skills, agenti, stati) con auto-refresh a 3 minuti ed eseguibile Windows portabile.
---

# MD Board — piano di realizzazione

## Obiettivo

App desktop per consultare una cartella di documentazione markdown prodotta dagli agenti:
sottocartelle = progetti, file `.md` = documenti, con stato di avanzamento leggibile a colpo d'occhio
e aggiornamento automatico periodico.

## Vincoli decisi in partenza

- Electron + JavaScript puro, nessun bundler, `contextIsolation: true`, `nodeIntegration: false`.
- Lettura **solo su scelta esplicita** dell'utente, nessun accesso silenzioso ad altre cartelle.
- Auto-refresh ogni 3 minuti, con refresh manuale e watcher come acceleratore.
- Output finale: eseguibile Windows (`.exe`) portabile, buildabile da WSL/Linux senza wine.

## Plan:

1. Setup progetto: `npm init`, electron + electron-builder (dev), marked + DOMPurify vendorizzati nel renderer [DONE:1]
2. Struttura file: `main.js`, `preload.js`, `lib/`, `renderer/`, `scripts/`, README [DONE:2]
3. Selezione cartella esplicita con dialog, path persistito in `<userData>/settings.json` [DONE:3]
4. Scanner in main process: sottocartelle = progetti, ricorsione limitata, soli metadati leggeri [DONE:4]
5. Frontmatter YAML per `status` / `agent` / `tags`, fallback su nome cartella e file per la categoria [DONE:5]
6. Lettura contenuto on-demand con anti path-traversal e cap a 2 MB [DONE:6]
7. Rendering markdown GFM sanitizzato, toggle Resa/Sorgente, outline dei titoli [DONE:7]
8. UI a tre pannelli con badge NEW/UPD, filtri, ordinamenti, countdown e banner di errore [DONE:8]
9. Auto-reload a intervallo configurabile + `fs.watch` con accodamento degli eventi e fallback polling [DONE:9]
10. Robustezza: root sparita, permessi negati, symlink, encoding non UTF-8, file cancellati [DONE:10]
11. Packaging: portable `.exe` + `.zip`, `asar`, `signAndEditExecutable: false`, target AppImage [DONE:11]
12. Verifica: test dello scanner + smoke test end-to-end via CDP + avvio dell'exe su Windows [DONE:12]
13. README con avvio dev, build, percorsi di configurazione e formato md consigliato agli agenti [DONE:13]
14. Fase 2 opzionale: ricerca full-text, notifiche desktop, timeline per progetto, export md/PDF — **proposta, non eseguita**

## Decisioni tecniche

| Tema | Scelta | Motivo |
| --- | --- | --- |
| Dipendenze renderer | marked + DOMPurify copiati in `renderer/vendor/` | nessun bundler, `dependencies` vuoto → asar più leggero |
| Sicurezza | preload con `contextBridge`, `sandbox: true`, IPC tipizzati | nessun accesso a Node dal renderer |
| Scan | solo metadati + prime 16 KB, cache per `mtime`/`size` | 8 file in ~46 ms, nessun file intero in memoria |
| Visibilità modifiche | `state.json` con mappa `relPath → mtime` visto | badge NEW/UPD sopravvivono al riavvio |
| Auto-refresh | timer nel renderer + `fs.watch` con debounce 1,5 s | polling garantito, reattività quando il fs notifica |
| FS senza inotify | rilevamento via `statfs` (9p, FUSE, SMB, NFS) | su drvfs WSL il watcher non emette eventi: si passa a `solo polling` |
| Packaging | `portable` + `zip` senza `nsis` | `nsis` richiede wine su Linux e falliva con `spawn wine ENOENT` |

## Verifica

- `npm run test:scan` → 3 progetti, 8 file, frontmatter/categorie/stati corretti.
- `npm run smoke` → 20 controlli end-to-end via Chrome DevTools Protocol, tutti verdi
  (rendering, filtri, badge, refresh manuale, auto-refresh a timer, watcher, root sparita, path invalido, zero errori CSP).
- Build Windows eseguita da WSL, checksum verificato dopo la copia su `C:`, app avviata su Windows
  con 4 progetti letti da `C:\vibe\docs` e watcher attivo: `docs/screenshot.png`.

## Rischi residui

- Eseguibile non firmato e senza icona personalizzata (manca `rcedit`/wine): SmartScreen avvisa al primo avvio.
- Su volumi di rete l'aggiornamento dipende solo dal polling.
- Nessuna scrittura sui documenti: l'app è di sola lettura per scelta.
