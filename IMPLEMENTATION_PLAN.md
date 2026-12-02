# MinhaCidade360 — Plano de Implementação

> Fonte de requisitos **vigente**: [`docs/prd/MinhaCidade360_PRD_v1.1.md`](docs/prd/MinhaCidade360_PRD_v1.1.md)
> (SHA-256 `d36c08c9a93ccf82705b648098d67b7f3c75955f43ce0eb0a554ec01488469a8`, aprovada pelo dono em 30/11/2026: Fase 1
> dividida em 1A guia, 1B Explorer 3D e 1C lançamento integrado). A v1.0 (28/11/2026) fica só como **histórico**.
> Prontidão para o lançamento: [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md).
> Acompanhamento vivo: [`STATUS.md`](STATUS.md) · Backlog: [`docs/backlog/BACKLOG.md`](docs/backlog/BACKLOG.md) ·
> Aceite: [`docs/qa/matriz-de-aceite.md`](docs/qa/matriz-de-aceite.md) · ADRs: [`docs/adr/`](docs/adr/).
>
> Este plano é **dono do "como"**. O PRD é dono do "o quê". Se divergirem, vale o PRD e abre-se uma ADR.

## 1. Regras de execução (inegociáveis)

1. **Fases autorizadas: 0 (aprovada em 28/11/2026) e 1 — 1A, 1B e 1C** (1B aprovada em 30/11; missão de lançamento da 1C em 01/12/2026). **Fases 2 a 7 não começam** sem aprovação expressa e sem o gate 1C. Nenhuma fase avança sem cumprir os requisitos obrigatórios e o gate da anterior. **Abrir uma cidade ao público e remover o `noindex` exigem pedido expresso do dono.**
2. **Nada fictício operando como real.** Tela, botão ou integração que não funciona fica desativada (feature flag) ou rotulada como protótipo. Dados sintéticos são sempre identificáveis (`sintetico`, CNPJ `ZZ…`, nome "(fictícia)").
3. **Sem custo, publicação ou produção sem autorização.** Exige OK expresso: deploy em produção, contratação de qualquer serviço pago (orçamento vigente: **R$ 0**), importação em massa além da autorizada, domínio/DNS, mudança em serviço de outro projeto da VPS (firewall, SSH). Já autorizados: staging público (29/11), carga do CNPJ **só como candidatos** (29/11), backup no R2 grátis (01/12). **O espelho `bugzoidTM/minhacidade360` é público** (desde a criação): diagnóstico de segurança da VPS nunca entra neste diretório.
4. **Ciclo por entrega:** implementar → testar → auditar → corrigir → retestar, com evidência registrada em `docs/qa/` (o que foi rodado, resultado, o que NÃO foi coberto).
5. **Segurança e privacidade primeiro:** segredos fora do Git (`scripts/check-secrets.mjs` no CI), minimização de dados, RLS no banco, privilégio mínimo.
6. **Documentação viva:** ADR para toda decisão de arquitetura; `STATUS.md` atualizado a cada marco.

## 2. Análise da arquitetura proposta no PRD

