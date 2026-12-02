# F1C — Prontidão para o lançamento (Teixeira de Freitas)

**Data:** 02/12/2026 · **Ambiente medido:** staging público `minhacidade360.nutef.com` (`MC_ENV=staging`, `noindex`,
cadastro de contas fechado) · **Imagens:** API `mc360-api:f28`, guia `mc360-web:f19`, Explorer `mc360-explorer:x5`,
esquema **0026** · **PRD vigente:** v1.1 (`docs/prd/MinhaCidade360_PRD_v1.1.md`) · **Missão:** "MinhaCidade360 pronto
para lançamento" (dono, 01/12/2026), com orçamento adicional de R$ 0.

Legenda: ✅ comprovado (com evidência reproduzível) · 🟡 parcial · ⏳ depende de decisão ou ação do dono · ❌ não
atendido.

## 1. Recomendação

> **Atualização 02/12/2026, 12:05 — promovido a produção** (autorização do dono, decisão 1 da §13). Ordem seguida:
> cidade sintética tirada do ar (operação do sistema, motivo na trilha de auditoria) → `MC_ENV=production` na API e
> no guia (troca sem queda) → 3D sem cidade (`MC_EXPLORER_CIDADES` vazio). `noindex` mantido, cadastro de contas
> fechado, Teixeira de Freitas **em preparação** (404) e 0 perfis aprovados. Verificador em produção sem cidade aberta
> (`CITY=` vazio, `EXPECT_ENV=production`): **18/18**. Pela borda: home 200 sem o aviso de "fictícias",
> `X-Robots-Tag: noindex, nofollow`, `/cidade-sintetica` e `/teixeira-de-freitas` = 404, `/api/v1/cities` vazio.
> Contas: 1 (administrador, do dono). O item 2 abaixo está resolvido; os demais continuam valendo.

### NO-GO para o lançamento público hoje · GO condicionado para promover a produção e abrir um beta fechado

**Por que NO-GO para o público agora** (cada item é bloqueante sozinho):

1. **Nenhum perfil aprovado.** São 1.542 candidatos reais de Teixeira de Freitas, todos ainda sugestão. O gate de
   qualidade da 1A pede ≥ 500 perfis úteis **publicados**, 100 verificados e 10 categorias com ≥ 10, e nada é
   publicado sem uma pessoa conferir. A lista de lançamento está pronta (500, sendo 115 conferidos no CNES); falta a
   revisão humana (§8).
2. **O endereço é staging.** Toda página avisa "as empresas mostradas aqui são fictícias". Abrir uma cidade real aqui
   rotularia dado real como fictício, o que a missão proíbe. A promoção a produção é um passo do dono, já preparado e
   verificável (§12).
3. **Rascunhos jurídicos não aprovados:** termos de uso, política de privacidade, encarregado (DPO) e canal do
   titular (§11).
4. **Acessibilidade manual não feita:** o teste com leitor de tela e em celular real é do dono, e o roteiro está
   pronto (§5).
5. **Revisão de rede da VPS pendente**, compartilhada com os outros projetos. A proposta existe, fora deste
   repositório, e nada foi aplicado (§10).

**Por que GO condicionado para o passo seguinte:** a engenharia da 1A, da 1B e da 1C está pronta e verificada no
staging:

- 71 de 71 itens do verificador público;
- troca de imagem sem queda, provada com 0 falhas em 227 sondas;
- monitor com 99,7–100% de disponibilidade;
- backup externo funcionando e restaurado idêntico;
- lista de lançamento com 115 perfis verificados em fonte oficial;
- busca acertando 43 de 44 consultas no top 5.

Assim que o dono decidir os itens 1 a 4 da §13, o caminho é este:

1. promover o ambiente a produção (`noindex` mantido);
2. revisar e aprovar no mínimo 100 perfis da lista;
3. refazer as auditorias sobre os aprovados;
4. abrir Teixeira de Freitas em **beta fechado**: `noindex`, 20–30 convidados, 2 semanas.

O lançamento público com indexação vem só depois dos critérios do beta (§12).

## 2. Fase 1A — guia comercial (PRD v1.1)

