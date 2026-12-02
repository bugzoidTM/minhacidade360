# Backlog — MinhaCidade360

Prioridades do PRD §10: **P0** bloqueia lançamento · **P1** validação comercial · **P2** fase 3 · **P3** fase 4 e expansão.
Tamanho: S (≤ 1 dia) · M (2–4 dias) · L (≥ 1 semana), estimado para equipe enxuta com agentes (hipótese, sem compromisso).
Estado: ✅ feito · 🟡 parcial · ⏳ bloqueado por decisão/autorização · ⬜ não iniciado. Aceite = o do PRD (ver o requisito).

## Fase 0 — Fundação (aprovada pelo dono em 28/11/2026) · P0

| ID | Entrega | Estado | Evidência |
|---|---|---|---|
| F0-01a | Monorepo pnpm, TypeScript estrito, lint/formato/tipos/testes/build | ✅ | `pnpm verify` |
| F0-01b | CI (GitHub Actions: verify + banco real + restauração + audit) | ✅ verde desde 29/11/2026 (espelho `bugzoidTM/minhacidade360`, **público** — ver `STATUS.md`) | `.github/workflows/ci.yml` |
| F0-01c | Varredura de segredos e política de licenças | ✅ | `scripts/`, `tests/tooling` |
| F0-02a | Migrações 0001–0008, RLS, auditoria imutável, guardas | ✅ | `packages/db` |
| F0-02b | Seed Teixeira de Freitas (IBGE) + cidade fictícia de teste | ✅ | `packages/db/src/seed.ts` |
| F0-02c | RBAC TS↔SQL com paridade; isolamento por cidade/empresa | ✅ (PGlite) | 87 testes + 4 mutações |
| F0-02d | Suíte de banco contra PostgreSQL real | ✅ 87/87 na VPS (PG 16.15 + PostGIS 3.5.7) | `f0-evidencias.md` §7 |
| F0-03 | Identidade visual, design system, protótipo (5 telas × 4 estados) | ✅ **aprovado pelo dono (28/11/2026)** | `packages/ui`, `apps/web` |
| F0-04a | Inventário de fontes/termos/retenção | ✅ | `docs/licenses`, `docs/privacy` |
| F0-04b | Protótipo ETL (streaming, quarentena, proveniência, privacidade) | ✅ | `packages/etl` |
| F0-04c | Amostra **real** de 100 registros | ✅ 01/12/2026 sobre a lista de lançamento (carga do CNPJ autorizada em 29/11) | `docs/qa/etapa2-enriquecimento.md` §5 |
| F0-05a | Compose local, stack de staging, Dockerfiles, sonda, runbooks | ✅ executados na VPS | `infra/` |
| F0-05b | Deploy em staging + medição de recursos | ✅ staging público desde 29/11/2026; monitor de 72 h até 04/12 (parcial em `docs/qa/F1C_RELEASE_READINESS.md` §6) | `docs/runbooks/staging-deploy.md` |
| F0-05c | Backup criptografado + teste de restauração | ✅ PGlite e PG real (15 tabelas idênticas, RLS preservada) | `infra/backup`, `backup-restore.test.ts` |
| F0-06a | PoC mapa 2D (MapLibre, sem terceiros) | ✅ | `docs/poc/mapa-2d.md` |
| F0-06b | Spike 3D em branch isolada + análise do God's Eye View | ✅ | `poc/f0-06-3d-cesium`, `docs/poc/mapa-3d.md` |

## Fase 1 — Guia piloto (EM ANDAMENTO desde 28/11/2026; estado por ticket em `docs/qa/f1-evidencias.md`) · P0

