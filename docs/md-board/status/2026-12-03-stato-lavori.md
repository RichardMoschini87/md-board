---
title: MD Board — stato dei lavori
status: done
agent: pi-coding-agent
updated: 2026-12-03
tags: [electron, status, riepilogo]
summary: Fase 1 completata e verificata (sviluppo, test e build .exe); fase 2 opzionale non avviata.
---

# MD Board — stato dei lavori

**Aggiornato:** 2026-12-03 23:58
**Fase:** 1 (MVP) — completata e verificata
**Eseguibile:** `dist/MD-Board-1.0.0-portable.exe` (105 MB, portable, unsigned)

## Cosa fa oggi

| Funzione | Stato | Come è verificata |
| --- | --- | --- |
| Scelta esplicita della cartella | ✅ | smoke test + prova reale su Windows |
| Progetti = sottocartelle, `(root)` per i md in radice | ✅ | `npm run test:scan`, smoke |
| Scan veloce (metadati + prime righe) | ✅ | 8 file in 46 ms su fixture |
| Rendering markdown GFM sanitizzato | ✅ | smoke (`documento renderizzato`, zero errori CSP) |
| Toggle Resa / Sorgente | ✅ | smoke (`toggle sorgente`) |
| Outline dei titoli | ✅ | smoke (`outline headings`) |
| Frontmatter → stato, `@agente`, tag, scheda metadati | ✅ | test scanner + screenshot |
| Badge NEW / UPD + `✓ tutto`, persistiti | ✅ | smoke (badge al primo avvio, pulizia) |
| Filtro ricorsivo e ordinamenti (recenti/nome/stato) | ✅ | smoke (`filtro di ricerca`) |
| Auto-refresh 3 min configurabile + countdown | ✅ | smoke (`auto-refresh temporizzato`, 30 s) |
| `fs.watch` con ricarica del documento aperto | ✅ | smoke (`watch: documento ricaricato`) |
| Root sparita → banner + `Riprova` | ✅ | smoke (rename a runtime) |
| Percorso fuori dalla root / file > 2 MB rifiutati | ✅ | smoke + codice `resolveInsideRoot` |
| Build `.exe` portabile senza wine | ✅ | artifact + lancio reale su Windows |
| Icona e firma dell'eseguibile | ⚠️ assenti | richiede `rcedit`/certificato |

## Artifact

| File | Dimensione | Note |
| --- | --- | --- |
| `dist/MD-Board-1.0.0-portable.exe` | 109.608.978 B | sha256 `61b1e549…` (doppio click, nessuna installazione) |
| `dist/MD-Board-1.0.0-x64.zip` | 153.619.435 B | alternativa non compressa in exe |
| `docs/screenshot.png` | — | screenshot reale dell'exe su Windows |

## Codice (righe)

| File | Righe | Ruolo |
| --- | --- | --- |
| `main.js` | 446 | finestra, dialog, IPC, watcher, path-safety |
| `preload.js` | 36 | bridge `contextBridge` |
| `lib/scanner.js` | 479 | scan cartelle + frontmatter + categorie |
| `lib/store.js` | 70 | persistenza JSON atomica |
| `renderer/app.js` | 953 | UI, stato, rendering, timer |
| `renderer/styles.css` | 1246 | tema scuro/chiaro, layout, markdown |
| `renderer/index.html` | 135 | struttura e CSP |
| `scripts/*.js` | 627 | vendor, fixture, test scanner, smoke CDP |

## Test eseguiti (ultimo giro)

```
✔ scanner: 3 progetti, 8 file, frontmatter/categorie/stati ok
✔ 20/20 controlli smoke (UI, watcher, timer, errori) — zero errori console/CSP
✔ build Windows + lancio su Windows: 4 progetti / 8 file da C:\vibe\docs
```

## Dove vive la configurazione

- Windows: `%APPDATA%\MD Board\settings.json` e `state.json`
- Linux: `~/.config/MD Board/settings.json` e `state.json`
- Override per i test: variabile d'ambiente `MDBOARD_USER_DATA`

## Blocchi

Nessuno. La demo `C:\vibe\docs` contiene 8 markdown di esempio rimossi i quali l'app resta vuota
finché non si sceglie una cartella.

## Prossimi passi possibili (fase 2, non avviati)

- [ ] Ricerca full-text nei contenuti con indice in memoria
- [ ] Notifica desktop quando un agente aggiunge un nuovo markdown
- [ ] Vista timeline per progetto (chi ha scritto cosa, quando)
- [ ] Export di un progetto in un singolo markdown / PDF
- [ ] Icona `.ico` e firma dell'eseguibile (build da Windows)
