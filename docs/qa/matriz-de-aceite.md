# Matriz de aceite — Fase 0

Legenda: ✅ **comprovado** (com evidência reproduzível) · 🟡 **parcial** (comprovado só em parte, ou só em PGlite /
dados sintéticos) · ⏳ **pendente** (depende de decisão, autorização ou ambiente do dono). Evidências em
[`f0-evidencias.md`](f0-evidencias.md). Data: 28/11/2026.

| ID | Aceite (PRD) | Evidência | Estado |
|---|---|---|---|
| **F0-01** | Build, lint, typecheck e testes executam automaticamente | `pnpm verify` roda os 8 passos (lint, formato, tipos, 234 testes, build, smoke do bundle, segredos, licenças) | ✅ **local** |
| | …automaticamente (CI) | `.github/workflows/ci.yml` (3 jobs) escrito; **repositório remoto ainda não existe, o CI nunca rodou** | 🟡 |
| | Secrets fora do Git | `scripts/check-secrets.mjs` (+7 testes; repositório inteiro limpo, `.env` bloqueado); `.env.example` só com nomes/placeholders | ✅ |
| **F0-02** | PostgreSQL/PostGIS, migrações, cidade e RBAC | 8 migrações (+ rollbacks), RLS em todas as tabelas, RBAC espelhado SQL↔TS | ✅ |
| | Seed de Teixeira de Freitas | IBGE 2931350, fuso `America/Bahia`, limite oficial (341 pontos, ≈1.172 km²), status `preparacao` | ✅ |
| | Segunda cidade fictícia de teste, nunca publicada | `9999996`/`teste`; CHECK `is_test ⇔ status ⇔ prefixo 99`; recusada em produção; guarda do banco impede publicar | ✅ |
| | Isolamento comprovado | 35 testes de isolamento + paridade SQL↔TS (2.016 decisões) + 4 mutações detectadas. Em PGlite **e em PostgreSQL 16.15 + PostGIS 3.5.7 reais na VPS (87/87, 28/11/2026)** | ✅ |
| **F0-03** | Busca, lista, mapa, perfil e painel com estados vazio/erro/carregamento | 5 telas × 4 estados implementados (dados fictícios rotulados), verificados no navegador integrado; WCAG por tokens + axe | ✅ implementado |
| | "…aprovados" | Aprovação visual e de fluxo do dono: **"Aprovar a Fase 0", 28/11/2026** | ✅ |
| **F0-04** | Fonte, versão, licença, campos publicáveis, limites e retenção registrados | `docs/licenses/fontes-de-dados.md`, `docs/privacy/*` | ✅ (com ⚖️ pendências jurídicas) |
| | Protótipo ETL | Pipeline em streaming, quarentena, proveniência, privacidade; 14 testes (acerto por registro 100% em 3.000 sintéticos; ~10,4 mil linhas/s) | ✅ |
| | **Amostra de 100 registros analisada** | Só **sintética** (20.000 registros, amostra de 100 estável). **Real**: exige autorização para baixar o CNPJ + parecer sobre licença CC BY-ND | 🟡 sintética · ⏳ real |
| **F0-05** | Deploy em staging | Stack, Dockerfiles e jobs de migração/seed/importação **executados na VPS como teste interno (sem domínio, TLS nem porta pública), 28/11/2026**. Staging PÚBLICO depende de domínio (decisão 7) | ✅ interno · ⏳ público |
| | Restauração testada | PGlite ✅ e **`pg_dump`→`pg_restore` reais na VPS: backup criptografado, 15 tabelas idênticas à origem e RLS preservada (28/11/2026)** | ✅ |
| | Limites de recursos definidos | Em repouso na VPS: db 35–66 MB, web 44 MB, api 30 MB (limites 512/384/256 MB; 0,75/0,5/0,5 CPU). Carga de busca em [`f1-evidencias.md`](f1-evidencias.md). **Medição de 24–72 h pendente** | 🟡 |
| | Monitoramento | `/healthz`, `/readyz` (papel seguro), sonda externa testada; alertas a plugar (Telegram) | 🟡 |
| **F0-06** | MapLibre funciona sem API paga obrigatória | `docs/poc/mapa-2d.md`; hosts contatados: só a própria origem | ✅ |
| | Cesium/God's Eye View avaliado em branch isolada | Branch `poc/f0-06-3d-cesium`; análise de licença do GEV (código não executado) | ✅ |
| | Cobertura e custos 3D documentados | `docs/poc/mapa-3d.md`; **cobertura Google 3D não verificada** (404 + exigiria chave cobrada) | 🟡 |