| ID | Requisito | Estado | Evidência |
|---|---|---|---|
| F1-01 | Importação por cidade e categoria (idempotente, quarentena) | ✅ | Carga real do CNPJ (29/11): 1.545 candidatos, reexecução sem duplicar; falida/em liquidação fora (F1-06e) — `f1-evidencias.md` |
| F1-02 | Busca: 50 consultas, ≥ 85% com resultado relevante no top 5 | ✅ **43 de 44** na lista de lançamento (97,7%); **45 de 45** em todos os candidatos | `etapa2-enriquecimento.md` §6 (medido no banco do staging, a mesma pontuação da busca pública) |
| F1-03 | Mapa 2D sincronizado com a lista; aproximada identificada | ✅ | Pins da área visível, lista acessível, contorno do IBGE, mapa com ruas próprio; ponto aproximado nunca vira exato (§8) |
| F1-04 | Perfil, contato e rota externa | ✅ | Contato só público; origem e data visíveis; rota pelo endereço escrito quando o ponto é aproximado |
| F1-05 | Cadastro e reivindicação | ✅ | Prova cifrada, decisão da moderação; ninguém assume perfil só com o CNPJ (ADR 0010) |
| F1-06 | Painel, correções, denúncias, duplicidades, edição auditável, despublicação imediata | ✅ | ADRs 0011/0012; **aprovação com sugestões** (missão F1C) com histórico por campo |
| F1-07 | SEO, PWA, analytics sem dado pessoal, WCAG 2.2 AA | ✅ automatizado · ⏳ manual | Sitemap e canonical prontos (desligados até `MC_ALLOW_INDEXING=true`); axe sem violações em todas as telas; roteiro manual com o dono pendente |
| F1-08 | Página para anunciantes, tutorial, QR/link, suporte; perfil gratuito | ✅ · ⏳ e-mail de suporte | "Para empresas", "Cadastrar minha empresa", QR do perfil e do Explorer 3D; falta o dono definir `MC_SUPPORT_EMAIL` |

**Gate técnico da 1A:** ✅ E2E críticos verdes, sem defeito crítico de segurança ou privacidade aberto, mapa com
alternativa em lista, backup restaurável (inclusive a cópia do R2), medição ativa.

**Gate de qualidade da 1A:** ❌ **ainda não**. Depende só da revisão humana:

| Meta do PRD | Hoje | O que falta |
|---|---|---|
| ≥ 500 perfis úteis publicados | 0 publicados (500 prontos para revisão, com sugestões) | Revisão e aprovação pela moderação |
| 100 verificados por fonte confiável, com status distinto | **115 conferidos no CNES** na lista; o perfil aprovado mostra **"Conferido no CNES"** com o crédito da fonte (esquema 0026) | Aprovar ≥ 100 deles |
| 10 categorias com ≥ 10 perfis úteis | Lista: 10 categorias, a menor com 18 | Aprovar |
| Amostra de 100 com ≥ 90% dos campos essenciais corretos | Na lista (sugestões): atendimento 99%, categoria 97%, acentos 40/40, verificação 9/9 | **Refazer sobre os aprovados** (`infra/qa/amostra-auditoria.mjs … aprovados.txt`) |

## 3. Fase 1B — Explorer 3D

| ID | Estado | Nota |
|---|---|---|
| F1B-01 a F1B-07 | ✅ | `/explorar` em serviço próprio (`mc360x`), nenhum byte de Cesium nas páginas do guia, fork seletivo do God's Eye View com manifesto SHA-256, limite do IBGE e mapa-base próprio, camadas por categoria, voo e tour (com movimento reduzido), cartão integrado ao guia, link compartilhável validado |
| F1B-08 | ✅ automatizado · ⏳ manual | Versão leve (`?leve=1`, 0,05 MB, sem Cesium), aviso de lentidão, teclado, axe sem violações; leitor de tela com o dono |
| F1B-09 | 🟡 | Desktop e 4G típico dentro do orçamento; **4G lento: 10,8 s na 1ª visita** (orçamento de 6 s) e 1,1 s nas seguintes — exceção a decidir pelo dono (§7) |
| F1B-10 | ✅ | Meteorologia, Street Level e voz inventariados, não ativados |

**Gate 1B:** ✅ PoC aprovada (30/11), licença auditada, Playwright desktop e celular verdes, fallback comprovado,
nenhuma camada vetada, nenhuma requisição a terceiros (CSP só da própria origem). ⏳ A exceção de desempenho no 4G
lento e a titularidade do God's Eye View antes do uso comercial (§11) ficam com o dono.

## 4. Fase 1C — lançamento integrado e itens da missão

