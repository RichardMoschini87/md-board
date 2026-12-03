---
title: MD Board — documentazione del progetto
status: done
agent: pi-coding-agent
tags: [indice, electron]
summary: Indice della documentazione di MD Board: piano di realizzazione e stato dei lavori.
---

# MD Board — documentazione

Cartella pensata per essere aperta direttamente con MD Board (basta scegliere questa cartella come root):
`md-board` diventa un progetto, `plans/` e `status/` le categorie.

## Contenuto

| File | Cosa contiene |
| --- | --- |
| [`plans/2026-12-03-md-board-plan.md`](plans/2026-12-03-md-board-plan.md) | Piano di realizzazione, decisioni tecniche, verifica, rischi |
| [`status/2026-12-03-stato-lavori.md`](status/2026-12-03-stato-lavori.md) | Stato dei lavori, artifact, test eseguiti, prossimi passi |
| [`../screenshot.png`](../screenshot.png) | Screenshot dell'app in esecuzione su Windows |

## Come aprire questa documentazione

```bash
npm start          # oppure doppio click su dist/MD-Board-1.0.0-portable.exe
# poi: "Cambia cartella…" → seleziona <repo>/docs
```

## Convenzioni usate in questi file

- frontmatter con `title`, `status`, `agent`, `tags`, `summary` (letto dall'app per badge e filtri);
- sezioni `## Plan:` con passi numerati e marcatori `[DONE:n]`;
- nessun contenuto sensibile: la documentazione descrive solo il progetto.