| Camada | Proposta do PRD | Decisão | Por quê / ADR |
|---|---|---|---|
| Repositório | Monorepo | **pnpm workspaces**, TypeScript estrito, pacotes "just-in-time" (exportam `src/*.ts`) | Sem etapa de build entre pacotes; estrutura do PRD §10 mantida. ADR 0001 |
| Frontend | Next.js + TS, SSR/ISR, PWA | **Next.js 16 + React 19**, CSS com *design tokens* (sem framework CSS), SSR para páginas públicas | SEO e LCP (meta p75 ≤ 2,5 s); menos dependências. ADR 0001 |
| Backend | Monólito modular (NestJS ou equivalente), REST + OpenAPI | **Fastify 5 + Zod** (equivalente), módulos por domínio, contratos em `packages/contracts` | Mais leve que NestJS, sem decorators; validação e tipos de uma só fonte. OpenAPI entra com os primeiros endpoints de negócio (F1) — hoje seria enfeite. ADR 0001 |
| Dados | PostgreSQL/PostGIS, GIST, trigram | **PostgreSQL 16 + PostGIS 3.5**, migrações SQL puras, **RLS em todas as tabelas** como 2ª camada de autorização | Isolamento por cidade é requisito de produto, não filtro de tela. ADR 0002 |
| Testes de banco | — | **PGlite + PostGIS (WASM)** local sem Docker; **mesma suíte** contra PostgreSQL real no CI (`TEST_DATABASE_URL`) | Este PC não tem Docker/Postgres. PGlite ≠ produção: nada é "aprovado" só por ele. ADR 0002 |
| Autenticação | Supabase Auth ou equivalente + MFA admin | **Pendente (ADR 0004, Proposta)**. O esquema é agnóstico (`users.external_subject`); RLS lê `mc.user_id`/`mc.mfa` da sessão | A VPS já tem uma stack Supabase compartilhada; acoplar produto novo a ela é decisão do dono |
| Cache/filas | Redis + BullMQ | **Adiado**: não entra até haver trabalho assíncrono medido (ETL roda como CLI/worker; filas no F1-01 se necessário) | YAGNI; menos peças na VPS |
| Mapas 2D | MapLibre + OSM/PMTiles | **MapLibre GL JS** (BSD-3). Sem mapa-base de terceiros por padrão; PMTiles próprio é o alvo (ADR 0003, **aguarda decisão do dono**) | `tile.openstreetmap.org` é proibido em operação; OpenFreeMap sem SLA e com termos não lidos |
| Mapas 3D | CesiumJS + God's Eye View | **Explorer 3D na Fase 1B** (ADR 0016, aprovada 30/11/2026; substituiu a 0005): fork seletivo do GEV, sem serviço pago; ver §4 | Celular de entrada em rede lenta; titularidade do GEV antes do uso comercial |
| Mídia | MinIO | MinIO **já existente** na VPS (bucket/credencial dedicados) — F1 | Reuso de infra |
| IA | Provedores plugáveis | **Fora da Fase 0/1** (F3) | PRD: "IA não inventa negócios, preços, avaliações" |
| Automação | n8n em rede privada | **Fora do caminho crítico**; regra de domínio fica no backend | PRD §5.2 |
| Pagamentos | Woovi ou outro | **F2**; adaptador + sandbox | Fora do escopo agora |
| Infra | Docker Compose + Traefik | **Compose local; stack Swarm para staging** seguindo o padrão da VPS (Traefik v2.11, rede `Nutef`) | `06-operacoes/vps-inventario.md` |

**Ajustes ao PRD descobertos na análise (viram ADR/risco):**

- **CNPJ alfanumérico:** desde julho/2026 novos CNPJ podem ter letras. O validador (`packages/domain/src/cnpj.ts`) já suporta; o PRD só fala em "CNPJ".
- **Licença dos dados da Receita:** a página oficial declara **CC BY-ND 3.0** (sem derivações) para o conteúdo do site; **não foi confirmado** que isso cobre os arquivos de dados, nem como afetaria um produto derivado. **Parecer jurídico obrigatório antes da 1ª carga real** (risco R3).
- **MEI/empresário individual:** razão social = nome da pessoa + CPF de 11 dígitos; endereço frequentemente residencial. Política de publicação própria (`packages/domain/src/publication.ts`).
- **Código de município da Receita ≠ IBGE:** o ETL só filtra pelo código da Receita, lido da tabela oficial na 1ª carga (nunca presumido).
- **Cobertura do OSM é insuficiente como base:** no retângulo de Teixeira de Freitas, em 28/11/2026, o OSM tem ~2,9 mil prédios, 74 lojas (`shop`) e 31 escritórios (`office`). A meta de 500 perfis úteis depende do CNPJ + reivindicação.

## 3. Dependências entre fases

```
F0 Fundação ──gate──► F1 Guia piloto ──gate──► F2 Monetização ──gate──► F3 Demanda ──► F4 Imersão
   │                      │                                                              │
   │ (decisões do dono)   └─ exige: licença+privacidade dos dados aprovadas,             └─► F5 Região ──► F6 Nacional ──► F7
   │                         fornecedor de mapas autorizado, staging aprovado
   └─ F0-06 (3D) é spike: NÃO bloqueia o MVP 2D
```

Dependências técnicas internas: `domain` ← `contracts`, `db`, `etl` ← `api`, `web` · `ui` ← `web` · migrações ← seeds ← testes de isolamento ← API (F1).

## 4. Reaproveitamento de código — God's Eye View (análise de 28/11/2026)

Fontes lidas: README, LICENSE, DATA_SOURCES.md, package.json, .env.example, compose.yaml e site/brand (relatório completo em [`docs/licenses/gods-eye-view.md`](docs/licenses/gods-eye-view.md)). **Nenhum código foi baixado nem executado.**

