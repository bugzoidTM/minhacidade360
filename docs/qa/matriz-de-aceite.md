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
| | Isolamento comprovado | 35 testes de isolamento + paridade SQL↔TS (2.016 decisões) + 4 mutações detectadas. **Em PGlite**; contra PostgreSQL real só no CI (não executado) | ✅ PGlite · ⏳ PG real |
| **F0-03** | Busca, lista, mapa, perfil e painel com estados vazio/erro/carregamento | 5 telas × 4 estados implementados (dados fictícios rotulados), verificados no navegador integrado; WCAG por tokens + axe | ✅ implementado |
| | "…aprovados" | Aprovação visual e de fluxo **do dono** | ⏳ |
| **F0-04** | Fonte, versão, licença, campos publicáveis, limites e retenção registrados | `docs/licenses/fontes-de-dados.md`, `docs/privacy/*` | ✅ (com ⚖️ pendências jurídicas) |
| | Protótipo ETL | Pipeline em streaming, quarentena, proveniência, privacidade; 14 testes (acerto por registro 100% em 3.000 sintéticos; ~10,4 mil linhas/s) | ✅ |
| | **Amostra de 100 registros analisada** | Só **sintética** (20.000 registros, amostra de 100 estável). **Real**: exige autorização para baixar o CNPJ + parecer sobre licença CC BY-ND | 🟡 sintética · ⏳ real |
| **F0-05** | Deploy em staging | Stack, Dockerfiles, runbook prontos; **nada implantado** (autorização do dono) | ⏳ |
| | Restauração testada | PGlite: cópia física restaurada, todas as tabelas idênticas ✅; `pg_dump`→`pg_restore` real: script + job de CI, **não executados** | 🟡 |
| | Limites de recursos definidos | Valores **iniciais** na stack (db 0,75 CPU/512 MB; api 0,5/256 MB; web 0,5/384 MB); **medição real exige staging** | 🟡 |
| | Monitoramento | `/healthz`, `/readyz` (papel seguro), sonda externa testada; alertas a plugar (Telegram) | 🟡 |
| **F0-06** | MapLibre funciona sem API paga obrigatória | `docs/poc/mapa-2d.md`; hosts contatados: só a própria origem | ✅ |
| | Cesium/God's Eye View avaliado em branch isolada | Branch `poc/f0-06-3d-cesium`; análise de licença do GEV (código não executado) | ✅ |
| | Cobertura e custos 3D documentados | `docs/poc/mapa-3d.md`; **cobertura Google 3D não verificada** (404 + exigiria chave cobrada) | 🟡 |

## Gate F0 (PRD)

| Item do gate | Estado |
|---|---|
| Arquitetura aprovada | ⏳ **aguarda o dono** (ADRs 0001, 0002, 0006, 0008 aceitas; 0003, 0004, 0005, 0007 **propostas**) |
| Dados de amostra auditados | 🟡 sintéticos; **reais ⏳** |
| Fornecedor de mapas autorizado | ⏳ ADR 0003 |
| Ambientes e restauração funcionando | 🟡 local ✅; staging/CI/PG real ⏳ |
| Sem importação em massa ou publicação antes de revisão de privacidade e licença | ✅ **cumprido**: nada foi baixado, importado ou publicado |
| Domínio, marca INPI e identidade antes de lançamento comercial | ⏳ pendência do dono |

**Conclusão:** a **implementação** da Fase 0 está completa e verificada localmente. O **gate** NÃO está fechado: restam
decisões e autorizações do dono (lista em `IMPLEMENTATION_PLAN.md` §11 e `STATUS.md`). A Fase 1 **não foi iniciada**.
