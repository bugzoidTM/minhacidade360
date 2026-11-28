# Evidências da Fase 0 (ciclo implementar → testar → auditar → corrigir → retestar)

Ambiente: Windows 11, Node 26.1.0, pnpm 10.4.1, **sem Docker e sem PostgreSQL local**; data 28/11/2026.
Reproduzir tudo: `pnpm install --frozen-lockfile && pnpm verify` (≈ 2 min).

## 1. Portão `pnpm verify`

| Passo | Resultado |
|---|---|
| lint (ESLint 9 + typescript-eslint + jsx-a11y) | ✔ |
| formato (Prettier) | ✔ |
| typecheck (7 pacotes TypeScript) | ✔ |
| testes (Vitest 5) | ✔ **234/234** |
| build (Next 16 e bundle da API/CLI) | ✔ |
| smoke do bundle de produção (API + CLI de migração) | ✔ 10/10 |
| segredos | ✔ nenhum em 130+ arquivos |
| licenças | ✔ produção 149 pacotes · desenvolvimento 389 |
| `pnpm audit` (produção e dev) | ✔ nenhuma vulnerabilidade conhecida |

## 2. Testes por pacote

| Pacote | Testes | O que cobre |
|---|---|---|
| `packages/domain` | 53 | CNPJ (inclui alfanumérico oficial `12ABC34501DE35`), slug, CPF/PII, geo (limite oficial do IBGE), cidade/IBGE, RBAC, estados, política de publicação, texto |
| `packages/db` | 87 | migrações (up/down/idempotência/drift/ciclo), seeds, constraints, guardas, **isolamento (RLS)**, **paridade SQL↔TS**, auditoria, backup/restauração, adaptador `pg` por rede |
| `packages/etl` | 14 | acerto por registro, privacidade (CPF/e-mail/telefone), ISO-8859-1, município, determinismo, filiais, duplicidade, supressão, streaming |
| `packages/contracts` | 2 | contratos de saúde/erro/config de cidade |
| `apps/api` | 12 | `/healthz`, `/readyz` (papel inseguro ⇒ 503), borda HTTP, rate limit, erros sem vazamento, config sem segredo |
| `apps/web` | 15 | dados fictícios (pins dentro do limite), busca tolerante, flags, estados |
| `packages/ui` | 31 | componentes, **axe**, 20 pares de contraste WCAG |
| `tests/tooling` | 20 | segredos, licenças, scripts de infra (`bash -n`, LF), YAML da infra, sonda |

## 3. Provas contra testes vácuos (mutação)

Defeitos injetados **em cópias** das migrações; a suíte de banco **precisa quebrar**:

| Mutação | Testes que falharam |
|---|---|
| M1 — moderador enxerga outra cidade (`mc.can` ignora a cidade) | **7** |
| M2 — RLS desligada em `businesses` | **20** |
| M3 — publicar em cidade de teste (guarda removida) | **3** |
| M4 — worker pode publicar (política afrouxada) | **1** (o teste dedicado "só o RLS impede o worker") |

Os testes de paridade e de transição exigem igualdade em **todas** as combinações (não há amostragem).

## 4. Achados do ciclo de auditoria e correções

