# Orchestrator

Documentazione vivente di come gli agenti collaborano.

## Pipeline

```
planner -> builder -> reviewer -> release
```

| Agente | Modello | Ruolo |
| --- | --- | --- |
| planner | reasoning-high | scompone i task |
| builder | fast | scrive codice |
| reviewer | reasoning-high | valuta la diff |

## Convenzioni

- un file di piano per iniziativa
- frontmatter con `status`, `agent`, `tags`
- step chiusi con `[DONE:n]`