| Tema | Achado | Consequência |
|---|---|---|
| Licença do código | **MIT**, "Copyright (c) 2026 Bilawal Sidhu"; o rodapé do site diz "© Halfpixel, Inc."; marca "God's Eye View™" é de Metaversity LLC | Reuso permitido **preservando os avisos**; titularidade ambígua → revisão antes de uso comercial; **nome/logo não podem ser usados** |
| Dados | MIT cobre só o código. Há fontes **não comerciais** (CC BY-NC/NC-SA: TeleGeography, Bhote Koshi, iNaturalist padrão, GhostMaps), Google News RSS (uso pessoal), feeds sem licença publicada | Nenhum dado do repositório entra no produto |
| Stack | **Vue 3 + Pinia + Vite + Cesium 1.124 + servidor Node próprio**; Node ≥ 24.14; sem MapLibre, sem React | Incompatível com nosso Next/React/MapLibre: reuso seria uma "ilha" Vue. **Não copiar componentes** |
| Escopo | 18 arquivos de teste, 5,8 mil commits, dezenas de camadas (voo, navio, satélite, CCTV, ALPR, conflitos, voz via OpenAI…) | Superfície enorme e fora do propósito; camadas de vigilância (ALPR, câmeras, rastreio) são **vetadas** pelo PRD |
| Chaves | `CESIUM_ION_TOKEN`, `GOOGLE_MAPS_API_KEY`, `MAPILLARY_CLIENT_TOKEN` vão ao bundle do navegador "por design" | Padrão **não adotado**; chaves de terceiros ficam no servidor |
| Terceiros 3D | Google Photorealistic 3D Tiles: sem cache/offline, atribuição, cobrança; **cobertura em Teixeira de Freitas não verificada** (página de cobertura do Google retornou 404). Cesium ion "Community" = uso pessoal/não comercial; Commercial a partir de US$ 149/mês | 3D fotorrealista **não** é viável a custo zero; ADR 0005 |

**Decisão de 28/11 (substituída):** reaproveitar ideias, não código.

**Decisão vigente (ADR 0016, aprovada pelo dono em 30/11/2026):** depois de executar e auditar o original, o
**MinhaCidade360 Explorer** (`apps/explorer`, Vue + Vite + CesiumJS) reaproveita **código** do GEV por fork seletivo
(42 arquivos sem alteração: visualizador e céu, diretor de câmera, protocolo do link compacto), com manifesto SHA-256,
vetos de vigilância e só `cesium` como dependência. Lê a mesma API pública do 2D; mapa-base = recorte próprio
processado no aparelho; sem Google, Cesium ion ou Esri. Inventário e licenças: `docs/poc/explorer-gev-levantamento.md`.

**Outros reaproveitamentos do El-OS (padrões, não cópia cega):** TOTP do Reduto (`lib/auth/totp.ts`) para MFA de admin; convenções Swarm/Traefik de `06-operacoes/vps-inventario.md`; práticas anti-CRLF de scripts `.sh` (memória "scripts-shell-vps-crlf").

## 5. Riscos e mitigação

