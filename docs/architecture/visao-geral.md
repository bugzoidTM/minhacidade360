# Visão geral da arquitetura (estado da Fase 0)

```text
                         ┌────────── Traefik/TLS (Swarm, rede Nutef) ──────────┐
   Visitante/PWA ───────►│  /            → web   (Next.js SSR)                  │
                         │  /api/v1/*    → api   (Fastify; remove o prefixo /api)│
                         └──────────────────────────────────────────────────────┘
                                   │ web: só dados públicos (F1)         │
                                   ▼                                      ▼
                          packages/ui · domain · contracts          apps/api ── pg ──► PostgreSQL 16 + PostGIS
                                                                          │            (RLS em todas as tabelas)
   ETL (CLI, offline) ──► candidatos/quarentena (arquivos) ─(F1-01)──► mc_worker ───────┘
   (Receita em streaming; nada bruto é guardado)
```

## Módulos e dependências (direção única)

`domain` (puro) ← `contracts` · `db` · `etl` ← `api` · `web` (+ `ui`). O 3D (opcional) consumirá o **mesmo
endpoint geográfico** do 2D e nunca acessa dado sensível. Regra de domínio vive no backend/banco, não no n8n.

## Camadas de autorização (defesa em profundidade)

1. **API** decide com `can()` (`packages/domain/src/rbac.ts`) e autentica (ADR 0004, pendente).
2. **Banco** impõe com RLS: `SET LOCAL ROLE mc_app` + `mc.user_id`/`mc.mfa` por transação; `mc.can()` lê os
   vínculos por conta própria (ADR 0002). **Teste de paridade** mantém as duas iguais.
3. **Gatilhos**: publicação, transição, coordenada no município, colunas restritas, auditoria imutável.
4. **Papéis de conexão** sem superusuário/BYPASSRLS; a API recusa ficar pronta se violados (`/readyz`).

## Modelo de dados (Fase 0)

`cities` · `categories`/`category_cnae` · `users`/`memberships` · `audit_logs` · `businesses` (+ `business_locations`,
`business_contacts`, `business_hours`, `business_categories`) · `source_records`/`field_provenance`/`suppressions`.
Claims, correções, mídia, catálogo, orçamentos, cobrança etc. entram nas fases dos seus requisitos.

## Fluxo de dados do guia (F1)

Fonte autorizada → ETL (filtra município/situação/CNAE, aplica a política de publicação) → **candidato** →
`importado` → revisão humana → `publicado` (guarda do banco) → perfil público com origem e data. O comerciante
reivindica (prova de vínculo), corrige e autoriza contatos; correções sensíveis voltam à moderação.
