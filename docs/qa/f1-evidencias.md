# Evidências da Fase 1 (28/11/2026) — o que foi feito, medido e o que NÃO foi

Ambiente de medição: **VPS Nutef** (PostgreSQL 16.15 + PostGIS 3.5.7 em contêiner, Docker Swarm), papel de runtime
real (`mc_app` anônimo), dados **100% sintéticos**. Detalhe da infra e do que foi verificado lá: `f0-evidencias.md` §7.

## 1. Escopo entregue × pendente

| Ticket | Estado | Evidência |
|---|---|---|
| F1-01a Persistência idempotente do ETL (`mc_worker`, quarentena, proveniência) | ✅ | `packages/etl/test/persist.test.ts` (8 testes); na VPS: 12.445 empresas na 1ª carga, **0 novas/0 alteradas/12.445 inalteradas** na 2ª |
| F1-01b Importador por cidade (CLI no bundle da API, retomável, sem pico) | ✅ | `etl.js importar`; carga **real** do CNPJ recusada sem autorização; sintético recusado em produção (smoke) |
| F1-01c Carga real autorizada + amostra de 100 auditada | ⏳ | exige parecer jurídico (CC BY-ND) + autorização do dono |
| F1-02a Busca (trigramas + unaccent), `GET /v1/cities/{id}/businesses` com cursor e filtros | ✅ | `apps/api/test/directory.test.ts` (20 testes) |
| F1-02b 50 consultas locais ≥ 85% | 🟡 **mecanismo ✅, dados reais ⏳** | 50/50 com resultado relevante no top 5, **mas em dados sintéticos** (os nomes sintéticos já contêm o termo): vale como teste de regressão, **não** como prova de relevância real |
| F1-03a Mapa com dados reais: pins por *viewport*, filtros, precisão | 🟡 **API ✅, tela ⏳** | `GET .../map/pins?bbox=` (só endereço público e precisão exata/aproximada); **falta a tela do mapa consumindo a API** |
| F1-03b Mapa-base PMTiles próprio (ADR 0003, opção A) | ⏳ | decidido; falta gerar o extrato e hospedar; depende do parecer da ODbL |
| F1-04a Perfil público com filtragem de campos e origem/atualização | ✅ | contrato Zod; testes de privacidade (contato/endereço privados, CNPJ nunca) |
| F1-04b Página SSR do perfil + dados estruturados **só factuais** | ✅ | `apps/web/test/seo.test.ts`; verificador na VPS (`infra/monitoring/verifica-publico.mjs`) |
| F1-05a Autenticação + MFA (ADR 0004, opção A) | ⏳ **não iniciada** | decidida; implementação é a próxima etapa |
| F1-05b Cadastro e reivindicação | ⏳ | depende de F1-05a |
| F1-06a/b Painel administrativo, correções e denúncias | ⏳ | depende de F1-05a |
| F1-07a SEO: sitemap só de publicáveis, canonical, robots por ambiente | ✅ | API do sitemap + `sitemap.ts`/`robots.ts`; trava dupla de indexação (build + execução) |
| F1-07b PWA / F1-07c Analytics / F1-07d WCAG manual / F1-07e CSP com nonce | ⏳ | não iniciados |
| F1-08 Landing para anunciantes / onboarding | ⏳ | depende de F1-05b |
| F1-T1 OpenAPI | ⏳ | contratos Zod prontos; geração do OpenAPI não feita |
| F1-T2 E2E críticos | 🟡 | verificador público (web+API) na VPS; E2E de reivindicação/moderação depende de F1-05/06 |

**A Fase 1 NÃO está concluída.** Está pronta a trilha *dados → busca → perfil → SEO* (somente leitura pública); falta
a trilha *identidade → reivindicação → moderação* e o front do mapa.

## 2. Medição de busca (PRD: p95 ≤ 700 ms com 10 mil perfis a 20 req/s)

12.000 perfis publicados numa cidade fictícia, 11 tipos de negócio, 6 bairros, ~60% com pin. Mix: 70% busca por texto
(as 50 consultas), 10% filtro por categoria, 10% pins do mapa, 10% perfil. Servidor da API e gerador de carga no
mesmo contêiner (1,5 CPU); banco em contêiner próprio.

| Cenário | p50 | p95 | p99 | Erros |
|---|---|---|---|---|
| 10 req/s × 20 s, banco 0,75 CPU | 61 ms | **105 ms** | 125 ms | 0 |
| **20 req/s × 30 s, banco 1,5 CPU** | 43 ms | **61 ms** | 75 ms | 0 |
| 20 req/s × 30 s, banco 0,75 CPU | 6,9 s | 12,3 s | 12,8 s | 0 (**saturado**: capacidade ≈ 15 req/s) |

**Decisão:** limite do banco no stack = 1,5 CPU / 768 MB (é teto, não consumo: em repouso o banco usa ~0% de CPU).
Relevância: 50/50 consultas com resultado relevante no top 5 (precisão no top 5 = 100%) **em dados sintéticos**.

### Como chegamos aqui (e por que a medição no papel real era indispensável)

| Versão da consulta (12 mil perfis, como `mc_app`) | Tempo por busca |
|---|---|
| Pontuação linha a linha, lendo as tabelas com RLS | ~1.000 ms; até 53 s sob 20 req/s |
| + candidatos por índice de trigramas + coluna `name_fold` guardada | (como superusuário) ~17 ms — **mas o RLS impedia o índice** |
| + views públicas (ADR 0009) | 80–200 ms; um `nested loop` de 7,6 milhões de comparações (“padaria centro”: 930 ms) |
| + junção única por *hash* dos acertos | 170 ms; `cat_hit` reavaliado por empresa (110 ms) |
| + `cat_hit AS MATERIALIZED` | **44–71 ms** |

## 3. O que NÃO foi verificado

- **Relevância com dados reais** (nomes e categorias de Teixeira de Freitas): depende da carga real autorizada.
- **LCP/INP/CLS, tempo de página em celular fraco**: só medida a latência de servidor (web SSR ≈ 20–100 ms na rede interna).
- **Acessibilidade das páginas novas** (leitor de tela, teclado, zoom 200%): só automação; auditoria manual (F1-07d) não feita.
- **Autenticação, reivindicação, moderação, denúncia, PWA, analytics**: não implementados (ver §1). Os botões
  "Sugerir correção", "Denunciar" e "Sou o dono" **não existem** nas páginas reais até haver funcionalidade por trás.
- **Medição de 24–72 h** de recursos no stack e **CI no GitHub** (sem repositório remoto).
