---
title: Skill — migration checklist
status: todo
agent: planner
tags: [skill, migration]
---

# Skill: migration checklist

1. Mappa le dipendenze
2. Definisci rollback
3. Scrivi test di parità
4. Shadow traffic per 2 settimane
5. Rimuovi feature flag

```bash
rg "legacy" src --files-with-matches
```