| ID / item da missão | Estado | Evidência |
|---|---|---|
| F1C-01 Abertura da cidade | ✅ engenharia · ⏳ dono | Ação única do administrador com 2º fator, prévia e relatório; dado real só aparece no Explorer depois de publicado no guia (E2E 09 e 10). Teixeira de Freitas segue **em preparação** |
| F1C-02 Explorer no ar com rollback independente | ✅ staging | `mc360x_explorer` (`x5`), CSP própria; rollback = `docker service rollback mc360x_explorer`, o guia não é afetado |
| F1C-03 Medição | ✅ | Esquema 0025: Explorer aberto, camada, voo até a empresa, clique para o perfil, sem dado pessoal; **comparativo guia × Explorer 3D** na aba Números |
| F1C-04 Comunicação | ✅ | QR e link da empresa **no Explorer 3D** no painel do dono; "Compartilhar esta empresa" no cartão do Explorer; aba **Divulgar** com o QR do guia e do Explorer da cidade; nada promete recurso indisponível |
| F1C-05 Operação | ✅ | `docs/runbooks/explorer.md`; Explorer no verificador público (6 checagens) |
| Explorer na home, no mapa e nos perfis | ✅ | Home (`/`) lista as cidades abertas, com "Abrir o guia" e "Ver em 3D"; página da cidade com "Ver a cidade em 3D"; "Ver no Explorer 3D" no mapa e no perfil. Só nas cidades em `MC_EXPLORER_CIDADES` |
| Onboarding do comerciante e beta | ✅ preparado · ⏳ dono | Kit do comerciante e roteiro do beta em `docs/runbooks/beta-e-lancamento.md` |
| Modo leve | ✅ | `?leve=1` e alternativa automática sem WebGL2 ou com GPU fraca (E2E 10) |
| Aprovação rápida de campos bem fundamentados, com auditoria individual | ✅ | A moderação marca quais sugestões entram junto com a aprovação. O valor vem do banco, nunca do navegador; o pin sugerido entra sempre como **aproximado**; sugestão desatualizada é recusada; há uma linha de histórico por campo, na mesma transação. **Nada é publicado automaticamente** |
| ANVISA e Cadastur | ✅ avaliados · não usados | `docs/licenses/fontes-de-dados.md` §4: sem download oficial utilizável sem termos claros; os 18 hotéis da lista podem ser conferidos à mão no Cadastur (opcional, dono) |
| Gate 1C | ⏳ | Gates da 1A (qualidade ❌) e 1B (exceção de desempenho ⏳) + aprovação expressa do dono para abrir a cidade |

## 5. Testes

| Tipo | Resultado (02/12/2026) |
|---|---|
| Unitários e integração (`pnpm verify`) | **789 testes** verdes (63 arquivos); lint, formato, tipos, build, smoke do bundle, varredura de segredos (repositório inteiro) e auditoria de licenças |
| E2E no navegador (Playwright, computador e celular, CSP de produção) | **62** verdes, 13 pulados (os pulados são por projeto: teste só de computador ou só de celular) |
| Banco e API em PostgreSQL 16 + PostGIS reais | No CI a cada envio e na VPS a cada esquema |
| Verificador público no staging | **71/71** (02/12, `EXPECT_ENV=staging`) |
| Troca de imagem sem queda | **0 falhas em 227 sondas** (página e API a cada 0,5 s) durante a troca forçada do guia e da API (02/12, 11:26–11:28) |
| Acessibilidade automatizada | axe sem violações em todas as telas (computador e celular), teclado, foco, reflow, texto a 200%, contraste |
| **Manuais pendentes (dono)** | Leitor de tela (NVDA/TalkBack) e celular real de entrada: `docs/qa/wcag-roteiro-manual.md` (≈ 30 min); conferir o Explorer num celular real em 4G |

## 6. Monitoramento da VPS

Monitor de 72 h de **01/12 09:27 a 04/12 09:27** (`/root/mc360-monitor/20261201-0927.csv`, amostra a cada 5 min). O
quadro abaixo é a parcial de **26 h (309 amostras)**; o resumo final entra em 04/12.

| Endereço | Disponibilidade | p50 | p95 | máx |
|---|---|---|---|---|
| Página da cidade | **100%** (309/309) | 76 ms | 214 ms | 495 ms |
| API: pins do mapa | **99,7%** (308/309) | 103 ms | 267 ms | 504 ms |
| Explorer | **100%** (309/309) | 32 ms | 49 ms | 132 ms |

