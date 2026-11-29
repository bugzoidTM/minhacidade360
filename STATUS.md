# STATUS — MinhaCidade360

**Atualizado:** 29/11/2026 · **Staging público:** https://minhacidade360.nutef.com (dados fictícios, `noindex`) · **Branch:** `claude/recursing-shaw-d3a0e4` (mesclada no master pelo `merge-master.mjs`) · **Repositório:** [bugzoidTM/minhacidade360](https://github.com/bugzoidTM/minhacidade360) (privado, espelho de `05-projetos/minhacidade360`) · **Spike 3D:** `poc/f0-06-3d-cesium` (não mesclar)

## Onde estamos

| Fase | Estado |
|---|---|
| **Fase 0 — Fundação** | ✅ **Aprovada pelo dono em 28/11/2026.** Lacunas "PostgreSQL real / Docker / Swarm" fechadas num **teste interno na VPS** (ver abaixo) |
| **Fase 1 — Guia piloto** | 🟡 **Em andamento.** Prontas: **leitura pública** (importação idempotente → busca → perfil → SEO), **autenticação**, **reivindicação de perfil** (pedido → prova cifrada → decisão da moderação) as telas de entrar, cadastrar, 2º fator, conta, "Sou o dono", meus pedidos e fila da moderação , desde a **F1-06**, **edição auditável do perfil pelo dono, correções sugeridas, denúncias, despublicação imediata e o painel da moderação** e, desde a **F1-06c**, **fila de revisão de candidatos (nada importado vai ao ar sem pessoa), duplicidades com pontuação e redirecionamento, e nome/categoria/endereço/pin pela moderação**. , desde a **F1-03a**, o **mapa público da cidade** (pins da área visível + lista acessível, sem serviço de terceiros) , desde a **F1-07e**, **CSP com nonce por requisição** (scripts sem `'unsafe-inline'`), desde a **F1-06d**, a **abertura da cidade pelo administrador** (prévia, publica os aprovados, relatório e "tirar a cidade do ar") e, desde a **F1-03b**, o **mapa com ruas** (recorte próprio do OpenStreetMap, servido pelo nosso domínio). **Não iniciadas:** PWA, analytics, auditoria WCAG manual, OpenAPI, E2E, onboarding |
| Fases 2–7 | Não iniciadas |

Verificação local: `pnpm verify` ✔ — **576 testes**, build, smoke do bundle, segredos, licenças. Na VPS (staging público, `mc360-api:f15` / `mc360-web:f9` / `mc360_tiles`, esquema **0017**): verificador público 45/45; banco 176/176, ETL 23/23 e API 110/110 em PostgreSQL real medidos na F1-06c; a 0017 roda em PostgreSQL real no CI. **CI no GitHub verde** desde 29/11/2026.
Estado por ticket, medições e lacunas: [`docs/qa/f1-evidencias.md`](docs/qa/f1-evidencias.md) · F0: [`docs/qa/f0-evidencias.md`](docs/qa/f0-evidencias.md) (§7 = VPS).

## O que roda na VPS agora (staging público desde 29/11/2026)

Stack `mc360` (PostgreSQL 16/PostGIS dedicado, API, web e `tiles` do mapa-base) publicada em **https://minhacidade360.nutef.com**
(Cloudflare: CNAME sem proxy; TLS Let's Encrypt pelo Traefik; `noindex`; faixa "ambiente de teste, dados fictícios"; protótipo desligado). Consome ~150 MB de RAM em repouso. Contém **dados sintéticos** (cidade fictícia pública
`cidade-sintetica`, para provar as páginas). **Teixeira de Freitas continua em "preparação" e devolve 404 ao visitante.**
Remover: `docker stack rm mc360` (o volume `mc360_db` permanece; apagá-lo é decisão separada). Procedimento: `docs/runbooks/staging-deploy.md`.

## Decisões do dono (28/11/2026)

