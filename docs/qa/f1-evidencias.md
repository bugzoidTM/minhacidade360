# Evidências da Fase 1 (28/11/2026) — o que foi feito, medido e o que NÃO foi

Ambiente de medição: **VPS Nutef** (PostgreSQL 16.15 + PostGIS 3.5.7 em contêiner, Docker Swarm), papel de runtime
real (`mc_app` anônimo), dados **100% sintéticos**. Detalhe da infra e do que foi verificado lá: `f0-evidencias.md` §7.

## 1. Escopo entregue × pendente

| Ticket | Estado | Evidência |
|---|---|---|
| F1-01a Persistência idempotente do ETL (`mc_worker`, quarentena, proveniência) | ✅ | `packages/etl/test/persist.test.ts` (8 testes); na VPS: 12.445 empresas na 1ª carga, **0 novas/0 alteradas/12.445 inalteradas** na 2ª |
| F1-01b Importador por cidade (CLI no bundle da API, retomável, sem pico) | ✅ | `etl.js importar`; carga **real** do CNPJ recusada sem autorização; sintético recusado em produção (smoke) |
| F1-01c Carga real autorizada + amostra de 100 auditada | ✅ | autorização do dono (29/11/2026); 1.545 candidatos de Teixeira de Freitas, amostra de 100 auditada — ver §13 (e §14: 3 de falida/em liquidação retirados) |
| F1-02a Busca (trigramas + unaccent), `GET /v1/cities/{id}/businesses` com cursor e filtros | ✅ | `apps/api/test/directory.test.ts` (20 testes) |
| F1-02b 50 consultas locais ≥ 85% | 🟡 **mecanismo ✅, dados reais ⏳** | 50/50 com resultado relevante no top 5, **mas em dados sintéticos** (os nomes sintéticos já contêm o termo): vale como teste de regressão, **não** como prova de relevância real |
| F1-03a Mapa com dados reais: pins por *viewport*, filtros, precisão | ✅ | `GET .../map/pins?bbox=` + `GET .../boundary`; tela `/<cidade>/mapa` com lista da área (`apps/web/test/mapa.test.tsx`) — ver §9. Mapa-base com ruas: F1-03b (§11) |
| F1-03b Mapa-base PMTiles próprio (ADR 0003, opção A) | ✅ | recorte do OSM de Teixeira de Freitas (3,7 MB) em `/tiles/`, `src/lib/basemap.ts`, `test/basemap.test.ts` — ver §11 |
| F1-06d Abertura da cidade publica os aprovados | ✅ | migração 0017, `packages/db/test/abertura.test.ts` (5), API (1), tela (2) — ver §11 |
| F1-04a Perfil público com filtragem de campos e origem/atualização | ✅ | contrato Zod; testes de privacidade (contato/endereço privados, CNPJ nunca) |
| F1-04b Página SSR do perfil + dados estruturados **só factuais** | ✅ | `apps/web/test/seo.test.ts`; verificador na VPS (`infra/monitoring/verifica-publico.mjs`) |
| F1-05a Autenticação + MFA (ADR 0004, opção A) | ✅ | `auth.test.ts` (27) + `auth-crypto.test.ts` (13, vetores do RFC 6238); na VPS: verificador + suítes de API/banco em PostgreSQL real — ver §4 |
| F1-05b Cadastro e **reivindicação** | ✅ **API** | `packages/db/test/claims.test.ts` (22) + `apps/api/test/claims.test.ts` (15); na VPS: banco 119/119, API 87/87 em PostgreSQL real e fluxo ponta a ponta — ver §5 |
| F1-05c **Telas** de entrar, cadastrar, 2º fator, conta, segurança, "Sou o dono", meus pedidos e fila da moderação | ✅ local · 🟡 VPS | 74 testes novos (unidade, componente com axe, proxy, API); VPS: verificador 29/29 e API 88/88 em PostgreSQL real; fluxo completo no navegador — ver §6 |
| F1-06a Painel da moderação: filas de posse, correções, denúncias e perfis fora do ar; **despublicação imediata** | ✅ | `packages/db/test/moderation.test.ts`, `apps/api/test/moderation.test.ts`, `apps/web/test/perfil-moderacao.test.tsx` — ver §7. Duplicidades e fila de revisão de candidatos ✅ (F1-06c, §8) |
| F1-06b Edição **auditável** do perfil + correções/denúncias públicas com antiabuso | ✅ | histórico antes/depois, limites por pessoa/empresa, nada suspende sozinho (ADR 0011) — ver §7. Edição de nome/endereço/categoria/pin pela moderação ✅ (F1-06c, §8) |
| F1-06c Fila de revisão de candidatos, **duplicidades** (pontuação, nunca mescla, redirecionamento) e dados cadastrais pela moderação | ✅ | `packages/db/test/review.test.ts` (22), `apps/api/test/review.test.ts` (8), `apps/web/test/revisao.test.tsx` (14), ETL (+1) — ver §8 |
| F1-07a SEO: sitemap só de publicáveis, canonical, robots por ambiente | ✅ | API do sitemap + `sitemap.ts`/`robots.ts`; trava dupla de indexação (build + execução) |
| F1-07b PWA | ✅ | `app/manifest.ts`, `public/sw.js`, `app/offline` (ADR 0015) — ver §16 |
| F1-07c Analytics sem dado pessoal | ✅ | migração 0021, `apps/api/src/analytics`, aba "Números" (ADR 0015) — ver §16 |
| F1-07d Auditoria WCAG 2.2 AA | 🟡 **automatizada ✅ · manual ⏳** | axe em todas as telas (computador e celular), teclado, foco, alto contraste, reflow, contraste de componentes, espaçamento e texto a 200% — ver §18; leitor de tela e celular real: roteiro `docs/qa/wcag-roteiro-manual.md` (dono) |
| F1-07e CSP com nonce (sem `'unsafe-inline'` em scripts) | ✅ | `apps/web/src/proxy.ts`, `src/lib/csp.ts`, `test/csp.test.ts` (ADR 0013) — ver §10 |
| F1-08 Lançamento e onboarding (landing, tutorial, QR/link, suporte; cadastro pelo dono) | ✅ | migração 0022, `apps/api/src/claims/inclusion.ts`, `/para-empresas`, `SharePanel`/`QrCode` — ver §17. Canal de suporte por e-mail depende do dono (`MC_SUPPORT_EMAIL`) |
| F1-T1 OpenAPI | ✅ | `docs/api/openapi.json` (OpenAPI 3.1, 62 rotas) gerado de `apps/api/openapi/spec.ts` com os esquemas que a API usa para validar; `apps/api/test/openapi.test.ts` reprova rota sem documentação e arquivo desatualizado — ver §19 |
| F1-T2 E2E críticos | ✅ | `apps/e2e` (Playwright 1.61.1): 11 fluxos no navegador + 5 do visitante no celular, no `pnpm verify` e no CI — ver §15 |