- **A única falha (01/12 15:36, 502)** foi a troca de imagem da API sem `start-first`. Foi corrigida com
  `start-first` + rollback automático na API e no guia e provada sem queda (§5).
- **MinhaCidade360:** memória média de 319 MB (pico 359 MB, limites somados de 1,15 GB) e CPU média de 6,9%.
- **Swap da máquina:** 6,6–8,2 GB, mas fria: troca de páginas ≈ 0 e pressão de memória ≈ 0. Os contêineres do
  MinhaCidade360 usam 0 de swap, e quem ocupa a swap é serviço de outro projeto (não mexido).
- **CPU roubada pelo provedor (`%steal`):** média de 10,3%, pico de 47%. É limite da VPS compartilhada; o efeito
  aparece no p95, não na disponibilidade. Mitigação sem custo: manter os testes de carga curtos e com teto. Se o
  `%steal` crescer, a decisão é do dono (plano da VPS).

## 7. Desempenho do Explorer (`docs/qa/explorer/README.md`)

| Cenário | 1º quadro | Ruas visíveis | 2ª visita | Orçamento PRD |
|---|---|---|---|---|
| Desktop, GPU integrada | **1,1 s** | 2,3 s | 0,6 s | ≤ 3 s ✅ |
| Celular, 4G típico | **3,5 s** | 5,1 s | 0,8 s | ≤ 6 s ✅ |
| Celular, 4G lento (1,6 Mbit/s) | **10,8 s** | 12,3 s | **1,1 s** | ≤ 6 s ❌ só na 1ª visita |
| Versão leve | — | — | — | 0,05 MB transferidos |

JS da cena: 1,34 MB comprimidos (orçamento de 3 MB) ✅. Quadros por segundo no tour: 27–30 no desktop sem janela e
58–60 no celular emulado. Sem placa de vídeo, aparece o aviso de lentidão com o convite à versão leve.

## 8. Quantitativos, qualidade e precisão

**Teixeira de Freitas (02/12/2026):**

- **Candidatos e publicação:** 1.542 candidatos `importado` e 3 arquivados (falida ou em liquidação). **0 aprovados,
  0 publicados**; a cidade está em `preparacao`.
- **Lista de lançamento:** 500 perfis em 10 categorias.

| Categoria | Na lista | Conferidos no CNES |
|---|---:|---:|
| Farmácias e saúde | 151 | 115 |
| Alimentação | 97 | — |
| Oficinas e autopeças | 65 | — |
| Supermercados | 42 | — |
| Comércio geral | 39 | — |
| Beleza | 25 | — |
| Vestuário | 23 | — |
| Construção | 20 | — |
| Serviços domésticos e técnicos | 20 | — |
| Hospedagem | 18 | — |

- **Conferidos no CNES:** 119 no total, 115 deles na lista. Os 4 de fora são: 2 abaixo da nota mínima, 1 que só vende
  para empresas e 1 sem atendimento ao público. O conferido entra primeiro na lista e não ocupa o teto da categoria;
  por isso Farmácias e saúde cresceu.
- **Local sugerido na lista:**

  | Confiança | Perfis | Origem |
  |---|---:|---|
  | Alta | 123 | 115 coordenada oficial do CNES + 8 ponto do OSM |
  | Média | 302 | Rua + bairro |
  | Baixa | 75 | — |

**Qualidade (amostra de 100 da lista, 01/12):**

- atendimento ao público certo em 99;
- categoria certa em 97;
- 40 de 40 trocas de acento certas;
- 9 de 9 verificações oficiais conferem.

Os erros achados viraram regra (`etapa2-enriquecimento.md` §5). Re-executar sobre os **aprovados** antes do beta: os
scripts já aceitam o universo "aprovados".

**Precisão do pin sugerido** (contra a coordenada oficial do CNES, 117 empresas):

- mediana de **303 m**, 75% até 700 m e 90% até 1.732 m;
- 68% dentro do raio declarado.

Por isso o ponto aproximado **nunca é apresentado como exato**:

- a aprovação grava o pin sugerido sempre como "aproximado";
- o perfil avisa que o ponto pode não ser a porta;
- a rota usa o endereço escrito;
- o JSON-LD só leva coordenada exata;
- o mapa e o cartão do Explorer mostram a precisão.

Coberto por testes (`seo.test.ts`, `review.test.ts`, E2E 10).

## 9. Backup e recuperação

