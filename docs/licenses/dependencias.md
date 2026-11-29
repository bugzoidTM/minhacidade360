# Dependências e licenças

Política: `scripts/lib/licenses.mjs` (rodada por `pnpm audit:licenses` e no `pnpm verify`/CI). Permitidas em
produção: MIT, ISC, BSD-2/3, Apache-2.0, 0BSD, CC0, BlueOak, Python-2.0, Unlicense, CC-BY-4.0, MIT-0, Zlib.
Copyleft fraco (MPL, LGPL) só em **desenvolvimento**. Qualquer outra licença exige **exceção registrada** em
`docs/licenses/excecoes.json` (com motivo e escopo). Nenhum pacote executa script de instalação
(`pnpm.onlyBuiltDependencies: []`).

## Resultado em 28/11/2026

- **Produção:** 149 pacotes, 9 licenças — ✔ (2 exceções: fontes OFL).
- **Desenvolvimento:** 389 pacotes, 11 licenças — ✔.
- **Vulnerabilidades conhecidas** (`pnpm audit`, produção e desenvolvimento): **nenhuma**.

## Exceções e observações

| Pacote | Licença | Escopo | Motivo |
|---|---|---|---|
| `@electric-sql/pglite-postgis` | Apache-2.0 AND **GPL-2.0-or-later** | **dev** | Empacota o PostGIS (GPL) em WASM só para testes sem Docker; **não é distribuído** nem importado pelo código de produção (`apps/api/tsup.config.ts` o mantém externo). Produção usa a imagem oficial `postgis/postgis` |
| `@fontsource-variable/overpass`, `@fontsource/atkinson-hyperlegible` | OFL-1.1 | prod | Fontes: uso comercial e incorporação permitidos; proibido vender a fonte isolada; nome reservado. Hospedadas por nós (sem Google Fonts) |
| `axe-core`, `lightningcss` | MPL-2.0 | dev | Copyleft fraco só em desenvolvimento |
| `pmtiles` 4.5.0 (+ `fflate`, MIT), `@protomaps/basemaps` 5.7.2 | BSD-3-Clause | prod | Mapa-base com ruas (F1-03b): leitor do arquivo PMTiles e estilo do mapa. Ferramenta de recorte go-pmtiles 1.31.2 (BSD-3) roda só na VPS, fora do produto |
| `sharp` (libvips, LGPL-3.0) | — | **excluído** | Dependência opcional do Next; removida com `ignoredOptionalDependencies` (não usamos `next/image`) |

## Licenças das bibliotecas centrais (lidas em 28/11/2026)

MapLibre GL JS: BSD-3-Clause · CesiumJS (só no spike, via CDN): Apache-2.0 · Next/React/Fastify/Zod/pg/Vitest: MIT.

## Bases de dados e avisos de terceiros

Ver `fontes-de-dados.md`. Atribuições obrigatórias na interface: IBGE (limite municipal) e, se houver mapa-base
derivado do OSM, "© OpenStreetMap contributors" (ODbL). Registrar avisos das fontes nos termos de uso na F1.