| Decisão | Resultado |
|---|---|
| Arquitetura e protótipo da F0 | ✅ **Aprovada** → F1 liberada |
| Mapa-base (ADR 0003) | ✅ **A — PMTiles próprio** (parecer jurídico da ODbL ainda pendente) |
| Autenticação (ADR 0004) | ✅ **A — biblioteca dentro da API sobre o nosso Postgres** — **implementada** (F1-05a) |
| Teste na VPS | ✅ **Autorizado como teste interno** (28/11) e, em 29/11, **staging público** em `minhacidade360.nutef.com` |
| ODbL do mapa-base (29/11) | ✅ **A — leitura técnica aceita** sem parecer formal: recorte do OSM sem alteração, separado das empresas, atribuição e recorte para baixar — **implementado (F1-03b)** |
| Abertura da cidade (29/11) | ✅ **a — ação única do administrador** que publica os aprovados com relatório — **implementada (F1-06d)**; abrir continua exigindo pedido expresso |

## Pendências do dono

| # | Pedido | Recomendação da engenharia |
|---|---|---|
| 1 | **Parecer jurídico**: licença dos dados do CNPJ (CC BY-ND?) e política de MEI (a ODbL foi decidida em 29/11) | Antes de qualquer carga real |
| 2 | **Autorizar o download do CNPJ** em streaming para a amostra real (F1-01c) | Autorizar **depois** do item 1 |
| 3 | **Domínio e marca/INPI** (o repositório privado `bugzoidTM/minhacidade360` foi criado em 28/11/2026 a pedido do dono; o CI roda a cada envio à `main`) | Verificar marca/domínio antes de investir em identidade |
| 4 | **Abrir uma cidade ao público** (o staging público já existe desde 29/11) | Só depois do item 1 (dados reais) e de ter quem modere (item 8) |
| 5 | **Orçamento mensal** (backup externo, e-mail transacional) | R$ 0 em serviços novos, exceto backup externo |
| 6 | **O stack de teste continua ligado na VPS?** | Manter durante a F1 (custa ~160 MB); remover se preferir |
| 7 | **E-mail transacional** (verificar e-mail, "esqueci a senha", avisos) | Decidir junto com o orçamento; sem ele a recuperação de conta é pelo operador |
| 8 | **Retenção** de correções/denúncias/histórico (proposta: 12 meses após a decisão) e **quem modera** as filas, com prazo de resposta | Aprovar os 12 meses e ter pelo menos uma pessoa moderadora antes do piloto (nada bloqueia o teste interno) |

## Próximos passos (em ordem de dependência)

1. Pendências pequenas: copiar campos entre perfis duplicados (hoje a pessoa copia no editor), varredura de duplicidade como job quando a cidade crescer (10 s com 7,4 mil perfis), QR code e "desativar 2º fator" na segurança, aviso por e-mail das decisões (depende do e-mail transacional), E2E automatizado (Playwright), agendar `limpar-evidencias` e implementar o expurgo de correções/denúncias/histórico (prazo é decisão do dono: `10-inbox/pendencias/minhacidade360--retencao-e-moderacao-humana.md`).
2. Mapa na edição da moderação: marcar o pin clicando no mapa com ruas (hoje a coordenada é colada); recortes das próximas cidades com `infra/tiles/gerar-recorte.sh`.
3. **F1-07b–d** PWA, analytics sem dado pessoal, auditoria WCAG manual; **F1-T1** OpenAPI; **F1-T2** E2E; **F1-08** landing/onboarding; fixar as ações do GitHub por SHA (ADR 0001).
4. Medição de 24–72 h de recursos no stack (agora público); teste em celular real e leitor de tela no staging (F1-07d).

## Riscos vigentes (tabela completa em `IMPLEMENTATION_PLAN.md` §5)

R3 licença do CNPJ **(bloqueia carga real)** · R6 recursos da VPS (swap do host já em ~7 de 8 GB antes do teste; o stack usa pouco, mas o `%steal` subiu a ~20% durante os testes de carga — **testes de carga sempre curtos e com teto**) ·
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