**A Fase 1 NÃO está concluída.** Prontas: *dados → busca → perfil → SEO* (leitura pública), **autenticação**, **reivindicação**, **edição auditável do perfil, correções, denúncias e despublicação imediata**, e **as telas** desses fluxos.
Falta da engenharia: nada de F1 além de fixar as ações do GitHub por SHA; do dono: o roteiro manual de acessibilidade, a revisão dos candidatos e as decisões de lançamento.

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
- **PWA e analytics**: não implementados (ver §1). Os botões "Sou o dono desta empresa" (F1-05c, §6), "Sugerir uma correção" e "Denunciar" (F1-06, §7) **só existem porque a funcionalidade por trás existe e foi verificada**; nenhum botão ilustrativo.
- **Medição de 24–72 h** de recursos no stack e **CI no GitHub** (sem repositório remoto).

## 4. Autenticação (F1-05a) — verificada em 28/11/2026

- **Testes:** 40 novos (27 de fluxo HTTP, 13 de criptografia) + 1 de ferramentaria; total do repositório **324**. O fluxo cobre cadastro, login, bloqueio
  progressivo (5ª falha: 1, 2, 4… 60 min), resposta idêntica para e-mail inexistente × senha errada, CSRF, origem, expiração absoluta/ociosa (equipe 4 h),
  revogação, limite de 10 sessões, TOTP (cadastro, verificação, **anti-replay**), códigos de recuperação de uso único, 2º fator **obrigatório** para
  administrador (e o RLS só reconhece o poder com a sessão verificada), troca de senha derrubando as outras sessões, limite por IP e negação de acesso
  às tabelas de credenciais ao papel da API.
- **Na VPS (PostgreSQL 16.15 real):** migração 0013 aplicada; `verifica-auth.mjs` 16/16 (tempo de resposta "senha errada" × "e-mail inexistente" = 105 × 98 ms);
  suíte de **banco 97/97** e de **API 72/72** executadas contra o servidor real. Node 24.22.3 da imagem tem `crypto.argon2`.
- **Defeitos que a verificação pegou (corrigidos):** (1) o bloqueio progressivo estourava o `integer` a partir da ~36ª falha (login viraria erro 500) — expoente limitado;
  (2) **`auth/secrets.ts` e `scripts/lib/secrets.mjs` nunca foram versionados**: o `.gitignore` da raiz do El-OS tem `secrets.*`. O gate local passou porque os arquivos estavam no disco;
  o build limpo na VPS acusou. O segundo vinha da Fase 0 (o `check-secrets` não funcionaria num checkout limpo). Renomeados e coberto por teste novo (`fontes-versionadas.test.ts`).
- **Limites assumidos** (ADR 0004, "Implementação"): sem verificação de e-mail nem "esqueci a senha" por e-mail (sem e-mail transacional); recuperação = operador
  pelo CLI (`auth.js`); sem WebAuthn, sem lista de dispositivos, sem alerta de login novo; reprocessamento de hash com parâmetros novos não implementado.
- **Não verificado:** desempenho do argon2 sob muitas entradas simultâneas (o limite por IP protege, mas não foi medido).

## 5. Reivindicação de perfil (F1-05b) — verificada em 28/11/2026

- **Testes:** 36 novos (22 no banco, 14 de fluxo HTTP) + 1 de cifragem; total do repositório **361**. Cobrem: só autenticado pede; só empresa pública é reivindicável; limites (5 por pessoa, 3 por empresa);
  RLS (solicitante e moderação da cidade veem; moderação de outra cidade, administrador sem 2º fator e estranhos não); escrita direta bloqueada; evidências (PDF/JPEG/PNG **pelo conteúdo**, 2 MB, 3 por pedido, gravadas **cifradas**);
  decisão (poder na cidade, evidência obrigatória, não decide o próprio pedido, motivo obrigatório ao rejeitar); aprovar cria o vínculo e libera `mc.can('business.edit_profile')` só para aquela empresa; rivais encerrados; cancelar apaga as provas; auditoria sem texto livre nem nome de arquivo; retenção.
- **Na VPS (PostgreSQL 16.15 real):** migração 0014; suíte de **banco 119/119** e de **API 87/87**; `verifica-reivindicacao.mjs` **18/18** (solicitante → PDF → arquivo falso recusado → estranho barrado →
  moderador baixa o PDF idêntico, decifrado → aprova → selo "verificado" no perfil público). Tudo desfeito depois (0 usuários, pedidos e selos restantes).
- **Defeito que SÓ o PostgreSQL real revelou:** a paginação da fila repetia pedidos — o cursor passava o horário em milissegundos (`Date` do JavaScript), o PostgreSQL guarda microssegundos e a linha seguinte ao cursor reaparecia.
  O PGlite (relógio em ms) não mostrava. Corrigido (`cursor_at` em texto com microssegundos). Outro, no meu `REVOKE` em massa: pegava `claim_transition_allowed`, função antiga usada por gatilho — achado pelos testes de isolamento antes do commit.
- **Limites assumidos (ADR 0010):** (telas: ver §6); sem aviso por e-mail (o solicitante consulta "meus pedidos", a moderação consulta a fila); revogar um responsável depois é manual; a limpeza de evidências (`auth.js limpar-evidencias`) ainda **não está agendada**;
  um único responsável por empresa (disputas = suporte).
- **Não verificado:** carga de upload (muitos documentos de 2 MB simultâneos) e o tempo de decifrar/baixar arquivos grandes; revisão com olhar jurídico do critério de aprovação (`reivindicacoes.md`).

## 6. Telas de conta, reivindicação e moderação (F1-05c) — verificadas em 28/11/2026

- **O que existe:** `/entrar`, `/cadastrar`, `/conta/verificacao` (código do aplicativo ou de recuperação), `/conta` (atalhos), `/conta/seguranca` (ativar o 2º fator com chave digitável, códigos de recuperação mostrados uma vez, trocar a senha),
  `/conta/pedidos` (situação, provas, enviar mais uma, cancelar com confirmação), `/<cidade>/empresas/<slug>/reivindicar` ("Sou o dono desta empresa") e `/moderacao/<cidade>` (fila por situação, ver provas, aprovar, rejeitar com motivo).
  Menu de conta no cabeçalho. Nova rota de API `GET /v1/me/access` (cidades que a pessoa modera, empresas pelas quais responde). O navegador chama `/api/v1/*` no **mesmo domínio**; no teste interno um proxy do Next com alvo fixo faz o papel do Traefik.
