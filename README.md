# MD Board

Dashboard desktop (Electron + JavaScript) per leggere e tenere traccia di una cartella di documentazione
markdown: piani, skills, agenti, stati di lavoro. Ogni **sottocartella** della cartella scelta diventa un
progetto; ogni file `.md` al suo interno è un documento consultabile con indice, metadati e badge di stato.

![Screenshot di MD Board](docs/screenshot.png)

## Funzioni

- **Scelta esplicita della cartella** (`Cambia cartella…`), ricordata tra un avvio e l'altro.
- **Progetti = sottocartelle**: elenco con numero di file, ultima modifica e pallino per le novità.
- **Scan veloce**: legge solo i metadati e le prime righe di ogni file (titolo, frontmatter, stato, tag);
  il contenuto viene letto solo quando apri un documento.
- **Markdown renderizzato** con GFM (tabelle, task list, code fence), sanitizzato con DOMPurify,
  toggle **Resa / Sorgente**, indice dei titoli apribile, apertura dei link nel browser.
- **Auto-refresh configurabile** (30 s / 1 / 3 / 5 / 15 min / off, default **3 minuti**) con countdown,
  refresh manuale (`Ctrl+R` o `F5`) e **fs.watch** per reagire subito alle modifiche
  (con fallback automatico al solo polling sui filesystem che non emettono notifiche).
- **Tracciamento modifiche**: badge `NEW` / `UPD` calcolati rispetto all'ultima volta che hai visto un file,
  persistiti su disco; `✓ tutto` segna tutto come visto.
- **Frontmatter** (`status`, `agent`, `tags`, `title`, `updated`, …) mostrato come scheda metadati e
  usato per i badge di stato e la ricerca.
- **Ricerca** su progetti, file, titoli, tag e agenti; ordinamento per recenti / nome / stato.
- **Robustezza**: cartella sparita o non leggibile → banner con `Riprova`, symlink ignorati,
  file > 2 MB e path fuori dalla root rifiutati, encoding non UTF-8 gestito.

## Avvio in sviluppo

```bash
npm install      # installa anche electron; copia marked/DOMPurify in renderer/vendor
npm run fixtures # opzionale: crea sample-docs/ con dati di esempio
npm start        # apre l'app
```

Altri comandi:

```bash
npm run test:scan   # test headless dello scanner
npm run smoke       # test end-to-end della UI via Chrome DevTools Protocol (richiede ambiente grafico)
```

## Creare l'eseguibile

```bash
npm run dist:win    # Windows: dist/MD-Board-<versione>-portable.exe + .zip
npm run dist:linux  # Linux: dist/MD-Board-<versione>.AppImage
```

Note:

- Il target `portable` produce un **singolo .exe** che non richiede installazione.
- La build Windows da Linux/WSL funziona senza wine perché `signAndEditExecutable` è `false`
  (di conseguenza l'exe non ha icona/metadati personalizzati e non è firmato).
- Per un installer `nsis` serve wine, oppure compilare da Windows (aggiungi `nsis` ai target in `build.win.target`).
- Al primo avvio Windows SmartScreen può chiedere conferma: *Ulteriori informazioni → Esegui comunque*
  (l'eseguibile non è firmato).

## Struttura della cartella documenti

```
documenti/
├── atlas-api/                  -> progetto "atlas-api"
│   ├── plans/api-v2.md
│   ├── agents/reviewer.md
│   └── skills/checklist.md
├── aurora-web/                 -> progetto "aurora-web"
│   └── ...
└── note-varie.md               -> progetto "(root)"
```

- Sottocartelle di primo livello = progetti (fino a 5 livelli di annidamento, max 6000 file).
- `node_modules`, `.git`, `dist`, `build`, `venv`, … sono ignorati; i symlink non vengono seguiti.
- Le cartelle `plans/`, `agents/`, `skills/`, `status/` (o i corrispondenti valori nel frontmatter)
  determinano la **categoria** mostrata come badge: `plan`, `agent`, `skill`, `status`, `prompt`, `spec`, `doc`.

## Formato consigliato dei markdown

Il frontmatter YAML è opzionale ma sblocca badge, filtri e scheda metadati:

```markdown
---
title: Migrazione API v2
status: in-progress      # todo | in-progress | blocked | review | done
agent: builder
updated: 2026-02-11
tags: [api, refactor]
summary: Spostare gli endpoint legacy su Fastify.
---

# Migrazione API v2

## Plan:

1. Inventariare gli endpoint
2. Portare gli endpoint in gruppi da 5

## Avanzamento

- [x] step 1
- [ ] step 2 `[DONE:1]`
```

Senza frontmatter il titolo è preso dal primo heading e la categoria dal nome della cartella/file.

## Scorciatoie

| Tasto | Azione |
| --- | --- |
| `Ctrl+R` / `F5` | Ricarica la cartella |
| `/` | Porta il focus sulla ricerca |
| `Esc` (nella ricerca) | Pulisce il filtro |
| `F12` / `Ctrl+Shift+I` | DevTools |
| `Enter` / `Spazio` | Apre la riga selezionata |

## Dove finiscono le impostazioni

| Sistema | Percorso |
| --- | --- |
| Windows | `%APPDATA%\MD Board\settings.json` e `state.json` |
| Linux | `~/.config/MD Board/settings.json` e `state.json` |

`settings.json` contiene cartella scelta, intervallo di refresh, ordinamento e tema;
`state.json` contiene la mappa dei file già visti (per i badge NEW/UPD).
Per i test è possibile sovrascrivere la cartella con la variabile `MDBOARD_USER_DATA`.

## Architettura

```
main.js            processo principale: finestra, dialog, IPC, fs.watch, sicurezza dei percorsi
preload.js         bridge contextBridge (contextIsolation: true, sandbox: true, no nodeIntegration)
lib/scanner.js     scansione cartelle + parsing frontmatter/heading/categoria (senza dipendenze)
lib/store.js       persistenza JSON atomica (settings.json / state.json)
renderer/          UI vanilla JS (marked + DOMPurify vendorizzati, nessun bundler)
scripts/           copy-vendor, fixtures, test scanner, smoke test CDP, helper PowerShell per Windows
```

## Limiti noti

- Sui filesystem senza inotify (9p/drvfs di WSL, SMB/NFS) il watcher viene disattivato con etichetta
  `solo polling`: l'app si aggiorna comunque all'intervallo scelto.
- Le modifiche strutturali (cartelle rinominate) sono visibili al refresh successivo, non istantaneamente.
- Nessuna scrittura sui documenti: l'app è di sola lettura (`↗` apre il file nell'editor di sistema).

## Possibili estensioni (fase 2)

Ricerca full-text nei contenuti con indice in memoria, notifiche desktop sui nuovi markdown,
vista timeline per progetto, export di un progetto in un unico markdown/PDF.