## Gate F0 (PRD)

| Item do gate | Estado |
|---|---|
| Arquitetura aprovada | ✅ **aprovada pelo dono em 28/11/2026** (ADRs 0001, 0002, 0006, 0008 aceitas; 0003 e 0004 decididas, opção A; 0005 e 0007 propostas) |
| Dados de amostra auditados | 🟡 sintéticos; **reais ⏳** |
| Fornecedor de mapas autorizado | ✅ opção A (PMTiles próprio), 28/11/2026; parecer jurídico da ODbL pendente |
| Ambientes e restauração funcionando | ✅ local · ✅ PostgreSQL real e VPS (interno) · 🟡 CI nunca rodou · ⏳ staging público |
| Sem importação em massa ou publicação antes de revisão de privacidade e licença | ✅ **cumprido**: nada foi baixado, importado ou publicado |
| Domínio, marca INPI e identidade antes de lançamento comercial | ⏳ pendência do dono |

**Conclusão:** a **implementação** da Fase 0 está completa e verificada localmente. O **gate** NÃO está fechado: restam
decisões e autorizações do dono (lista em `IMPLEMENTATION_PLAN.md` §11 e `STATUS.md`). A Fase 1 **não foi iniciada**.

> **Histórico (28/11/2026).** No mesmo dia o dono aprovou a F0 e liberou a Fase 1; as lacunas acima foram fechadas depois
> (CI verde desde 29/11, amostra real de 100 em 01/12, staging público desde 29/11). A matriz vigente é a da Fase 1,
> abaixo.

---

# Matriz de aceite — Fase 1 (1A guia · 1B Explorer 3D · 1C lançamento integrado), PRD v1.1

Data: 02/12/2026. Estado detalhado, evidências e a recomendação GO/NO-GO em
[`F1C_RELEASE_READINESS.md`](F1C_RELEASE_READINESS.md); por ticket em [`f1-evidencias.md`](f1-evidencias.md).

| Bloco | Aceite (PRD v1.1) | Estado |
|---|---|---|
| **1A** F1-01…F1-08 | Importação, busca (≥ 85% no top 5), mapa 2D, perfil, reivindicação, painel, SEO/PWA/analytics, onboarding | ✅ implementados e verificados no staging (busca 43/44 na lista de lançamento) · ⏳ teste manual WCAG e e-mail de suporte (dono) |
| 1A — gate técnico | E2E críticos, sem defeito crítico, mapa com alternativa, backup restaurável, medição ativa | ✅ (backup externo no R2 restaurado idêntico; monitor 72 h) |
| 1A — gate de qualidade | ≥ 500 publicados, 100 verificados com status distinto, 10 categorias × 10, amostra ≥ 90% | ❌ **0 aprovados** (lista de 500 pronta: 115 conferidos no CNES, selo "Conferido no CNES" implementado — esquema 0026, 10 categorias com ≥ 18, amostra das sugestões ≥ 97%); depende da revisão humana |
| **1B** F1B-01…F1B-10 | Explorer em `/explorar`, fork seletivo, cena, camadas, voo, cartão, 2D/3D e link, fallback, desempenho, camadas opcionais | ✅ · 🟡 F1B-09: 4G lento 10,8 s na 1ª visita (exceção a decidir) · ⏳ leitor de tela |
| 1B — gate | PoC aprovada, licença auditada, Playwright verde, fallback, sem camada vetada nem terceiros | ✅ (PoC aprovada em 30/11) · ⏳ exceção de desempenho |
| **1C** F1C-01…F1C-05 | Abertura com pedido expresso, Explorer no ar com rollback próprio, medição guia × 3D, comunicação (QR do Explorer), runbook + verificador | ✅ engenharia no staging · ⏳ abrir a cidade (dono) |
| 1C — gate | Gates 1A + 1B, backup restaurável, aprovação explícita do dono | ⏳ — **NO-GO para o público hoje; GO condicionado para produção + beta fechado** |