- **Testes:** componentes e utilitários com jsdom + axe (formulários de entrada, pedido de posse, meus pedidos, segurança, fila da moderação, porteiro de sessão), cliente da API (CSRF, 204, 429, rede caída), `safeNext` (redirecionamento aberto), proxy e `robots.txt`.
  **74 testes novos** (26 no cliente da API/utilitários, 11 no proxy e cabeçalhos, 36 nas telas, 1 de API para `/v1/me/access`; o kit de interface ganhou asserções nos testes existentes); total do repositório **435**, `pnpm verify` ✔ (lint, formato, tipos, testes, build, smoke do bundle, segredos, licenças).
- **No navegador (API local com PGlite + Next em desenvolvimento):** perfil → "Sou o dono" → pede login → cadastro (senha fraca recusada com a mensagem junto do campo; frase longa aceita) → volta ao pedido → sem prova é recusado → duas provas (PDF e PNG) → "Meus pedidos" com as provas e a confirmação.
  Download da prova pelo proxy: PDF íntegro, `attachment`, `nosniff`, CSP `sandbox`. Moderação: login errado mostra a mensagem genérica; fila com quem pediu e a mensagem; motivo curto recusado; rejeição com motivo (o solicitante lê o mesmo texto em "Meus pedidos"); aprovação (perfil passa a "verificado" e perde o link "Sou o dono"; a outra empresa continua com o link).
  2º fator: chave mostrada, código calculado a partir dela (WebCrypto), 10 códigos de recuperação, "Continuar" só depois de marcar que guardou; novo login cai em `/conta/verificacao` mantendo o destino; código de recuperação entra e leva à fila.
- **Na VPS (stack interno, imagens `mc360-api:f11` e `mc360-web:f4`):** suíte de **API 88/88 em PostgreSQL 16 real** (inclui o teste de `/v1/me/access`; a de banco não mudou) e `verifica-publico.mjs` ampliado **29/29** — inclui o link "Sou o dono" apontando para a tela, as 6 telas de conta/moderação abrindo e `noindex`, `/api/v1/auth/me` sem sessão = 401 sem cache e `/api/healthz` = 404 (o proxy não leva a nada fora de `/v1`).
- **Defeitos que a verificação pegou (corrigidos):** (1) o proxy aceitava o segmento `..` e o `fetch` o normaliza, saindo do prefixo `/v1` (teste de unidade achou); (2) o CSP do site sobrescrevia o CSP `sandbox` do download das provas quando passava pelo proxy (achado no navegador, conferindo os cabeçalhos); (3) o verificador público afirmava que "Sou o dono" não existe — certo na F1-05b, errado agora.
- **Limites assumidos:** sem QR code no 2º fator (chave digitável ou link `otpauth://`); sem tela para desativar o 2º fator nem "esqueci a senha" (operador, `contas-e-acesso.md`); sem aviso por e-mail da decisão; sem E2E automatizado (Playwright) — o fluxo acima foi feito à mão; cada tela consulta `/v1/auth/me` ao abrir (o visitante anônimo gera um 401 por página, inofensivo).
- **Não verificado:** leitor de tela, teclado e zoom 200% nas telas novas (F1-07d); celular real (só o painel estreito do navegador integrado); envio de arquivos grandes pelo proxy do Next (em produção o Traefik leva direto à API).

## 7. Moderação, edição auditável, correções e denúncias (F1-06) — verificadas em 28/11/2026

- **O que existe:** migração **0015** (`business_history` append-only, `corrections`, `reports`) e funções do banco `profile_update`, `business_suspend/reopen`, `correction_*`, `report_*` (ADR 0011); API `manage`, `profile`, `suspend`, `reopen`, `corrections`, `reports`, filas por cidade com cursor e perfis fora do ar;
  telas: editor do perfil (`/conta/empresas/<cidade>/<slug>`), "Sugerir uma correção" e "Denunciar" (`noindex`), situação em `/conta/pedidos` e painel `/moderacao/<cidade>` com 4 abas (posse, correções, denúncias, perfis fora do ar). Runbook: `docs/runbooks/moderacao.md`.
- **Testes:** **68 novos** — 35 de banco (RLS, regras, auditoria sem texto livre, atomicidade, append-only, limites antiabuso, paginação, migração desfaz e refaz), 14 de API (HTTP, CSRF, 404 que não revela empresa, validação de contato, fluxo real posse → edição), 19 de componente com axe; total do repositório **503**, `pnpm verify` ✔.
- **Na VPS (PostgreSQL 16 real, stack interno, `mc360-api:f12` e `mc360-web:f5`):** migração 0015 aplicada ao banco vivo ("1 migração aplicada"; `/readyz` com `schemaVersion 0015`); suíte de **banco 154/154** e de **API 102/102** contra o servidor real; `verifica-publico.mjs` ampliado **35/35** (links e telas de correção/denúncia/edição, todas `noindex`).
- **No navegador (API local com PGlite + Next):** dono aprovado pelo fluxo real edita descrição, WhatsApp e horário → histórico "De/Para" → o perfil público mostra tudo (WhatsApp vira link seguro `wa.me`) em até 30 s; visitante envia correção e denúncia (golpe) e as vê em "Meus pedidos";
  moderação: correção com motivo curto recusado e rejeitada com motivo; denúncia procedente com "tirar do ar" → **a API e a busca respondem 404/sem o perfil na hora**; aba "Perfis fora do ar" leva ao editor, que mostra o aviso; devolver ao ar com motivo restaura; o histórico registra as duas decisões.
- **Defeitos que a verificação pegou (corrigidos):** (1) `text[] || 'literal'` no PL/pgSQL lia o literal como array (`array_append`); (2) a validação de site aceitava `ftp://x` (virava host `ftp` depois de prefixar `https://`) — agora recusa esquema que não seja http(s) e exige ponto no domínio; (3) o cliente do navegador trocava a mensagem das regras de limite de correção/denúncia pelo texto genérico de "muitas tentativas"; (4) textos que prometiam "direto no cadastro" para nome/endereço, que não têm tela.
- **Limites assumidos (ADR 0011):** a moderação **não edita nome, endereço nem categoria** (precisa de geocodificação; F1-06c) — esses pedidos só podem ser rejeitados com explicação ou aplicados pelo operador; **sem duplicidades e sem fila de revisão** de candidatos; aceitar correção é regra de processo ("já apliquei"), não garantia do banco; sem aviso por e-mail; **sem expurgo** de correções, denúncias e histórico (prazo a decidir, pendência do dono `minhacidade360--retencao-e-moderacao-humana`);
  página do site leva até 30 s para refletir uma suspensão (a API e a busca são imediatas); um E2E automatizado ainda não existe.
- **Intermitência registrada:** o `bundle-smoke` caiu uma vez na SAÍDA no Windows (assertiva do libuv, código 3221226505) com todas as verificações ✔; passou nas duas repetições (ARMADILHAS).
- **Não verificado:** carga de muitas denúncias simultâneas; desempenho da fila com milhares de itens (há índices por cidade/status/data, sem medição); leitor de tela, teclado e zoom 200% nas telas novas; comportamento com moderadores reais e SLA.

