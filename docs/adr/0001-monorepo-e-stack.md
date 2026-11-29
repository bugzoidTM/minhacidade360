# ADR 0001 — Monorepo, linguagem e stack

**Estado:** Aceita (28/11/2026) · aprovada pelo dono com a Fase 0 · **Requisitos:** F0-01 · **Substitui:** —

## Contexto

O PRD (§5.1) propõe Next.js + TypeScript, backend modular (NestJS "ou equivalente"), PostgreSQL/PostGIS,
Redis/BullMQ, MapLibre e Docker Compose. A equipe é enxuta e apoiada por agentes de código; o PC de
desenvolvimento **não tem Docker nem PostgreSQL** e o disco do projeto tem ~5 GB livres; a VPS é compartilhada.

## Decisão

- **Monorepo pnpm** (`apps/*`, `packages/*`), TypeScript estrito (`strict`, `noUncheckedIndexedAccess`,
  `verbatimModuleSyntax`). Pacotes internos são **"just-in-time"**: exportam `src/*.ts` e quem consome
  compila (Next `transpilePackages`; API empacotada por tsup; Vitest/tsx direto).
- **Web:** Next.js 16 + React 19, CSS próprio com *design tokens* (sem framework CSS), fontes
  autohospedadas (Overpass e Atkinson Hyperlegible, OFL), SSR para páginas públicas.
- **API:** **Fastify 5 + Zod 4** (o "equivalente" do PRD): módulos por domínio, contratos em
  `packages/contracts`. OpenAPI entra junto com os primeiros endpoints de negócio (F1), não antes.
- **Testes:** Vitest 5 (projetos por pacote), Testing Library + vitest-axe, PGlite+PostGIS para banco.
- **Qualidade:** ESLint 9 + typescript-eslint + jsx-a11y, Prettier, varredura de segredos e política de
  licenças próprias, tudo reunido em `pnpm verify` (= CI).
- **Adiados (YAGNI):** Redis/BullMQ (nenhum trabalho assíncrono medido; o ETL roda como CLI), n8n, IA,
  pagamentos, mídia. Voltam com o requisito que os exige.

### Versões fixadas e por quê

| Ferramenta | Versão | Observação |
|---|---|---|
| Node | ≥ 24 (CI 24; PC de dev 26.1) | LTS |
| pnpm | 10.4.1 | `onlyBuiltDependencies: []` e `ignoredOptionalDependencies: [sharp]` ficam em `package.json > pnpm` (a 10.4 não lê do `pnpm-workspace.yaml`) |
| TypeScript | **5.9.3** (não 7.0.2) | `typescript-eslint` 8.74 aceita `<6.1.0` |
| ESLint | **9.39.5** (não 10) | `eslint-plugin-jsx-a11y` 6.10 declara peers até a v9 |
| Next / React | 16.4.6 / 19.3.1 | |
| MapLibre GL JS | 6.20.0 | worker servido da nossa origem (ver abaixo) |

## Consequências

- Rever TS/ESLint a cada fase (risco R9 do plano).
- **MapLibre 6 e Turbopack:** o MapLibre deriva a URL do worker de `import.meta.url`, que o Turbopack
  reescreve. Solução: `scripts/copy-maplibre-worker.mjs` copia `maplibre-gl-worker.mjs` para
  `public/vendor/` (gerado, fora do Git) e `setWorkerUrl()` aponta para a nossa origem — compatível com
  `worker-src 'self'`, sem CDN.
- `sharp` (libvips, LGPL-3.0) é dependência *opcional* do Next e foi excluído; `images.unoptimized`.

## Pendências de segurança (registradas, não esquecidas)

- ~~**CSP com `script-src 'unsafe-inline'`**~~ — **resolvida em 29/11/2026 (F1-07e, ADR 0013):** nonce por
  requisição + `'strict-dynamic'`, sem `'unsafe-inline'` em scripts; estilos seguem com `'unsafe-inline'` (risco aceito na ADR 0013).
- Ações do GitHub referenciadas por tag major; fixar por SHA (o repositório privado existe desde 28/11/2026; ainda pendente).

## Alternativas descartadas

NestJS (decorators, mais código e dependências para o mesmo resultado); Tailwind (mais uma camada de build
para 1 dev); Turborepo/Nx (sem etapa de build entre pacotes, `pnpm -r` basta); Prisma/Drizzle (migrações SQL
puras são necessárias para RLS/gatilhos/PostGIS e para testar em dois motores).
