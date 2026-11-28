# Ambiente local

Requisitos: Node ≥ 24 (testado com 26.1), pnpm 10.4.1. **Docker e PostgreSQL local são opcionais**: os testes
de banco usam PostgreSQL+PostGIS embutido (PGlite). Disco: ~650 MB de `node_modules`.

```powershell
cd 05-projetos\minhacidade360
pnpm install --frozen-lockfile     # nada executa script de instalação
pnpm verify                        # lint, formato, tipos, testes, build, smoke, segredos, licenças (~2 min)
```

| Tarefa | Comando |
|---|---|
| Só os testes | `pnpm test` (ou `pnpm exec vitest run --project db`) |
| Protótipo web | `$env:MC_PROTOTYPE=1; pnpm --filter @mc360/web run dev` → http://localhost:3360 se usar o `launch.json` do El-OS (porta 3360) |
| API (precisa de banco) | `pnpm --filter @mc360/api run dev` com `DATABASE_URL` válida |
| Migrar / semear um banco | `pnpm db:migrate` · `pnpm db:seed -- --with-test-city` (usa `DATABASE_URL_MIGRATOR`) |
| ETL com dados sintéticos | `pnpm --filter @mc360/etl run sintetico --out .data/etl-sintetico --count 20000` |
| Rodar a suíte de banco num PostgreSQL real | subir `infra/compose/docker-compose.local.yml` e `TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres` |

## Armadilhas conhecidas

- **Python 3.8 no topo do PATH** (memória do El-OS): nada aqui usa Python.
- **Painel do navegador integrado oculto pausa `requestAnimationFrame`** (1 quadro em 3,5 s): o MapLibre não
  conclui o carregamento. Mostre o painel (ou use um navegador de verdade) ao verificar o mapa.
- **`spawnSync` em teste que hospeda servidor** trava o servidor (deadlock): use `spawn` assíncrono.
- **Scripts `.sh` precisam de LF** (CRLF quebra o *shebang* na VPS): `.gitattributes` força `eol=lf` e há teste.
- Segredos: copie `.env.example` para `.env` (ignorado pelo Git); nunca versione valores reais.