## 8. Revisão de candidatos, duplicidades e dados cadastrais (F1-06c) — verificadas em 28/11/2026

- **O que existe:** migração **0016** (ADR 0012): `candidate_list/counts/decide` (aprovar decide a visibilidade do endereço; cidade em preparação deixa "aprovado, aguardando a cidade"; arquivar; suprimir com código), `duplicates_detect/scan`, `duplicate_list/decide` (com `business_redirects` e a view pública `v_public_redirects`) e `business_core_update` (nome, categoria, endereço, pin com validação do município);
  sinais do importador em `businesses.import_flags`; o ETL grava os sinais e roda a detecção ao fim de cada carga. API: `/moderation/overview`, `/candidates`, `/businesses/<slug>/review`, `/duplicates`, `/duplicates/scan`, `/duplicates/<id>/decision`, `/businesses/<slug>/core` e o público `/redirects/<slug>`.
  Telas: abas **Candidatos** e **Duplicidades** em `/moderacao/<cidade>` (abre também para cidade em preparação, só com essas duas abas) e **Dados cadastrais (moderação)** no editor; a página do perfil faz redirecionamento permanente do endereço antigo.
- **Testes:** **45 novos** — 22 de banco (permissões, cidade aberta × em preparação, endereço de possível pessoa física, supressão, blocos de duplicidade e falsos positivos de galeria, par decidido não reabre, guarda de responsável e de perfil no ar, cadeia de redirecionamentos, pin fora do município, escrita direta do dono recusada, RLS e permissões das funções, migração desfaz e refaz), 8 de API, 14 de componente com axe e 1 do ETL; total **548**, `pnpm verify` ✔.
- **Na VPS (PostgreSQL 16 real, stack interno, `mc360-api:f13` e `mc360-web:f6`):** migração 0016 aplicada ao banco vivo ("1 migração aplicada"); suítes de **banco 176/176**, **ETL 23/23** e **API 110/110** contra o servidor real; `verifica-publico.mjs` **39/39** (3 novas: endereço antigo inexistente = 404, moderação de cidade em preparação abre `noindex` sem o nome da cidade, perfil público sem sinais do importador).
- **Medição (PostgreSQL real, teto de 1 CPU, `%steal` do host ~12%):** carga sintética de 7.417 perfis → **337 suspeitas** gravadas ao fim da importação; uma **varredura completa leva 10,2 s** (sem nada novo). É o tempo do botão "Procurar duplicidades agora" nessa escala: aceitável para o piloto; se a cidade crescer, passar a varredura para job em segundo plano. A busca seguiu dentro das metas do PRD na mesma rodada (p95 de 223 ms a 5 req/s, curta).
- **No navegador (API local com PGlite + Next, cidade fictícia em preparação):** fila mostra os sinais (inclusive "Pode ser pessoa física"); aprovar → "aprovado e entra no ar quando a cidade abrir" e os contadores se atualizam; duplicidade (mesmo telefone + endereço + nome parecido) decidida como "mesma empresa" → o outro arquivado e a decisão aparece na aba "Mesma empresa"; editor salva endereço novo + pin colado ("-20,0012 -31,0005") e o histórico mostra antes/depois com o motivo.
- **Limites assumidos (ADR 0012):** sem publicação em massa dos aprovados na abertura da cidade (F1-06d); sem geocodificação (pin à mão, conferido por pessoa); duplicidade não copia campos (a pessoa copia no editor); revisão um a um; filas de posse/correção/denúncia só existem em cidade pública.
- **Não verificado:** duplicidades com dados reais (CEPs genéricos de cidade pequena, telefones de contador); revisão de centenas de candidatos por uma pessoa (ergonomia); leitor de tela, teclado e zoom 200% nas telas novas.

## 9. Mapa público da cidade (F1-03a) — verificado em 29/11/2026

- **O que existe:** página `/<cidade>/mapa` (link "Ver no mapa" na página da cidade, levando os filtros) com MapLibre GL JS **sem nenhum serviço de terceiros** (fundo liso + limite oficial do IBGE pelo novo `GET /v1/cities/<cidade>/boundary`, simplificado e só para cidade pública);
  os pins vêm de `/map/pins` **só da janela visível** (consulta 250 ms depois do mapa parar, janela arredondada para fora; resposta antiga descartada), agrupados no navegador; pin amarelo = endereço exato, branco = aproximado.
  Ao lado, a **lista da área** (alternativa acessível): link para o perfil, "Mostrar no mapa" (seleciona e aproxima; clicar no pin destaca o item), aviso quando há mais de 500 pins na janela, e o lembrete de que empresa sem endereço confirmado está na lista da cidade. Sem WebGL: aviso e a lista mostra a cidade inteira. A página fica **fora do índice** (`noindex, follow`): quem vai para o índice é a página da cidade.
- **Testes:** 8 novos — 1 de API (contorno, cache, 404 para cidade em preparação/teste) e 7 de tela (janela → consulta com filtros, só a última janela consulta, lista ↔ mapa, sem WebGL, erro com nova tentativa, axe); total **556**, `pnpm verify` ✔.
- **CI no GitHub (`bugzoidTM/minhacidade360`):** 1ª execução verde em 29/11/2026 — portão de qualidade, suíte de banco e API em PostgreSQL+PostGIS 16 real (inclui o teste do contorno) com teste de restauração, e auditoria de dependências.
- **Na VPS (stack interno, `mc360-api:f14` e `mc360-web:f7`):** `verifica-publico.mjs` **42/42** (3 novas: página do mapa abre e é `noindex`; contorno com atribuição IBGE; cidade em preparação sem contorno).
- **No navegador (API local + Next):** o mapa carrega (`data-ready`), 4 empresas na área; "Mostrar no mapa" aproxima e a nova consulta traz só 1; nenhuma requisição sai da própria origem (`localhost:3360`); atribuição "Limite municipal: IBGE".
- **Limites assumidos:** mapa-base com ruas só a partir da F1-03b (§11); número escrito no grupo de pins exigiria servidor de fontes (o tamanho do círculo indica a quantidade); mapa não é operável por teclado além do pan/zoom do MapLibre (tudo existe na lista).
- **Não verificado:** celular de entrada (desempenho do WebGL), leitor de tela sobre o canvas, cidade real com milhares de pins.

## 10. CSP com nonce (F1-07e) — verificada em 29/11/2026