| ID | Ticket | Dep. | Tam. | Sprint PRD | Aceite resumido |
|---|---|---|---|---|---|
| F1-01a | Persistência **idempotente** dos candidatos (upsert por CNPJ via `mc_worker`, `source_records`, `field_provenance`, tabela de quarentena) | F0-02, F0-04b | M | 2 | Reexecução não duplica; problemas em quarentena |
| F1-01b | Job/CLI de importação por cidade e categoria (lote, relatório, retomada) | F1-01a | M | 2 | Job idempotente; fora do pico; limites de recurso |
| F1-01c | Carga real autorizada + amostra de 100 auditada (≥ 90%) | decisões 3 e 2 | S | 2 | Gate de qualidade F1 |
| F1-02a | Busca: `pg_trgm` + `unaccent` + full-text pt-BR, endpoint `GET /v1/cities/{id}/businesses` (cursor, filtros) | F1-01a | M | 3 | p95 ≤ 700 ms com 10 mil perfis a 20 RPS |
| F1-02b | Conjunto de 50 consultas locais (≥ 85% relevante no top 5), sinônimos de categoria | F1-02a | S | 3 | Meta do PRD |
| F1-03a | Mapa com dados reais: filtro por *viewport* (`bbox`), pins agrupados, precisão (`canShowPin`) | F1-02a | M | 3 | Empresa sem localização precisa segue na lista |
| F1-03b | Mapa-base (PMTiles próprio) conforme ADR 0003 | decisão 4 | M | 2–3 | Sem API paga obrigatória; atribuição ODbL |
| F1-04a | Perfil público: endpoint com **filtragem de campos** + origem/atualização visíveis | F1-02a | M | 3 | Contato só se autorizado; mapa indisponível não impede uso |
| F1-04b | Página SSR do perfil; dados estruturados `LocalBusiness` **só factuais** (nunca estrelas) | F1-04a | M | 3 | Sem "aberto agora" sem horário confirmado |
| F1-05a | Autenticação + MFA admin (ADR 0004) | decisão 5 | L | 1–4 | Sessão segura, limite de tentativas |
| F1-05b | Cadastro e **reivindicação** (prova de vínculo, evidências privadas, decisão da moderação) | F1-05a | L | 4 | Ninguém assume perfil por conhecer o CNPJ |
| F1-06a | Painel admin: fila de revisão, duplicidades, denúncias | F1-05a | L | 4 | Despublicação imediata |
| F1-06b | Edição auditável + correções/denúncias públicas com antiabuso | F1-06a | M | 4 | Trilha em `audit_logs` |
| F1-06c | Fila de revisão de candidatos, duplicidades com pontuação (nunca mescla) + 301, nome/endereço/categoria/pin pela moderação (ADR 0012) | F1-06b | L | 4 | Nada importado vai ao ar sem pessoa; supressão impede a volta |
| F1-06d | Publicar os aprovados na abertura da cidade (ação do administrador, com relatório) | F1-06c, decisão do dono | S | 5 | Só com pedido expresso de abrir a cidade |
| F1-06e | Empresa falida/em liquidação fora do guia (importador, guarda do banco, saneamento) e retirada pelo importador do que fechou (ADR 0014, migração 0020) | F1-06c, decisão do dono | S | 5 | Arquiva só o que ninguém tocou; nunca publica |
| F1-07a | SEO: sitemap só de publicáveis, canonical, SSR, robots por cidade | F1-04b | M | 3 | Páginas fracas fora do índice |
| F1-07b | PWA instalável (cache de interface, nunca de preço/estoque) | F1-04b | S | 5 | — |
| F1-07c | Analytics sem PII (métrica norte, eventos deduplicados) | F1-04b | M | 4 | Dados mínimos |
| F1-07d | Auditoria WCAG 2.2 AA manual (leitor de tela, teclado, zoom) | F1-04b | M | 5 | Meta do PRD |
| F1-07e | CSP com *nonce* (remover `unsafe-inline`) | F1-04b | M | 5 | Pendência ADR 0001 |
| F1-08 | Landing para anunciantes, tutorial, QR/link, suporte; **perfil gratuito sem pagamento** | F1-05b | M | 5 | Piloto só após aprovação NUTEF |
| F1-08a | "Cadastrar minha empresa": inclusão pelo próprio dono (MEI só assim), decidida como posse; candidato importado vira reivindicação (migração 0022) | F1-05b, decisão do dono | M | 5 | Nada vai ao ar sem a moderação |
| F1-08b | Página Para empresas (tutorial, perguntas, suporte), link e QR code do perfil, QR no 2º fator | F1-08a | S | 5 | Perfil gratuito sem pagamento |
| F1-T1 | OpenAPI dos endpoints públicos e privados | F1-02a | S | 3 | Contratos formalizados |
| F1-T2 | E2E críticos (busca→perfil, reivindicação, moderação) | F1-05b | M | 5 | Gate técnico F1 |
| F1-T3 | CI real: repositório remoto, ações fixadas por SHA | decisão 7 | S | 1 | CI verde |
| F1-T4 | Staging medido + restauração em PG real + backup externo | decisões 6, 8 | M | 2 | RPO 24 h / RTO 4 h |
| F1-T5 | Termos de uso, política de privacidade, canal de direitos, DPO | jurídico | M | 4 | LGPD |

## Fase 1B — MinhaCidade360 Explorer (PRD v1.1 / ADR 0016, aprovados pelo dono em 30/11/2026; prova de conceito no master, fora da VPS) · P0