| Item | Evidência |
|---|---|
| Backup local cifrado diário (04:15) + retenção (04:30) | crontab da VPS; `docs/runbooks/backup-restauracao.md` |
| **Cópia externa no Cloudflare R2 (camada grátis)** | Ligada em 01/12; **1º envio automático em 02/12 04:15** (`mc360-20261202T071502Z.dump.enc`, 7,2 MB, envio 1 de 4 do dia; o bucket ocupa 0,01 GB) |
| Restauração | Da cópia **baixada do R2**: SHA-256 conferido e banco temporário idêntico à origem (01/12). Na VPS com o esquema 0024: 32 tabelas idênticas |
| Limites da cota grátis | Teto de 5 GB (bloqueia e avisa), alerta a 2 GB, máximo de 4 envios por dia, aviso pelo Telegram |
| **Lacuna** | O teto mede só o bucket, não a conta Cloudflare inteira (a cota é por conta) → alerta de uso no painel da Cloudflare (dono, R$ 0) |
| RPO / RTO | RPO 24 h (cópia diária fora da VPS) / RTO estimado < 1 h (stack + `pg_restore`; restauração medida em minutos) |
| Chave de criptografia | Com o dono, **fora da VPS e de qualquer pasta do Git** |

## 10. Segurança e repositório

- **Auditoria de segurança da Etapa 3** com três correções:
  - a API só confia na rede do próprio stack;
  - o `/api/v1` passa pelo site;
  - HSTS e `Permissions-Policy`.
- **Cabeçalhos:** CSP com nonce em todas as páginas; o Explorer com CSP própria; `noindex` em tudo.
- **Segredos:** em Docker secrets e em `/root/minhacidade360-segredos` (0600). A varredura do repositório inteiro está
  limpa.
- **Repositório `bugzoidTM/minhacidade360`:** é **PÚBLICO**. Foi pedido privado em 28/11/2026, mas nasceu público em
  29/11 (o evento de publicação tem o mesmo horário da criação).
  - O que está exposto: código, documentação e o histórico. Não há segredo, senha nem chave. As contas de teste do
    repositório não existem no staging, cuja única conta é a do dono.
  - O ID da conta Cloudflare do backup apareceu num runbook. Não é segredo (sem o token não abre nada) e foi removido
    do texto atual, mas continua no histórico.
  - Decisão do dono: tornar privado (o CI segue grátis com minutos limitados) ou manter público (§13).
  - Regra desde 02/12: **diagnóstico de segurança da VPS não entra neste repositório**.
- **Rede da VPS:** há uma revisão com proposta de baixo risco, guardada **fora deste repositório**, no El-OS. Nada
  foi aplicado, porque a VPS é compartilhada com outros projetos e a missão proíbe mexer neles sem autorização.

## 11. Pendências jurídicas e operacionais

Lista única em `docs/legal/pendencias-juridicas.md`:

| Pendência | Bloqueia |
|---|---|
| Termos de uso e política de privacidade (rascunhos prontos, falta aprovar e completar CNPJ, endereço e foro) | **Lançamento público** |
| Encarregado (DPO) e canal do titular | **Lançamento público** |
| País do datacenter da VPS (transferência internacional) | Lançamento, se fora do Brasil |
| Licença dos arquivos do CNPJ (CC BY-ND?) e LGPD do endereço de PJ | Recomendado antes do público (o uso foi decidido pelo dono em 29/11) |
| Termos dos dados abertos do Ministério da Saúde (CNES). O selo "Conferido no CNES" já cita a fonte | Recomendado antes do público |
| Atribuição ODbL do pin sugerido | Não |
| Titularidade do God's Eye View antes do uso comercial | Uso comercial |
| Marca MinhaCidade360 no INPI | Recomendado antes da divulgação |

**Operacionais:**

- e-mail de suporte (`MC_SUPPORT_EMAIL`);
- abrir o cadastro de contas junto com o beta;
- resumo final do monitor em 04/12;
- alerta de uso da conta Cloudflare.

## 12. Abrir e fechar a cidade, beta e lançamento

Procedimento completo em **`docs/runbooks/beta-e-lancamento.md`**. Resumo:

1. **Promover a produção** (mesmo endereço, R$ 0):
   - tirar a cidade sintética do ar pela interface;
   - `MC_ENV=production` no guia e na API, com troca sem queda;
   - `MC_EXPLORER_CIDADES` vazio;
   - verificador com `EXPECT_ENV=production`, que cobra a ausência do aviso de "fictícias" e de qualquer cidade de
     teste;
   - remover as contas de teste.

   O `noindex` continua.