- **O que existe:** `apps/web/src/proxy.ts` (convenção do Next 16) gera um nonce de 128 bits por página e entrega `script-src 'self' 'nonce-…' 'strict-dynamic'` (sem `'unsafe-inline'`; `'unsafe-eval'`/`ws:` só em desenvolvimento). O Next põe o nonce em todos os seus scripts; o JSON-LD do perfil lê `x-nonce`. Todas as páginas renderizadas por requisição (`connection()` no layout raiz; o build mostra todas como `ƒ`). Fora do proxy: `/api`, estáticos, `/vendor` (worker do MapLibre com CSP estática sem inline), saúde, robots, sitemap e pré-buscas. Estilos mantêm `'unsafe-inline'` (ADR 0013).
- **Testes:** 8 novos (nonce único e bem formado; política sem inline/eval em produção e sem hosts de terceiros; nonce malformado recusado; proxy repassa o MESMO nonce e ignora o do cliente; alcance do `matcher` com o utilitário oficial do Next; `next.config` sem CSP nas páginas) + o teste do proxy da API adaptado; total **564**, `pnpm verify` ✔; **CI do GitHub verde**.
- **No navegador, build de PRODUÇÃO local** (`next start` + API local): 14 de 14 `<script>` com o nonce do cabeçalho; nonce muda a cada requisição; mapa (worker + pedaço sob demanda), login, fila de candidatos (aprovar), segurança da conta e editor funcionando, **sem nenhuma violação** no console; HTML injetado com `<img onerror=…>` **bloqueado** (violação `script-src-attr` — com a política antiga teria rodado). Modo de desenvolvimento também hidrata normalmente.
- **Na VPS (stack interno, `mc360-web:f8`):** verificador público **45/45** (3 novas: política só com nonce + `'strict-dynamic'`, todo `<script>` da página com o nonce, nonce diferente a cada requisição).
- **Limites assumidos:** estilos com `'unsafe-inline'`; nenhuma página estática (fim do cache de página do Next; o cache de dados de 30 s continua).
- **Não verificado:** navegadores antigos só com CSP 2 (caem em `'self'` + nonce); Safari/Firefox reais (verificado no Chromium do app).

## 11. Staging público, abertura da cidade (F1-06d) e mapa com ruas (F1-03b) — 29/11/2026

Decisões do dono em 29/11/2026: ODbL opção **A**, abertura opção **a**, e "configure o minhacidade360.nutef.com via Cloudflare"
(`00-core/decisoes/2026-11-29--minhacidade360-mapa-odbl-abertura-staging--6fb9bc19.md`).

- **Staging público:** https://minhacidade360.nutef.com — CNAME na Cloudflare (sem proxy, como os demais subdomínios), certificado Let's Encrypt pelo Traefik, `http` → 301 `https`, CSP com nonce, `X-Robots-Tag: noindex`, `robots.txt` `Disallow: /`, faixa "ambiente de teste, dados fictícios" em toda página, protótipo desligado. Conferido por fora: cidade fictícia e mapa 200; `/teixeira-de-freitas` e `/prototipo` 404; `/api/healthz` e `/api/readyz` 404 (só `/api/v1` passa); `/api/v1/auth/me` sem sessão 401.
- **F1-06d:** `city_open_preview` (sem efeito), `city_open` (abre de preparação/suspensa e publica os aprovados, cada um conferido de novo; recusados ficam aprovados e vão no relatório) e `city_suspend` (tira a cidade inteira do ar na hora; reabrir devolve tudo). Só `city.manage` (administrador, com 2º fator), motivo obrigatório, trilha em `audit_logs`. Bloco "Abertura da cidade" na aba Candidatos, só para o administrador, com aviso de que abrir é decisão expressa da NUTEF. **Nenhuma cidade foi aberta.** Testes: 5 de banco (permissão e 2º fator, prévia sem efeito, abrir publica só os prontos e relata os demais, tirar do ar e reabrir, cidade de teste nunca abre, permissões das funções, desfaz/refaz), 1 de API, 2 de tela com axe.
- **F1-03b:** recorte do build Protomaps `20261129` (esquema 4.15.2) com go-pmtiles 1.31.2 (SHA-256 conferido): **3,7 MB, 77 requisições, 11 s** para o retângulo do município + margem. Servido pelo nginx `mc360_tiles` em `/tiles/` (mesma origem; 206 com `Range`), com fontes Noto Sans (OFL), ícones (MIT) e `LEIAME.txt` (atribuição + oferta do recorte sob ODbL). Estilo claro em português **sem os pontos de interesse do OSM**; atribuição no mapa e na nota. Teste: estilo só com URLs da nossa origem (e o link de copyright do OSM), sem `pois`, rótulos `name:pt`.
- **Na VPS (staging público, `mc360-api:f15`, `mc360-web:f9`, `mc360_tiles`):** migração 0017 aplicada ao banco vivo ("1 migração aplicada"); `/readyz` pronto com esquema **0017**; `verifica-publico.mjs` **45/45**; por fora: `/tiles/LEIAME.txt` 200, recorte com `Range` = 206, fonte e ícones 200, `/tiles/` sem listagem (403) e tentativas de `..` = 404. A suíte de banco/API da 0017 em PostgreSQL real roda no CI do GitHub.
- **No navegador (API local, cidade fictícia `mapa-local` só no PC):** ruas com nomes, bairros (Centro, Wilson Guimarães, Novo Horizonte) e praças; os únicos pontos são as empresas do guia; recorte, fontes e ícones vindos só de `localhost`; sem erro do mapa no console.
- **Limites:** o mapa com ruas só aparece em cidade ABERTA dentro do recorte — no staging a única cidade pública é a fictícia (em alto-mar), então as ruas só serão vistas no ar quando Teixeira de Freitas abrir; o pin da moderação ainda é colado como coordenada (marcar no mapa é o próximo passo natural).


## 12. Respostas do dono: MEI, retenção (0018), e-mail do sistema (0019) e backup local — 29/11/2026

Respostas do dono em 29/11/2026 (`00-core/decisoes/2026-11-29--minhacidade360-cnpj-mei-orcamento-email-retencao--b7d4e2a1.md`):
CNPJ com atribuição à Receita; MEI só quando o dono pedir; nome MinhaCidade360; R$ 0; e-mail "ligar agora"; 12 meses; o dono modera.