| ID | Entrega | Situação |
|---|---|---|
| F1B-01 | `apps/explorer` (Vue + Vite + CesiumJS), estático em `/explorar`, sob demanda | ✅ PoC (build, preview com a CSP de produção; serviço na VPS só na 1C) |
| F1B-02 | Fork seletivo do God's Eye View (42 arquivos, manifesto SHA-256, vetos, teste) | ✅ PoC |
| F1B-03 | Cena da cidade: limite IBGE, recorte próprio em vetores, globo sem terceiros | ✅ PoC |
| F1B-04 | Empresas por categoria pela API pública; "DADO DE TESTE" | ✅ PoC (cidade fictícia `explorer-demo` na API local) |
| F1B-05 | Voo até a empresa e tour (diretor do GEV); movimento reduzido | ✅ PoC |
| F1B-06 | Cartão + integração com o guia (ida e volta; `MC_EXPLORER_CIDADES`) | ✅ PoC |
| F1B-07 | 2D/3D e link compacto (`wire.js`), restaura câmera/camadas/empresa | ✅ PoC |
| F1B-08 | Modo leve sem Cesium; aviso de lentidão; teclado; axe sem violações | ✅ PoC (roteiro manual com leitor de tela pendente) |
| F1B-09 | Desempenho medido e otimizado (worker com malhas prontas, carga progressiva, cache seguro, gzip) | ✅ desktop 1,1 s; celular 4G típico 3,5 s; ⚠️ celular 4G lento 10,8 s só na 1ª visita (1,1 s depois) — orçamento a confirmar pelo dono |
| F1B-10 | Meteorologia, Street Level, voz: avaliados, não ativados | ✅ inventário (`docs/poc/explorer-gev-levantamento.md`) |

## Fase 1C — Lançamento integrado (missão de lançamento do dono, 01/12/2026) · P0

| Etapa | Entrega | Situação |
|---|---|---|
| 1 | Estabilização, Explorer otimizado para celular, `/explorar` no staging com rollback próprio | ✅ (staging `mc360x`, verificador 65/65) |
| 2 | Enriquecimento dos 1.542 candidatos de Teixeira de Freitas como SUGESTÃO (ADR 0017, esquema 0023/0024): acentos, atendimento ao público, categoria pelo nome, sinais, geocodificação offline pelo recorte do OSM com confiança e raio, CNES como fonte oficial, nota de prioridade, lista curta de 500 em 10 categorias, fila "Por prioridade", painel de sugestões e mapa para marcar o pin, termos de atividade na busca | ✅ no staging (nada publicado) — evidências em `docs/qa/etapa2-enriquecimento.md`; ⏳ revisão humana dos 500 (moderação) |
| 3 | Backup externo (dono escolhe), restauração, monitoramento 72 h, auditoria de segurança, fechar cidade incl. Explorer, celular real e leitor de tela, termos/privacidade/suporte, pendências jurídicas | ✅ engenharia (`docs/qa/etapa3-seguranca-e-operacao.md`): fechar/despublicar no Explorer, 3 correções de segurança, restauração 0024, rascunhos jurídicos; backup externo ✅ no R2 grátis (01/12; 1º envio automático 02/12 04:15); ⏳ dono: aprovar rascunhos, celular real/leitor de tela; resumo final do monitoramento em 04/12 |
| 4 | Explorer na home/mapa/perfis, compartilhar por empresa, QR, métricas do Explorer (F1C-03), "Para empresas", onboarding beta | ✅ no staging (02/12, esquema 0025, `f27`/`f18`/`x5`): métricas aberto/camada/voo/perfil e comparativo guia × Explorer na aba Números; "Ver a cidade em 3D" na página da cidade; link + QR do Explorer no painel do dono e na aba Divulgar; "Compartilhar esta empresa" no cartão; aprovação com sugestões; lista com 115 verificados; troca de imagem sem queda; roteiro do beta (`docs/runbooks/beta-e-lancamento.md`) |
| 5 | `docs/qa/F1C_RELEASE_READINESS.md` com recomendação GO/NO-GO | ✅ 02/12/2026: **NO-GO para o lançamento público hoje; GO condicionado para promoção a produção + beta fechado** (decisões do dono no §13 do relatório) |

## Fases seguintes (resumo; detalhar só ao chegar ao gate anterior)

| Fase | Pri. | Conteúdo (IDs do PRD) |
|---|---|---|
| F2 Monetização | P1 | F2-01 planos/entitlements · F2-02 Pix/gateway (ADR 0007) · F2-03 painel/minissite · F2-04 estatísticas · F2-05 destaques identificados · F2-06 onboarding |
| F3 Demanda | P2 | F3-01…08 catálogo, OCR, comparação, lista de compras, orçamentos, IA fundamentada, WhatsApp admin |
| F4 Imersão | P3 | F4-01 3D fotorrealista pago (só com orçamento) · F4-02 camadas da F1B-10 · F4-03…06 cupons/QR, fidelidade, clube (PRD v1.1; na v1.0: 3D opcional, ADR 0005) |
| F5 Região | P3 | F5-01…05 cidade por configuração; 2ª cidade (Itamaraju ou Prado) |
| F6 Nacional/White Label | P3 | F6-01…05 |
| F7 Ecossistema | — | PRD complementar por módulo |

Não antecipar: marketplace, aplicativos nativos (PRD).