| # | Risco | Prob. | Impacto | Mitigação | Estado |
|---|---|---|---|---|---|
| R1 | Cadastro desatualizado/residencial publicado | Alta | Alto (LGPD) | Política de publicação campo a campo, quarentena de MEI/EI, endereço de MEI nunca publicado, auditoria por amostra, supressão | Implementado + testado (ETL/domínio); amostra **real** pendente |
| R2 | Pouca adesão de comerciantes | Média | Alto | Perfil gratuito, reivindicação simples, métricas de contato (F2) | Em aberto (negócio) |
| R3 | **Licença dos dados CNPJ (CC BY-ND?) e uso derivado** | Média | Alto | Parecer jurídico antes da carga real; ETL gera *candidatos* e preserva proveniência por campo | **Aberto — bloqueia carga real** |
| R4 | Dependência/custo de API de mapa | Média | Médio | Adaptadores, PMTiles próprio, sem Google/Cesium obrigatórios | ADR 0003 aguarda decisão |
| R5 | Cobertura 3D inexistente/cara; celular fraco | Alta | Médio | Explorer sem serviço pago (recorte próprio), modo leve e aviso de lentidão; 2D do guia é o caminho completo | ADR 0016; F1B-09 medida |
| R6 | Conflito de recursos na VPS compartilhada (8 vCPU/32 GB, 57 serviços) | Média | Alto | Limites de CPU/memória, ETL fora do pico, stack isolada, sem Kubernetes | Compose com limites pronto; **medição real exige staging autorizado** |
| R7 | Isolamento entre cidades falhar | Baixa | Crítico | RLS em todas as tabelas, testes de matriz, paridade TS↔SQL, mutações injetadas | **Provado nos testes** (§ evidências) |
| R8 | Fraude de perfil/lead/cupom | Média | Médio | Reivindicação com prova + moderação, auditoria imutável | Auditoria pronta; fluxo no F1-05 |
| R9 | Ferramental ainda não compatível (TS 7 × typescript-eslint; ESLint 10 × jsx-a11y) | Alta | Baixo | Versões fixadas e registradas (ADR 0001); revisar a cada fase | Mitigado |
| R10 | PGlite diferir do PostgreSQL real | Média | Médio | Mesma suíte no CI com `postgis/postgis`; staging obrigatório antes do gate | CI configurado; **ainda não executado em PG real** |
| R11 | Disco do PC de desenvolvimento (D: ~4,5 GB livres) | Alta | Médio | Sem Docker local, PGlite, dependências enxutas, dados reais fora do disco local (streaming) | Monitorado |
| R12 | Marca/domínio/INPI indisponíveis | Média | Alto | Verificação antes de qualquer lançamento comercial | **Pendência do dono** |

## 6. Estrutura do repositório

```
05-projetos/minhacidade360/
├─ apps/
│  ├─ api/          Fastify (saúde/prontidão na F0; domínio na F1)
│  └─ web/          Next.js (protótipo F0-03 + PoC de mapa F0-06; páginas públicas na F1)
│  (apps/worker/    entra na F1-01 quando houver job recorrente; o ETL roda como CLI hoje)
├─ packages/
│  ├─ domain/       regras puras: CNPJ, slug, PII, geo, cidade, RBAC, estados, publicação, taxonomia
│  ├─ contracts/    schemas Zod compartilhados (config, saúde)
│  ├─ db/           migrações SQL + runner + sessão RLS + seeds + testes de isolamento
│  ├─ etl/          pipeline do CNPJ (streaming), quarentena, proveniência, gerador sintético
│  └─ ui/           tokens CSS e componentes acessíveis
├─ infra/           compose local, stack de staging (Swarm/Traefik), Dockerfiles, backup/restauração, sonda
├─ scripts/         check-secrets, check-licenses, verify (portão local = CI)
├─ docs/            prd/ adr/ backlog/ licenses/ privacy/ runbooks/ qa/ poc/ architecture/
├─ data/ibge/       limite oficial do município (2931350) + metadados — versionado com checksum
└─ tests/           tooling (scripts) · e2e (F1)
```

Convenções: slugs estáveis e IDs imutáveis; `city_id` em toda tabela de negócio; dinheiro em centavos; UTC no banco e fuso por cidade na exibição; WGS84.

## 7. Ambientes e infraestrutura

| Ambiente | Onde | Banco | Segredos | Quem publica |
|---|---|---|---|---|
| `local` | PC do dev | PGlite (testes) ou PostGIS via `infra/compose/docker-compose.local.yml` se houver Docker | `.env` (ignorado pelo Git) | dev |
| `test` / CI | GitHub Actions (quando o repositório existir) | `postgis/postgis` como *service* + PGlite | *secrets* do CI | CI |
| `staging` | VPS Nutef — **stack isolada** `mc360-staging` (Traefik + Swarm) | PostGIS dedicado (imagem `postgis/postgis`), sem reuso do Postgres de outros produtos | Docker secrets | **somente com autorização expressa** |
| `production` | VPS Nutef — **após o gate da F1 e aprovação** | idem, com backup externo criptografado | Docker secrets/cofre | **somente com autorização expressa** |

Papéis de banco: `mc_migrator` (dono do esquema; só migrações), `mc_app` (API; RLS), `mc_worker` (ETL/jobs; só toca cadastro não publicado); nenhum é superusuário/`BYPASSRLS` e a API **recusa subir** se conectar como um deles (verificação no `/readyz`).

## 8. Estratégia de qualidade (ciclo obrigatório)