- **MEI:** `decidePublication` acrescenta `mei_so_com_o_dono` a todo MEI → quarentena na importação (nem com nome fantasia vira candidato). Teste de domínio.
- **Retenção (0018):** `mc.records_purge(12)` apaga correções/denúncias decididas e histórico com mais de 12 meses; o gatilho do histórico só deixa o expurgo apagar linha vencida (UPDATE e DELETE comum continuam proibidos). 3 testes de banco; CLI `limpar-registros` no smoke do bundle. **Na VPS:** `limpeza-diaria.sh` (04:30) rodou com a `mc360-api:f16`: 0 provas, 0 correções, 0 denúncias, 0 históricos (nada vencido ainda).
- **E-mail (0019):** links de uso único (SHA-256 no banco, só o último vale, 3/hora, 30 min / 48 h), `auth_token_peek` para a política de senha conhecer o dono do link, fila `mc.mail_outbox` por gatilho nas decisões (denúncia sem a nota interna), remetente `pega → envia → conclui` com espera 2→64 min e 8 tentativas. Testes: 7 de banco (inclui desfaz/refaz), 12 de API (mesma resposta para conta inexistente, política de senha com o e-mail do dono, sessões derrubadas, link morto depois do uso, rotas ausentes sem SMTP, SMTP fora do ar não impede cadastro, operador emite pelo CLI), 8 de tela com axe (token lido do fragmento e apagado da barra).
- **Na VPS (`mc360-api:f16`, `mc360-web:f10`, esquema 0019):** "2 migrações aplicadas"; API inicia com `mail: smtp email-stalwart:587`; `verifica-publico.mjs` **49/49** (telas novas noindex; rota de "esqueci a senha" ligada sem enviar nada). Conta `nao-responda@nutef.com` (Stalwart, conta `u`) criada com senha gerada na VPS e guardada só no secret `mc360_smtp_pass`; `copia-dono.py mostrar` = todas as 8 caixas copiando. **Envio real** (`enviar-confirmacao` para a conta do dono): Stalwart → `mta5.am0.yahoodns.net`, STARTTLS TLS 1.3, **`250 ok dirdel`**.
- **Backup local:** `backup-diario.sh` (04:15): dump cifrado de 6,2 MB em `/root/backups/mc360`; chave em `/root/minhacidade360-segredos/backup.key` (0600). Cópia externa: falta o dono habilitar o R2 (camada gratuita).
- **Limites:** o `enviar-confirmacao` da imagem f16 precisa do login da API (`mc360_db_app`) — o código já corrige (`as: 'operador'`) para a próxima imagem; entrega a Hotmail/Outlook depende da ponte `hostgator-ms` (até 22/01/2027); "ok dirdel" do Yahoo não garante caixa de entrada (conferir o spam na primeira mensagem).

## 13. Carga real do CNPJ de Teixeira de Freitas como candidatos (F1-01c) — 29/11/2026

Autorização do dono: "1. a) sim, com atribuição à Receita e b) só quando o dono reivindicar" (29/11/2026).

- **Fonte:** Receita Federal, pasta mensal **2026-11** (publicada em 16/11/2026), WebDAV público
  (`arquivos.receitafederal.gov.br`, endereço conferido ao vivo). Código do município na Receita: **3993** (IBGE 2931350).
- **Recorte** (`infra/etl/recortar-cnpj.sh`, VPS, 5 conexões, ~30 min para ~7,3 GB; cada arquivo apagado depois de
  usado): 28.236 estabelecimentos, 27.937 empresas e 21.692 linhas do Simples (SHA-256 no relatório do job).
- **Funil do pipeline:** 28.236 lidos → baixadas 12.686, inaptas 4.874, suspensas 63, sem situação 18, no exterior 211,
  CNAE fora das categorias do piloto 4.686 → 5.698 → **4.153 na quarentena** (MEI e possível pessoa física) e
  **1.545 candidatos** (todos com endereço publicável e CEP; 162 filiais; 7 duplicidades prováveis no pipeline, 13
  suspeitas marcadas na gravação). Maiores categorias: farmácias e saúde 366, construção 294, alimentação 207,
  comércio geral 207, oficinas 151.
- **Auditoria da amostra de 100** (37 candidatos, 63 quarentena): nenhum CPF em nome de candidato; as 63 da quarentena
  são todas MEI/pessoa física (inclusive a única com nome fantasia — regra "MEI só com o dono" funcionando).
  Achados para a moderação: um nome com "Falida" (situação ativa na Receita), duas categorias duvidosas
  ("Universo da Saude" em vestuário, "Talher Talher" em serviços domésticos) e nomes sem acento (a Receita grava em
  maiúsculas sem acento).
- **Gravação** (`etl.js importar`, `MC_CNPJ_CARGA_REAL=autorizada`, login `mc_etl`): 1.545 inseridos, 0 colisões de
  slug, 0 sem categoria, 4.153 na quarentena; todos `importado` (candidatos). Cidade continua **em preparação**.
- **Nada público:** verificador 49/49; por fora, `/teixeira-de-freitas`, `/api/v1/cities/teixeira-de-freitas` e a
  busca da cidade devolvem 404. Revisão dos candidatos: fila da moderação (o dono modera).
- **Arquivos na VPS:** recorte em `/root/minhacidade360-cnpj/2026-11-3993/` (CSV + `recorte.json`) e ensaio com a
  amostra em `auditoria/` (pasta 0700) — dados de empresas, nunca publicar em massa.

## 14. Empresa falida ou em liquidação fora do guia e retirada pelo importador (F1-06e) — 29/11/2026

Decisão do dono: "não faz sentido colocar no site 'falida', 'massa falida' ou 'em liquidação'" (29/11/2026). ADR 0014,
migração 0020.

- **Regra** (`packages/domain/src/winding-up.ts` + `mc.name_indicates_winding_up`): nome de exibição barra "massa
  falida", "falido/a", "falência", "liquidação (extra)judicial" e "em liquidação" colado à forma jurídica; a razão
  social barra também "em liquidação" sozinho. "Tudo em Liquidação" (promoção), "Recuperadora"/"Recuperação"
  (oficinas) e "em recuperação judicial" ficam. 19 casos de referência (`WINDING_UP_CASES`) testados no domínio e,
  com a mesma tabela, na função SQL (paridade).
- **Local:** `pnpm verify` ✔ — **641 testes** (31 novos: domínio 21, banco 8, ETL 2; API e tela ganharam casos em testes existentes).
- **PostgreSQL 16 real (VPS, `mc360-build:f17`, bancos temporários):** banco **199/199**, ETL **25/25**, API de
  revisão **9/9**.
- **Staging** (`mc360-api:f17`, `mc360-web:f11`, esquema **0020**): o saneamento da migração arquivou **2** candidatos
  pelo nome de exibição; a reimportação da MESMA edição autorizada (2026-11, 1.542 candidatos, todos "sem mudança")
  retirou **1** cujo termo só estava na razão social. Teixeira de Freitas: **1.542 candidatos** e **3 arquivados**, cada
  um com linha de histórico do "importador" (`nome_indica_encerramento`) e registro na auditoria. Quarentena
  inalterada (4.153). Nada aprovado nem publicado; cidade segue em preparação.
- **Verificador público:** 49/49 depois da troca das imagens.
- **Limites:** a frase nova do histórico ("A importação retirou o perfil da fila…") foi provada por teste de
  componente, não vista no navegador; empresa arquivada pelo importador que reabrir não volta sozinha (a moderação
  reabre).

## 15. E2E dos fluxos críticos (F1-T2) — 29/11/2026