| # | Achado | Como foi achado | Correção |
|---|---|---|---|
| 1 | Guarda de colunas restritas bloqueava o superusuário (`pg_has_role` é verdadeiro para superusuário) | Falha no teste de fixtures | Guarda só vale a papéis de runtime não-superusuário |
| 2 | Regex de e-mail engolia pontuação | Teste de unidade | Regex restrito |
| 3 | `sharp` (LGPL-3.0) entrava em produção via Next | Auditoria de licenças | Excluído (`ignoredOptionalDependencies`) |
| 4 | pnpm 10.4 não lê `onlyBuiltDependencies` do `pnpm-workspace.yaml` | Reinstalação ainda trazia `sharp` | Config movida para `package.json > pnpm` |
| 5 | Hierarquia de títulos h1→h3 | axe | Composição corrigida (h2 de seção) |
| 6 | Worker do MapLibre 6 não carregava sob Turbopack | Navegador integrado | Worker servido da nossa origem + `setWorkerUrl` |
| 7 | Contêiner do mapa com altura 0 (CSS do MapLibre vencia o meu) | Inspeção de DOM | Especificidade do seletor |
| 8 | `runInSession` interpolava papel sem validar; `userId` sem validação | Autoauditoria | Validação em tempo de execução + 3 casos de injeção testados |
| 9 | Traefik roteava `/api` sem remover o prefixo e exporia `/readyz` | Revisão da stack | Só `/api/v1/*` público, com `stripprefix` (teste) |
| 10 | Deadlock: `spawnSync` bloqueava o processo que hospedava o servidor de teste (2×) | Teste travou | `spawn` assíncrono |
| 11 | Cores de selos fora dos tokens (sem teste de contraste) | Revisão do CSS | Viraram tokens e entram no teste |
| 12 | Runbook mandava `docker run` numa rede *overlay* de stack | Revisão | Serviço Swarm de execução única |
| 13 | Dono da empresa podia trocar o `slug` (URL estável; só mudança autorizada com 301) | Revisão das políticas | `slug` entra nas colunas restritas à moderação + teste |
| 14 | `stack.staging.yml` com **YAML inválido** (`: ` dentro de escalar sem aspas) | `prettier --check` | Mensagem reescrita + teste de sintaxe de todos os YAML da infra |

Pendência conhecida (não corrigida de propósito): o dono da empresa **pode renomear** (`name`); passará por moderação
na F1-06/F2-03 ("mudanças sensíveis entram em moderação", PRD).

## 5. Medidas

| Item | Valor |
|---|---|
| ETL (parse + pipeline) | **~10,4 mil linhas/s** (60 mil linhas em 5,8 s, em lotes de 16 KB) ⇒ ≈ 1,6 h de CPU para ~60 milhões de linhas do país; **a rede será o gargalo** |
| ETL sintético 20.000 linhas | 12.346 candidatos · 3.663 quarentena (3.069 MEI/PF + 594 linhas malformadas) · 448 CNPJ repetidos · 1.420 fora do município · 1.368 baixadas · 205 suprimidas · 550 CNAE fora do escopo |
| Limite municipal (IBGE) | 341 pontos, ≈ **1.172 km²**, válido (`ST_IsValid`) |
| Build do web | Compilou em ~3 s; rotas `/prototipo*` dinâmicas; `robots.txt` e `sitemap.xml` estáticos (vazio) |
| Bundle da API | `dist/server.js` 7 KB + `dist/migrate.js` (+ chunk compartilhado); dependências externas |
| MapLibre | worker 557 KB servido da nossa origem |
| `node_modules` | 644 MB (D: com ~4,9 GB livres ao final) |

## 6. O que NÃO foi verificado (lacunas declaradas)

- **PostgreSQL de verdade, Docker e Swarm:** nada rodou fora do PGlite/WASM e do `pg` por socket. Os Dockerfiles, a
  stack, `backup.sh` e `restore-test.sh` **não foram executados** (só sintaxe). O CI nunca rodou.
- **Dados reais** (CNPJ): nenhum baixado; layout lido do PDF oficial; codificação e tabela de municípios **a confirmar**.
- **Desempenho** (LCP/INP/CLS, busca p95 com 10 mil perfis, 20 RPS): metas do PRD, **não medidas** (exige staging e dados).
- **Acessibilidade:** só automação (axe sem contraste em jsdom + contraste por tokens) e inspeção no navegador;
  **sem leitor de tela, sem teclado completo, sem zoom 200%**.
- **Segurança:** sem teste de intrusão; CSP com `unsafe-inline` (pendência F1); sem autenticação (ADR 0004).
- **Celular real/fraco**, **mapa-base**, **3D com terreno/prédios**.
