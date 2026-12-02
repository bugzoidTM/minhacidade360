# STATUS — MinhaCidade360

**Atualizado:** 02/12/2026 · **Produção (desde 02/12/2026, 12:05):** https://minhacidade360.nutef.com (`MC_ENV=production`, `noindex`, cadastro fechado, **nenhuma cidade aberta** — Teixeira de Freitas em preparação, cidade sintética fora do ar) · **Branch:** `claude/minhacidade360-explorer` (mesclada no master pelo `merge-master.mjs`) · **Repositório:** [bugzoidTM/minhacidade360](https://github.com/bugzoidTM/minhacidade360) — espelho de `05-projetos/minhacidade360`, **PÚBLICO** (pedido privado em 28/11; nasceu público em 29/11 — decisão do dono no relatório F1C §13) · **Spike 3D:** `poc/f0-06-3d-cesium` (não mesclar)

> **Prontidão para o lançamento:** [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md) — **NO-GO para o
> público hoje; GO condicionado para promover a produção e abrir um beta fechado**, com a lista única de decisões do dono.

## Onde estamos

| Fase | Estado |
|---|---|
| **Fase 0 — Fundação** | ✅ **Aprovada pelo dono em 28/11/2026.** Lacunas "PostgreSQL real / Docker / Swarm" fechadas num **teste interno na VPS** (ver abaixo) |
| **Fase 1A — Guia piloto** (PRD v1.1) | 🟡 **Em andamento.** Prontas: **leitura pública** (importação idempotente → busca → perfil → SEO), **autenticação**, **reivindicação de perfil** (pedido → prova cifrada → decisão da moderação) as telas de entrar, cadastrar, 2º fator, conta, "Sou o dono", meus pedidos e fila da moderação , desde a **F1-06**, **edição auditável do perfil pelo dono, correções sugeridas, denúncias, despublicação imediata e o painel da moderação** e, desde a **F1-06c**, **fila de revisão de candidatos (nada importado vai ao ar sem pessoa), duplicidades com pontuação e redirecionamento, e nome/categoria/endereço/pin pela moderação**. , desde a **F1-03a**, o **mapa público da cidade** (pins da área visível + lista acessível, sem serviço de terceiros) , desde a **F1-07e**, **CSP com nonce por requisição** (scripts sem `'unsafe-inline'`), desde a **F1-06d**, a **abertura da cidade pelo administrador** (prévia, publica os aprovados, relatório e "tirar a cidade do ar") e, desde a **F1-03b**, o **mapa com ruas** (recorte próprio do OpenStreetMap, servido pelo nosso domínio) e, desde a **F1-06e**, **empresa falida ou em liquidação fora do guia** (importador, guarda do banco e saneamento) com **retirada pelo importador** do candidato que fechou; os **testes E2E** dos fluxos críticos no navegador (F1-T2); e, desde a **F1-07b/c**, o site **instalável no celular** (PWA, sem guardar dado de empresa) e as **métricas de uso sem dado pessoal** (aba "Números" da moderação, métrica norte = contato iniciado); e, desde a **F1-08**, o **onboarding de empresas**: "Cadastrar minha empresa" (o caminho do MEI, só pelo próprio dono), página **Para empresas** com tutorial e perguntas, link e **QR code** do perfil. **Acessibilidade WCAG 2.2 AA:** parte automatizada pronta (axe em todas as telas, teclado, reflow, contraste — F1-07d); falta o roteiro manual com leitor de tela (dono). Desde a **F1-T1**, o **OpenAPI 3.1** de todas as rotas (`docs/api/openapi.json`), gerado dos esquemas que a API usa e cobrado por teste. **Engenharia da Fase 1 concluída**; o que falta é do dono |
| **Fase 1B — Explorer 3D** | 🟡 **Aprovada pelo dono (30/11/2026) e NO STAGING desde 01/12/2026** em `/explorar` (stack separado `mc360x`, rollback independente; só a cidade sintética, com selo de teste). PRD v1.1 (Fases 1A/1B/1C); ADR 0016 (fork seletivo do God's Eye View). Otimizado para celular (worker com malhas prontas, carga progressiva, cache seguro, gzip): 4G típico 3,5 s; 4G lento 10,8 s na 1ª visita e 1,1 s nas seguintes. Evidências: `docs/qa/explorer/README.md`; operação: `docs/runbooks/explorer.md` |
| **Fase 1C — Lançamento integrado** (missão do dono, 01/12/2026) | 🟡 **Etapa 1 ✅** (estabilização, Explorer no staging). **Etapa 2 ✅ no staging, nada publicado** (ADR 0017, esquema 0023/0024): os 1.542 candidatos reais ganharam SUGESTÕES — acentos, atendimento ao público, categoria pelo nome, sinais, local aproximado pelo recorte próprio do OSM (1.530) e pelo CNES (119 verificados), nota de prioridade e **lista curta de 500 em 10 categorias**; fila "Por prioridade", painel de sugestões e **mapa para marcar o pin**; termos de atividade na busca (50 consultas: acerto no top 5 de 36 → 43 de 44). Evidências: [`docs/qa/etapa2-enriquecimento.md`](docs/qa/etapa2-enriquecimento.md). **Etapa 3 ✅ na engenharia** (01/12): fechar cidade e despublicar provados também no Explorer (E2E), auditoria de segurança com 3 correções (API só confia na rede do stack e perdeu o roteador próprio — `/api/v1` pelo site —, HSTS, `Permissions-Policy`), restauração do backup com o esquema 0024 (32 tabelas idênticas), monitoramento parcial (100% disponível), rascunhos de termos, privacidade e suporte e as pendências jurídicas numa lista só ([`docs/qa/etapa3-seguranca-e-operacao.md`](docs/qa/etapa3-seguranca-e-operacao.md)); dependem do dono: backup externo, aprovação dos rascunhos, celular real/leitor de tela. **Etapa 4 ✅ no staging (02/12, esquema 0025/0026, `f28`/`f19`/`x5`):** métricas do Explorer e comparativo guia × 3D na aba Números; home com as cidades abertas e "Ver em 3D"; "Ver a cidade em 3D" na página da cidade; link + QR do Explorer no painel do dono e na aba Divulgar; "Compartilhar esta empresa" no cartão do Explorer; **aprovação com sugestões** (auditoria por campo, nada publicado sozinho); **selo "Conferido no CNES"** no perfil aprovado (status distinto do gate 1A); lista de lançamento com **115 conferidos no CNES**; ponto aproximado nunca como exato; troca de imagem sem queda (0 falhas em 227 sondas); roteiro de beta, promoção a produção e abrir/fechar cidade (`docs/runbooks/beta-e-lancamento.md`). **Etapa 5 ✅:** relatório de prontidão |
| Fases 2–7 | Não iniciadas (só depois do gate 1C e com aprovação expressa) |

Verificação local (02/12/2026): `pnpm verify` ✔ — **789 testes** + **62 E2E no navegador** (computador e celular, sob a CSP de produção, com a varredura de acessibilidade), build, smoke do bundle, segredos, licenças. Na VPS (staging público, `mc360-api:f28` / `mc360-web:f19` / `mc360_tiles` / `mc360x_explorer` (`mc360-explorer:x5`), esquema **0026**, troca sem queda com `start-first`): verificador público com `EXPECT_ENV=staging` (inclui o Explorer, a home e 5 checagens pela borda); monitoramento de 72 h rodando (01/12 09:27 → 04/12; parcial de 26 h: cidade 100%, API 99,7%, Explorer 100%); backup local cifrado diário (04:15) com cópia no R2 e limpeza/retenção (04:30). **CI no GitHub verde** desde 29/11/2026.
Estado por ticket, medições e lacunas: [`docs/qa/f1-evidencias.md`](docs/qa/f1-evidencias.md) · F0: [`docs/qa/f0-evidencias.md`](docs/qa/f0-evidencias.md) (§7 = VPS).

## O que roda na VPS agora (staging público desde 29/11/2026)

Stack `mc360` (PostgreSQL 16/PostGIS dedicado, API, web e `tiles` do mapa-base) publicada em **https://minhacidade360.nutef.com**
(Cloudflare: CNAME sem proxy; TLS Let's Encrypt pelo Traefik; `noindex`; faixa "ambiente de teste, dados fictícios"; protótipo desligado). Consome ~150 MB de RAM em repouso. Contém **dados sintéticos** (cidade fictícia pública
`cidade-sintetica`, para provar as páginas). **Teixeira de Freitas continua em "preparação" e devolve 404 ao visitante.**
Remover: `docker stack rm mc360` (o volume `mc360_db` permanece; apagá-lo é decisão separada). Procedimento: `docs/runbooks/staging-deploy.md`.
**Explorer 3D** (desde 01/12/2026): stack separado `mc360x` (nginx estático em `/explorar`, limite 32 MB), link no guia
só para `cidade-sintetica` (`MC_EXPLORER_CIDADES`); voltar versão `docker service rollback mc360x_explorer`, tirar do
ar `docker stack rm mc360x` — o guia não é afetado. Procedimento: `docs/runbooks/explorer.md`.

## Decisões do dono (28/11/2026)

| Decisão | Resultado |
|---|---|
| Arquitetura e protótipo da F0 | ✅ **Aprovada** → F1 liberada |
| Mapa-base (ADR 0003) | ✅ **A — PMTiles próprio** (parecer jurídico da ODbL ainda pendente) |
| Autenticação (ADR 0004) | ✅ **A — biblioteca dentro da API sobre o nosso Postgres** — **implementada** (F1-05a) |
| Teste na VPS | ✅ **Autorizado como teste interno** (28/11) e, em 29/11, **staging público** em `minhacidade360.nutef.com` |
| ODbL do mapa-base (29/11) | ✅ **A — leitura técnica aceita** sem parecer formal: recorte do OSM sem alteração, separado das empresas, atribuição e recorte para baixar — **implementado (F1-03b)** |
| Abertura da cidade (29/11) | ✅ **a — ação única do administrador** que publica os aprovados com relatório — **implementada (F1-06d)**; abrir continua exigindo pedido expresso |
| Dados do CNPJ (29/11) | ✅ **Usar, com atribuição à Receita Federal**; **MEI só vai ao ar quando o próprio dono pedir** (a importação nunca o torna candidato) — regra implementada; **1.545 candidatos reais de Teixeira de Freitas** (edição 2026-11) gravados para a moderação — **nada público** |
| Nome e domínio (29/11) | ✅ **MinhaCidade360**, no domínio da Nutef (`minhacidade360.nutef.com`) |
| Orçamento (29/11) | ✅ **R$ 0**: e-mail pelo servidor próprio da Nutef; backup externo só em camada gratuita |
| E-mail do sistema (29/11) | ✅ **Ligar agora** — **implementado (migração 0019)**: confirmar e-mail, "esqueci a senha" e aviso das decisões, remetente `nao-responda@nutef.com` |
| Falida / em liquidação (29/11) | ✅ **"não faz sentido colocar no site"** — **implementado (F1-06e, migração 0020)**: não vira candidato, os já gravados foram arquivados (3 em Teixeira de Freitas) e o banco recusa aprovar ou publicar esse nome |
| Retenção e moderação (29/11) | ✅ **12 meses** após a decisão (expurgo diário às 04:30, migração 0018) · **quem modera é o dono**, por enquanto |

## Pendências do dono

> **Lista única vigente: [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md) §13.** A tabela abaixo é o
> histórico até a Etapa 3.

| # | Pedido | Recomendação da engenharia |
|---|---|---|
| 1 | ✅ **Backup externo LIGADO (01/12/2026)** no Cloudflare R2 grátis: cópia cifrada no bucket `mc360-backup`, restaurada a partir do R2 idêntica à origem; envio diário às 04:15. ~~**Backup externo — R2 grátis escolhido (01/12/2026).** Falta você: ativar o R2 (pede meio de pagamento mesmo sem cobrança), criar o bucket `mc360-backup` (classe Standard) e um token só dele, e rodar na VPS `sh /root/minhacidade360/infra/backup/configurar-r2.sh`; guardar a chave de criptografia no gerenciador de senhas~~ | Feito; a chave de criptografia precisa ficar FORA de qualquer pasta do Git (de preferência no gerenciador de senhas) |
| 2 | **Abrir Teixeira de Freitas ao público** | Só depois de revisar os candidatos do recorte real (a fila da moderação é sua) |
| 3 | **Marca no INPI** (o nome está decidido) | Consultar antes de investir em identidade visual |
| 4 | **O stack continua ligado na VPS?** | Manter durante a F1 (~150 MB de RAM) |
| 5 | **E-mail de suporte** para empresas (F1-08): qual endereço aparece em `/para-empresas`? | Uma caixa nova no servidor de e-mail da Nutef (R$ 0, com cópia ao seu Yahoo, como as outras), por exemplo `contato@nutef.com` ou `minhacidade360@nutef.com`; liga com `MC_SUPPORT_EMAIL` |
| 6 | **Abrir o cadastro de contas** quando começar a divulgar para as empresas | Hoje fechado no staging (`MC_REGISTRATION_OPEN=false`): sem conta, ninguém cadastra empresa. Abrir só junto com a divulgação |
| 8 | **Etapa 2 (01/12):** revisar a lista curta de 500 na fila "Por prioridade" (conferir e marcar o pin no mapa); autorizar ou não a coleta de mais fontes oficiais gratuitas (ANVISA para farmácias, CADASTUR para hospedagem); se quiser mais lojas de material de construção na lista, subir o peso da categoria | A revisão é o que transforma sugestão em cadastro; o pin automático erra ~300 m na mediana (medido contra o CNES) |
| 7 | **Explorer 3D:** ADR 0016 e PRD v1.1 ✅ aprovados (30/11). **Abertos:** orçamento de desempenho no celular (F1B-09) e titularidade do God's Eye View antes do uso comercial | Otimizar o celular antes da 1C (cache do Explorer no aparelho, mapa-base pré-montado); medir de novo e decidir o orçamento com os números |

## Próximos passos (em ordem de dependência)

1. **Dono:** ~~promover a produção~~ (feito em 02/12) e revisar/aprovar ≥ 100 perfis da lista de lançamento, começando pelos 115 conferidos no CNES (Moderação → Candidatos → "Por prioridade" → "Aprovar…" com as sugestões).
2. Engenharia, logo depois das aprovações: refazer a amostra de 100 e as 50 consultas sobre os **aprovados** (`infra/qa/amostra-auditoria.mjs … aprovados.txt`, `busca-consumidor.mjs`).
3. **Dono:** rascunhos jurídicos, e-mail de suporte, teste manual de acessibilidade (`docs/qa/wcag-roteiro-manual.md`), e então o beta fechado (Teixeira de Freitas com `noindex`, 20–30 convidados, 2 semanas).
4. Resumo final do monitor de 72 h em 04/12 (`/root/mc360-monitor/20261201-0927.csv`).
5. Pequenas, sem pressa: copiar campos entre perfis duplicados, varredura de duplicidade como job, "desativar 2º fator", fixar as ações do GitHub por SHA (ADR 0001).

## Riscos vigentes (tabela completa em `IMPLEMENTATION_PLAN.md` §5)

R3 licença do CNPJ (uso decidido pelo dono em 29/11, com atribuição; parecer formal pendente) · R6 recursos da VPS (swap do host já em ~7 de 8 GB antes do teste; o stack usa pouco, mas o `%steal` subiu a ~20% durante os testes de carga — **testes de carga sempre curtos e com teto**) ·
R12 marca/domínio. R10 (PGlite ≠ produção) **reduzido**: a suíte de banco passou no PostgreSQL real.

## Como retomar

`pnpm install --frozen-lockfile && pnpm verify` · protótipo: `MC_PROTOTYPE=1 pnpm --filter @mc360/web run dev` (porta 3360 no
`launch.json`) · medição de busca: `pnpm --filter @mc360/api run perf:busca` (com `TEST_DATABASE_URL` = PostgreSQL real) ·
registros do El-OS: `00-core/estado/minhacidade360/` e `10-inbox/pendencias/minhacidade360--*.md`.

## Registro

| Data | Marco |
|---|---|
| 28/11/2026 | PRD v1.0 recebido; análise, plano e backlog; Fase 0 implementada e auditada (234 testes) |
| 28/11/2026 | Dono aprova a F0, escolhe PMTiles e auth na API, autoriza teste na VPS |
| 28/11/2026 | VPS: imagens construídas, suíte de banco 87/87 em PostgreSQL real, backup/restauração real, stack interno no ar |
| 28/11/2026 | F1 (leitura pública): ETL idempotente, busca/perfil/pins/sitemap, páginas SSR; busca p95 61 ms a 20 req/s com 12 mil perfis; ADR 0009 (views públicas) |
| 28/11/2026 | F1-05a autenticação: argon2id, sessão por cookie + CSRF, bloqueio progressivo, TOTP + recuperação, 2º fator obrigatório para administrador; CLI do operador; verificada em PostgreSQL real na VPS (banco 97/97, API 72/72) |
| 28/11/2026 | F1-05b reivindicação: pedido, evidências cifradas, fila e decisão da moderação (ADR 0010); verificada em PostgreSQL real na VPS (banco 119/119, API 87/87, fluxo ponta a ponta 18/18) |
| 28/11/2026 | F1-05c telas: entrar, cadastrar, 2º fator, conta, segurança, "Sou o dono", meus pedidos e fila da moderação; 74 testes novos (435 no total); fluxo completo no navegador; VPS: API 88/88 em PostgreSQL real e verificador público 29/29; proxy `/api/v1` corrigido (`..`, CSP) |
| 28/11/2026 | F1-06 moderação (ADR 0011, migração 0015): edição auditável do perfil (antes/depois), correções, denúncias e despublicação imediata, painel com 4 filas; nada suspende sozinho; 68 testes novos (503); VPS: banco 154/154, API 102/102 em PostgreSQL real, verificador 35/35; migração aplicada ao banco interno |
| 28/11/2026 | F1-06c revisão de candidatos, duplicidades e dados cadastrais (ADR 0012, migração 0016); 45 testes novos (548); VPS: banco 176/176, ETL 23/23, API 110/110 em PostgreSQL real, verificador 39/39; repositório privado criado |
| 29/11/2026 | CI do GitHub verde (restauração com cliente 16 da imagem do servidor); F1-03a mapa público da cidade (pins da janela visível + lista acessível, contorno do IBGE); 556 testes; VPS: verificador 42/42 |
| 29/11/2026 | F1-07e CSP com nonce por requisição (ADR 0013): scripts sem `'unsafe-inline'`, todas as páginas dinâmicas; 564 testes; HTML injetado com `onerror` bloqueado no build de produção; VPS: verificador 45/45; CI verde |
| 29/11/2026 | Decisões do dono (ODbL "A", abertura "a", staging). Staging público em minhacidade360.nutef.com; F1-06d abertura da cidade (migração 0017); F1-03b mapa com ruas (recorte OSM de 3,7 MB servido em /tiles); 576 testes |
| 29/11/2026 | Respostas do dono (CNPJ com atribuição, MEI só com o dono, R$ 0, e-mail "ligar agora", 12 meses, dono modera): retenção (0018) e e-mail do sistema (0019) no ar com `nao-responda@nutef.com`; backup local diário; **carga real do CNPJ**: 1.545 candidatos de Teixeira de Freitas (cidade segue fechada); 610 testes |
| 29/11/2026 | F1-06e (ADR 0014, migração 0020): empresa falida ou em liquidação fora do guia e retirada pelo importador do que fechou; 3 candidatos reais arquivados (1.542 seguem); 641 testes; PostgreSQL real: banco 199/199, ETL 25/25; verificador 49/49 |
| 29/11/2026 | F1-T2 testes E2E (Playwright 1.61.1, `apps/e2e`): visitante (desktop e celular), posse ponta a ponta, moderação (falida recusada, duplicidade, tirar do ar) e abertura da cidade com 2º fator; 16/16 em ~35 s; no `pnpm verify` e no CI |
| 29/11/2026 | F1-07b PWA (manifesto, ícones, service worker só com a interface e página "Sem internet") e F1-07c métricas sem dado pessoal (migração 0021, contadores por dia, contato iniciado = métrica norte, aba "Números"); ADR 0015; 664 testes + 19 E2E; PostgreSQL real 208/25/131; staging f18/f13, verificador 55/55 |
| 30/11/2026 | F1-08 onboarding (migração 0022): "Cadastrar minha empresa" (MEI só pelo dono, decidido como posse; candidato importado vira reivindicação), página Para empresas (tutorial, perguntas, suporte), link e QR code do perfil, QR no 2º fator; CI de volta ao verde (corrida no E2E da PWA); 684 testes + 22 E2E; PostgreSQL real 216/25/136; staging f19/f14, verificador 58/58 |
| 30/11/2026 | F1-07d acessibilidade WCAG 2.2 AA automatizada (axe em todas as telas no computador e no celular: 0 violações; teclado, foco, alto contraste, reflow, contraste de componentes, espaçamento, texto 200%); roteiro manual para o dono. **Achado grave e corrigido:** a montagem de páginas dividia um único limite de 300/min da API (o site todo mostraria erro com movimento) — agora fora do limite, e limite por visitante na borda (Traefik); 688 testes + 41 E2E |
| 30/11/2026 | F1-T1 OpenAPI 3.1 (62 rotas) gerado dos esquemas Zod da própria API, com teste que reprova rota sem documentação e arquivo desatualizado; engenharia da Fase 1 concluída |
| 01/12/2026 | Missão de lançamento, Etapa 2 (ADR 0017, migrações 0023/0024): enriquecimento dos 1.542 candidatos como sugestão (geocodificação offline pelo recorte do OSM, CNES como fonte oficial: 119 verificados), lista curta de 500 em 10 categorias, fila "Por prioridade", painel de sugestões e mapa do pin; auditoria de 100 registros (1 erro de atendimento e 3 categorias corrigidos); 50 consultas com um ciclo de correção da busca (termos de atividade do CNAE). Staging `f25`/`f17`, esquema 0024, verificador 65/65, nada publicado |
| 01/12/2026 | Missão de lançamento, Etapa 3: Explorer correto com cidade fechada (também no modo leve) e E2E de fechamento/despublicação cobrindo o Explorer; auditoria de segurança (API só confia na `mc360_interna` — `MC_INTERNAL_NETS` —, sem roteador próprio no Traefik; HSTS; `Permissions-Policy`); restauração com o esquema 0024 (32 tabelas idênticas; bug de SIGPIPE no `restore-test.sh` corrigido); rascunhos jurídicos; staging `f26`/`f17`/`x4`, verificador 70/70 |
| 02/12/2026 | Missão de lançamento, Etapas 4–5: métricas do Explorer (0025), Explorer na home/cidade/perfil/painel/Divulgar, aprovação com sugestões, lista com 115 conferidos no CNES, selo "Conferido no CNES" (0026), ponto aproximado nunca exato, troca sem queda (0 falhas em 227 sondas), ambiente staging/produção configurável, R2 com 1º envio automático conferido; espelho no GitHub achado **público** (proposta de firewall mantida fora dele); relatório `docs/qa/F1C_RELEASE_READINESS.md` (NO-GO público / GO condicionado para produção + beta). Staging `f28`/`f19`/`x5`, esquema 0026 |
| 02/12/2026 | **Promovido a produção** (autorização do dono): cidade sintética fora do ar (trilha de auditoria) → `MC_ENV=production` na API e no guia (troca sem queda), 3D sem cidade; `noindex` e cadastro fechado mantidos; verificador em produção sem cidade aberta 18/18; padrão do stack agora `production`. Teixeira de Freitas segue em preparação, 0 aprovados |