`apps/e2e` (Playwright **1.61.1**, Chromium 1228): o navegador de verdade contra a **API local** (PostgreSQL+PostGIS em
memória, dados fictícios, `apps/api/dev/dev-local.ts`) e o **site em modo produção** (`next start` do build, CSP de
produção), em portas próprias (4362/3362). Sem rede externa e sem dado real. Rodar: `pnpm build` e
`pnpm --filter @mc360/e2e run e2e`; faz parte do `pnpm verify` (passo `e2e`, depois do `build`) e do CI.

| Arquivo | O que prova |
|---|---|
| `01-visitante` (desktop **e celular**, Pixel 7) | busca → perfil; estado vazio; mapa com a lista acessível; cidade em preparação e inexistente = 404 (página e API); `noindex` e faixa de "dados fictícios" fora de produção; sem JSON-LD fora de produção indexável; **todo `<script>` com o nonce da requisição e nonce diferente a cada requisição** |
| `02-posse` | cadastro → "Sou o dono" com PDF → a moderação (outra sessão) vê o documento e aprova → o novo responsável edita a descrição → o visitante vê na hora; correção sugerida e denúncia chegando às filas |
| `03-moderacao` | cidade em preparação: só as filas de candidatos e duplicidades; aprovar; **nome de empresa falida recusado** com a mensagem e arquivado; duplicidade decidida como "empresas diferentes"; cidade aberta: tirar um perfil do ar (404 na hora para o visitante) e devolver |
| `04-abertura` | administrador: 1º login obriga o **2º fator** (código TOTP calculado da chave na tela), códigos de recuperação; prévia → **abrir a cidade** (aprovado vai ao ar) → **tirar a cidade do ar** (404 de novo) |

- **Guarda em toda página:** violação de CSP ou erro de JavaScript na página reprova o teste.
- **Resultado:** 16/16 (11 desktop + 5 celular) em ~30 s depois da subida dos servidores (~1 min).
- Para ver a mudança na hora, o site do E2E roda com `MC_PUBLIC_REVALIDATE=0` (cache de dados das páginas públicas
  desligado só ali; padrão continua 30 s). Contas da API local em `apps/api/dev/contas-locais.ts` (agora com um
  administrador e um candidato "Massa Falida" na cidade em preparação).
- **Limites:** só Chromium (sem Firefox/Safari); o mapa é conferido pela lista acessível, não pelo desenho (WebGL); o
  e-mail do sistema não é exercitado (a API local não tem SMTP); leitor de tela e celular real continuam na F1-07d.

## 16. PWA (F1-07b) e métricas de uso sem dado pessoal (F1-07c) — 29/11/2026

ADR 0015; migração 0021. Regra do PRD: "cache de interface, não de estoque ou preço como se fossem atuais"; eventos
sem dado pessoal; métrica norte = contato iniciado, deduplicado, sem robôs; agregados por 12 meses.

- **PWA:** manifesto (`/manifest.webmanifest`) com ícones 192/512, maskable e `apple-touch-icon` (gerados dos SVG da
  marca com o Chromium do Playwright); service worker próprio (`/sw.js`, CSP estática, `no-cache`) que guarda só
  `/_next/static`, ícones, `/vendor` e a página `/offline`; navegação sempre pela rede. **E2E:** sem internet, a página
  da empresa abre "Sem internet no momento" — não a cópia do perfil — e volta ao normal com a rede.
- **Métricas:** `mc.analytics_daily` só com contadores (dia, cidade, empresa, métrica, detalhe); `POST /v1/eventos`
  (204 sempre; robôs, outro site, GPC/DNT e repetições do dia não contam; sal diário só em memória) e
  `GET /v1/cities/:cidade/numeros` (só a moderação). Contato iniciado inclui "traçar rota" (só com endereço e pin
  públicos). Expurgo de 12 meses no `records_purge` diário.
- **Testes:** banco 9 (não conta cidade fechada/teste, perfil fora do ar, canal não publicado, equipe, o próprio dono;
  rota; resumo só da moderação; tabela sem acesso do runtime; expurgo; desfazer), API 7 (filtro, dedupe com sal diário,
  204/400/401/404), tela 7 (envio respeita GPC/DNT, clique em contato, manifesto, aba Números com axe), E2E 3 (PWA
  ×2, métricas de ponta a ponta). `pnpm verify` ✔ — **664 testes + 19 E2E**.
- **No navegador** (build de produção local): a aba Números mostrou 1 visita (duas aberturas da cidade no mesmo dia =
  1), 1 perfil, 2 contatos (telefone e rota), sem erro de CSP. **Achado e corrigido:** no celular a tabela da aba
  alargava a página (46 px de rolagem lateral) porque o grid `.page` deixava o item crescer; `.page > * { min-width: 0 }`
  + tabelas com rolagem própria → 0 px (medido por `apps/e2e/scripts/print-numeros.mjs`).
- **PostgreSQL 16 real** (VPS, `mc360-build:f18`): banco **208/208**, ETL **25/25**, API **131/131** (suítes inteiras).
- **Staging** (`mc360-api:f18`, `mc360-web:f13`, esquema **0021**): verificador público **55/55** (6 conferências
  novas: manifesto, `sw.js` com CSP própria e `no-cache`, `/offline`, evento 400/204, resumo 401 anônimo). Pelo
  endereço público (Traefik): manifesto 200, `sw.js` com `no-cache` e CSP sem inline, evento 204. Tabela de métricas
  vazia (o staging não tem visitante de verdade; o evento do verificador e o do `curl` não contam).
- **Limites:** número subestimado de propósito (Safari antigo sem `Sec-Fetch-Site`, "não me acompanhe", sem
  JavaScript; reinício da API no meio do dia pode contar alguém duas vezes); estatística para o próprio anunciante é a
  F2-04; página de empresa não abre sem internet (regra do PRD).

## 17. Onboarding de empresas (F1-08): cadastrar minha empresa, Para empresas, link e QR code — 30/11/2026

PRD F1-08: "landing para anunciantes, tutorial, QR/link compartilhável e canais de suporte; perfil gratuito não depende
de pagamento". Decisão do dono (29/11/2026): **MEI só vai ao ar quando o próprio dono pedir** — até aqui não havia porta
para isso (a reivindicação só existia para perfil já publicado).

- **F1-08a — cadastrar minha empresa (migração 0022):** `mc.business_request` cria um pedido de posse do tipo
  `inclusao` com a empresa invisível (`em_revisao`, origem `comerciante`, sinal `cadastro_pelo_dono`, endereço
  **privado por padrão**); mesmos documentos cifrados, fila e decisão da reivindicação. Aprovar = posse **e** empresa
  aprovada (no ar já em cidade aberta; em preparação, na abertura). Rejeitar/cancelar = arquivada. CNPJ de candidato
  importado vira reivindicação dele; já no ar devolve o perfil; falida (ADR 0014), suprimido, outra cidade e "sem
  conteúdo" recusados. Vale também em cidade em preparação (onboarding antes de abrir); a fila de posse da API passou
  a resolver a cidade pela moderação (404 para quem não modera, em vez de 403).