- **Portão local = portão do CI:** `pnpm verify` roda lint → formatação → typecheck → testes → build → varredura de segredos → licenças.
- **Camadas de teste:** unidade (domínio) · integração de banco (migrações, constraints, RLS, paridade) · propriedades/dados sintéticos (ETL) · acessibilidade automatizada (axe) · fumaça do build e navegação no navegador integrado.
- **Prova contra teste vácuo:** *mutações* injetadas nas migrações (vazamento entre cidades, RLS removido, publicação em cidade de teste, worker publicando) — a suíte **precisa quebrar** (resultado em `docs/qa/f0-evidencias.md`).
- **Auditorias:** segredos, licenças de dependências, `pnpm audit`, revisão de código e segurança antes de cada gate.
- **Honestidade das evidências:** cada item da matriz de aceite marca *comprovado*, *comprovado só em PGlite*, *parcial* ou *pendente de autorização/decisão*.

## 9. Fase 0 — escopo e critérios

Itens F0-01…F0-06 do PRD, com o estado em [`STATUS.md`](STATUS.md) e a prova em [`docs/qa/matriz-de-aceite.md`](docs/qa/matriz-de-aceite.md). **Gate F0 (PRD):** arquitetura aprovada · dados de amostra auditados · fornecedor de mapas autorizado · ambientes e restauração funcionando · sem importação em massa nem publicação antes de revisão de privacidade e licença.

**O que a Fase 0 NÃO consegue concluir sozinha** (depende do dono): staging na VPS, amostra real de 100 registros, fornecedor de mapas, domínio/marca, parecer jurídico das licenças.

## 10. Fases seguintes (resumo; detalhe no backlog)

| Fase | Entrada | Saída (gate) |
|---|---|---|
| **F1A Guia piloto** (PRD v1.1) | F0 aprovada + licença/privacidade dos dados + mapas + staging | ≥ 500 perfis úteis, 100 verificados, 10 categorias × 10 perfis, amostra de 100 ≥ 90% correta, E2E críticos, backup restaurável, medição ativa |
| **F1B Explorer 3D** | ADR 0016 aprovada | PoC aprovada, licença auditada, E2E desktop/celular, fallback, sem camada vetada nem terceiro, orçamento F1B-09 |
| **F1C Lançamento integrado** | Gates 1A e 1B | `/explorar` em produção com rollback independente, métricas, runbook, **aprovação expressa do dono para abrir a cidade** |
| F2 Monetização | Gate F1 | Cobrança real aprovada; 20 pagantes, 10 com uso recorrente |
| F3 Demanda | Gate F2 | 30 empresas com catálogo; IA passa em 50 testes adversariais |
| F4 Imersão avançada | Gate F3 | 3D fotorrealista só com orçamento; camadas da F1B-10; 10 campanhas |
| F5–F7 | Gates do PRD | Expansão por evidência (retenção ≥ 70%, margem positiva) |

## 11. Decisões do dono

**Lista única vigente:** [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md) §13 (cada item com
recomendação padrão; registro no El-OS em `10-inbox/pendencias/minhacidade360--*.md`).

Histórico das decisões da F0 (todas resolvidas):

1. ✅ Arquitetura da F0 aprovada e Fase 1 liberada (28/11/2026).
2. 🟡 Parecer jurídico: ODbL do mapa-base aceita na leitura "A" (29/11); CNPJ usado com atribuição, MEI só pelo próprio dono (29/11); o restante segue em `docs/legal/pendencias-juridicas.md`.
3. ✅ Base do CNPJ: carga real **como candidatos** autorizada (29/11/2026).
4. ✅ Mapa-base: PMTiles próprio (28/11/2026).
5. ✅ Autenticação: biblioteca dentro da API sobre o nosso Postgres (28/11/2026).
6. ✅ Staging na VPS: teste interno (28/11) e staging público em `minhacidade360.nutef.com` (29/11/2026).
7. 🟡 Nome e domínio decididos (MinhaCidade360, `minhacidade360.nutef.com`, 29/11); **marca no INPI pendente**; repositório remoto criado em 28/11 — pedido como privado, **nasceu público** (ver `STATUS.md`).
8. ✅ Orçamento: R$ 0 (29/11/2026; reafirmado na missão de lançamento).

## 12. Governança do harness

Branch por tarefa; commits pequenos em português; `STATUS.md` e matriz de aceite atualizados a cada marco; nenhum *deploy* além de staging e só com autorização; sessão registrada no El-OS (`00-core/sessoes/`, deltas, pendências e decisões).