2. **Abrir a cidade** (administrador com 2º fator): Moderação → Abertura da cidade → **Prévia** (o que vai ao ar e o
   que fica de fora, e por quê) → **Abrir** com motivo → relatório. Tudo fica na trilha de auditoria.
3. **Fechar a cidade:** "Tirar a cidade do ar" com motivo. A cidade e os perfis somem **na hora** (404; o Explorer
   mostra "cidade fechada") e nada é apagado.
   - Cache: páginas `no-store`; API pública com `max-age=10, stale-while-revalidate=20`, ou seja, no pior caso
     **30 s** num navegador que já tinha a resposta.
   - Os service workers não guardam dado de empresa (E2E 03 e 10).
4. **Beta fechado** (proposta), depois da promoção e de ≥ 100 aprovados:
   - Teixeira de Freitas aberta **com `noindex`**, 20–30 convidados pela aba Divulgar, durante 2 semanas;
   - medir pela aba Números: contato iniciado, guia × 3D, busca sem resultado, posses, correções e denúncias;
   - critério para lançar:
     - nenhum dado grave denunciado sem resolução;
     - ≥ 10 posses decididas;
     - busca sem resultado < 30%;
     - disponibilidade ≥ 99,5%.
5. **Lançamento público:**
   - critérios do beta atendidos;
   - domínio definitivo e marca decididos;
   - textos jurídicos aprovados;
   - só então `MC_ALLOW_INDEXING=true`, com o verificador e `EXPECT_INDEXABLE=true`.

## 13. Decisões do dono (lista única)

Em ordem; as quatro primeiras destravam o beta.

| # | Decisão | Recomendação da engenharia |
|---|---|---|
| 1 | ✅ **Promover o staging a produção** — **feito em 02/12/2026** (autorizado pelo dono; ver a atualização na §1) | — |
| 2 | **Revisar e aprovar ≥ 100 perfis** da lista de lançamento (Moderação → Candidatos → "Por prioridade") | Começar pelos 115 conferidos no CNES (marcar o pin quando der) e completar as 10 categorias |
| 3 | **Aprovar os rascunhos jurídicos** (termos, privacidade, DPO, canal do titular) e confirmar o país do datacenter | Necessário antes do público; para o beta fechado, no mínimo a política de privacidade |
| 4 | **Abrir Teixeira de Freitas em beta fechado** (`noindex`, 20–30 convidados, 2 semanas) | Depois de 1–3 e da auditoria refeita sobre os aprovados |
| 5 | **E-mail de suporte** (`MC_SUPPORT_EMAIL`) e **abrir o cadastro de contas** junto com o beta | Caixa nova no e-mail próprio da Nutef (R$ 0) |
| 6 | **Teste manual de acessibilidade** (leitor de tela e celular real, ≈ 30 min, com a engenharia) | Antes do beta |
| 7 | **Desempenho do Explorer no 4G lento** (10,8 s na 1ª visita) | Aceitar a exceção: a versão leve e o guia 2D estão sempre a um toque, e da 2ª visita em diante leva 1,1 s |
| 8 | **Repositório espelho público:** tornar privado ou manter público | Tornar privado (foi o pedido de 28/11); o CI cabe nos minutos grátis |
| 9 | **Revisão de rede da VPS** (proposta no El-OS, afeta todos os projetos) | Aplicar o item de menor risco já; o resto depois de conferir os acessos |
| 10 | **Alerta de uso no painel da Cloudflare** (cota grátis do R2 é por conta) | Ligar (R$ 0, ≈ 5 min) |
| 11 | **Marca no INPI** e domínio definitivo | Consultar antes de divulgar |
| 12 | **Titularidade do God's Eye View** antes de uso comercial do Explorer | Confirmar com o autor e a empresa antes da Fase 2 |
| 13 | (Opcional) Conferir à mão os 18 hotéis no Cadastur | Melhora a hospedagem na lista; o Cadastur não tem download utilizável |

## 14. O que esta missão NÃO fez (de propósito)

- Nenhum dado publicado.
- Nenhuma cidade aberta.
- `noindex` mantido.
- Nenhum serviço pago e nenhum gasto (R$ 0).
- Nada iniciado das Fases 2 a 7.
- Nenhum serviço de outro projeto, nem firewall ou SSH, modificado.
- Nenhum dado fictício apresentado como real.
- God's Eye View preservado (fork seletivo intacto, manifesto conferido no `verify`).