- **F1-08b:** `/para-empresas` (como funciona em 5 passos, 8 perguntas frequentes, suporte), `/para-empresas/cadastrar`,
  link na página inicial e no rodapé; **"Divulgue seu perfil"** no editor do dono (link + QR code SVG para baixar);
  QR code no cadastro do 2º fator (pendência pequena da F1-05c). QR desenhado no navegador (`qrcode-generator` 1.4.4,
  MIT, sem dependências).
- **Testes:** banco 8 (inclusão, candidato→posse, já no ar, recusas, aprovar em preparação e em cidade aberta,
  rejeitar/cancelar arquiva, listagem com tipo, desfazer), API 5, tela 7 (formulário com axe, CNPJ inválido, envio com
  documento, já no guia, 429 de regra), E2E 3 (Para empresas → login; cadastro em preparação aprovado e ainda 404;
  cadastro em cidade aberta aprovado, perfil verificado no ar, endereço privado oculto, link e QR do dono).
  `pnpm verify` ✔ — **684 testes + 22 E2E**.
- **PostgreSQL 16 real** (VPS, `mc360-build:f19`): banco **216/216**, ETL **25/25**, API **136/136**.
- **Staging** (`mc360-api:f19`, `mc360-web:f14`, esquema **0022**): verificador público **58/58** (3 novas: `/para-empresas`,
  cidades que aceitam cadastro — Teixeira de Freitas entra, cidade de teste nunca —, cadastro exige conta). Prints da
  página no staging público: 0 px de rolagem lateral no computador e no celular.
- **Limites:** o staging tem o cadastro de contas FECHADO (`MC_REGISTRATION_OPEN=false`): só quem já tem conta consegue
  testar o cadastro de empresa lá; o canal de suporte por e-mail aparece só com `MC_SUPPORT_EMAIL` (decisão do dono); a
  duplicidade de uma empresa nova com um candidato de outro CNPJ não é procurada na hora (botão "Procurar duplicidades
  agora" da moderação).

## 18. Acessibilidade WCAG 2.2 AA — parte automatizada (F1-07d) — 30/11/2026

`apps/e2e/tests/08-acessibilidade.spec.ts` + `apps/e2e/support/a11y.ts` (axe-core 4.14.1 injetado pela ferramenta de
teste, regras WCAG 2.0/2.1/2.2 A e AA; nenhuma dependência nova de terceiros).

- **axe em todas as telas**, no computador **e no celular**: 12 páginas do visitante (inclusive busca vazia, mapa,
  offline e 404), 7 de conta/empresa (conta, pedidos, segurança, cadastrar empresa, reivindicar, corrigir, denunciar) e
  a moderação inteira (7 abas da cidade aberta, 3 da em preparação, cartão com "Aprovar…" aberto, editor com dados
  cadastrais): **0 violações**. O detector foi provado com falha plantada (imagem sem `alt`, texto de baixo contraste).
- **Além do axe:** "Pular para o conteúdo" é o 1º Tab e move o foco; foco visível (contorno ≥ 2 px) nos 25 primeiros
  elementos de 3 páginas e no **alto contraste do Windows**; busca e perguntas só com teclado; o mapa não prende o foco;
  título próprio por página; **reflow a 320 px** sem rolagem lateral (12 páginas + 3 abas da moderação); **contraste de
  componentes ≥ 3:1** (bordas de campo/botão e contorno do foco); **espaçamento de texto** do critério 1.4.12 e
  **texto a 200%** sem cortar; erro de login anunciado como alerta e campo inválido marcado e explicado;
  `autocomplete` nos campos de pessoa e de empresa.
- **Corrigido:** `autocomplete` no "Cadastrar minha empresa" (organização, endereço, bairro, CEP). O resto já passava —
  o site vinha sendo feito com `jsx-a11y` no lint e `vitest-axe` nos testes de tela.
- **Achado grave no caminho (corrigido): limite por IP da API × montagem de páginas.** A rodada longa do E2E
  mostrou "Cidade não encontrada" em páginas que existem: todas as chamadas do servidor do site saem do MESMO endereço
  interno e dividiam um único balde de 300 pedidos/min da API — com algum movimento (ou uma pessoa de propósito) o site
  inteiro mostraria erro. Agora o pedido interno (endereço privado, sem `X-Forwarded-For`) não entra no limite
  (`apps/api/src/internal.ts`, 4 testes); visitantes continuam limitados um a um (o Traefik sempre põe XFF; o repasse
  `/api/v1` do site também); e o site ganhou limite por visitante na borda (Traefik: 20 pedidos/s, folga 100).
- **Local:** `pnpm verify` ✔ — **688 testes + 41 E2E** (computador e celular).
- **PostgreSQL 16 real** (VPS, `mc360-build:f20`): banco **216/216**, ETL **25/25**, API **140/140**.
- **Staging** (`mc360-api:f20`, `mc360-web:f15`): verificador **58/58**; limite da borda conferido com rajada curta de
  `/healthz` pelo endereço público: 400 pedidos em 5,4 s → 206 aceitos (100 de folga + 20/s) e 194 recusados (429);
  3 s depois, página normal (200).
- **Falta (pessoa):** leitor de tela de verdade (NVDA/TalkBack), celular real e se a ordem de leitura faz sentido —
  roteiro de ~40 min em `docs/qa/wcag-roteiro-manual.md`, com a tabela do que cada verificação cobre.

## 19. OpenAPI 3.1 (F1-T1) — 30/11/2026

- `docs/api/openapi.json`: **62 rotas** (saúde, diretório público, métricas, conta e e-mail, posse e cadastro de empresa,
  perfil, correções/denúncias, moderação, revisão, duplicidades e abertura da cidade), segurança por cookie de sessão
  e `x-csrf-token`, erro padrão `{ error: { code, message, requestId } }`.
- **Mesma fonte da validação:** os esquemas de consulta e corpo são os objetos Zod que as rotas usam (exportados dos
  módulos, sem mudar comportamento) convertidos com o `z.toJSONSchema` do próprio Zod 4; respostas públicas pelos
  contratos de `packages/contracts`. Nenhuma dependência nova; custo R$ 0.
- **Não fica velho:** a API registra a lista das próprias rotas (`routeList`); `apps/api/test/openapi.test.ts` (4
  testes) reprova rota sem documentação, documentação sem rota, arquivo versionado desatualizado e estrutura inválida
  (parâmetros de caminho, referências, respostas). Gerar: `pnpm --filter @mc360/api run openapi`.
- **Limite:** respostas das rotas privadas estão descritas em texto (objeto JSON), não com esquema completo — os
  contratos delas vivem nos tipos da tela (`apps/web/src/lib`). Formalizar quando houver um consumidor externo.
