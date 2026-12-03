---
title: Migrazione API v2
status: in-progress
agent: builder
updated: 2026-12-03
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
