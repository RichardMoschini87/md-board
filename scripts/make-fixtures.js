'use strict';

/**
 * Genera una cartella di esempio (`sample-docs/`) con progetti finti,
 * utile per provare l'app senza toccare i documenti veri.
 *
 *   npm run fixtures
 */

const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..', 'sample-docs');

function now(offsetMinutes = 0) {
  return new Date(Date.now() - offsetMinutes * 60000).toISOString().slice(0, 10);
}

const files = {
  'atlas-api/plans/2026-02-api-migration.md': `---
title: Migrazione API v2
status: in-progress
agent: builder
updated: ${now(0)}
tags: [api, refactor]
summary: Spostare gli endpoint legacy su Fastify e spegnere la v1 entro marzo.
---

# Migrazione API v2

## Contesto

La v1 usa Express 4 e 12 middleware duplicati. La v2 deve esporre lo stesso contratto,
ma con validazione Zod e test di contratto generati.

## Plan:

1. Inventariare gli endpoint v1 e i consumer registrati
2. Introdurre il layer di validazione condiviso
3. Portare gli endpoint in gruppi da 5 con test di contratto
4. Aggiornare SDK e changelog
5. Spegnere la v1 dopo 30 giorni di shadow traffic

## Stato attuale

| Endpoint | Portato | Note |
| --- | --- | --- |
| GET /users | sì | cache redis |
| POST /orders | no | dipende da billing |
| GET /reports | sì | paginazione nuova |

### Blocchi

- Il team billing non ha ancora esposto l'openapi aggiornato
- Serve un token di servizio per i test in staging
`,

  'atlas-api/agents/reviewer.md': `---
title: Reviewer
status: active
agent: reviewer
tags: [qa, review]
---

# Agent: Reviewer

## Skill

- \`code-review\`: legge la diff e produce checklist
- \`regression-hunt\`: cerca rotture nei test esistenti

## Prompt base

> Sei un reviewer severo. Elenca prima i rischi, poi i nit.

## Stato

- [x] onboarding sul repo
- [ ] calibrazione soglia rumore
`,

  'atlas-api/skills/migration-checklist.md': `---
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

\`\`\`bash
rg "legacy" src --files-with-matches
\`\`\`
`,

  'aurora-web/plans/2026-02-landing-refresh.md': `---
title: Refresh landing page
status: done
agent: builder
updated: ${now(180)}
tags: [frontend, design]
summary: Nuova hero, social proof e pricing semplificato.
---

# Refresh landing page

## Plan:

1. ~~Riscrivere la hero~~ [DONE:1]
2. ~~Aggiungere social proof~~ [DONE:2]
3. ~~Semplificare il pricing a 3 tier~~ [DONE:3]
4. Lighthouse > 95 su mobile

## Note

Il redesign ha portato +18% di conversione sul form demo.
`,

  'aurora-web/agents/builder.md': `---
title: Builder
status: in-progress
agent: builder
tags: [implementation]
---

# Agent: Builder

Responsabilità: implementare i task approvati dal planner, un commit per step.

## Regole

- mai toccare \`main\` direttamente
- ogni PR deve avere test
- aggiornare il file di piano con \`[DONE:n]\`
`,

  'aurora-web/status/2026-02-standup.md': `# Standup — ${now(1)}

## Fatto

- Landing online con A/B test attivo
- Fix del form contatti su Safari

## In corso

- Refactor del design system (token colore)

## Bloccato

- Serve review legale sul nuovo copy pricing
`,

  'orchestrator/README.md': `# Orchestrator

Documentazione vivente di come gli agenti collaborano.

## Pipeline

\`\`\`
planner -> builder -> reviewer -> release
\`\`\`

| Agente | Modello | Ruolo |
| --- | --- | --- |
| planner | reasoning-high | scompone i task |
| builder | fast | scrive codice |
| reviewer | reasoning-high | valuta la diff |

## Convenzioni

- un file di piano per iniziativa
- frontmatter con \`status\`, \`agent\`, \`tags\`
- step chiusi con \`[DONE:n]\`
`,

  'note-varie.md': `# Note sparse

Promemoria fuori progetto: rinnovare i token API entro il 30, archiviare i log di febbraio.
`,
};

fs.rmSync(root, { recursive: true, force: true });

for (const [relative, content] of Object.entries(files)) {
  const target = path.join(root, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

console.log(`Fixture create in ${root} (${Object.keys(files).length} file markdown)`);
