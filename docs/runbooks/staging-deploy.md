# Staging na VPS Nutef — procedimento (TESTE INTERNO EXECUTADO em 28/11/2026; público NÃO)

> O **teste interno** (stack isolada, sem domínio/TLS/porta pública) foi autorizado e executado em 28/11/2026 — ver a seção
> "Teste interno" abaixo. O **staging público** continua exigindo autorização e domínio (R12). A VPS é compartilhada (~100 serviços, CPU finito).

## Pré-requisitos

1. Subdomínio de staging (ex.: `staging.<domínio>`) apontando para a VPS; certificado automático pelo Traefik.
2. Imagens construídas e publicadas num registro acessível ao Swarm (`mc360-api`, `mc360-web`): CI ou
   `docker build -f infra/docker/Dockerfile.api|web .` **(ainda não testados)**.
3. Tag da imagem `postgis/postgis` confirmada (`MC_DB_IMAGE`).
4. Segredos criados **na hora**, a partir de valores gerados (nunca no Git/conversa):
   `docker secret create mc360_db_super|mc360_db_app|mc360_db_migrador -`.

## Passos

1. `docker stack config -c infra/compose/stack.staging.yml` (valida o arquivo; define `MC_STAGING_HOST`, `MC_*_IMAGE`).
2. `docker stack deploy -c infra/compose/stack.staging.yml mc360`. O 1º start do banco roda `10-papeis.sh`
   (cria `mc_migrator`, `mc_app`, `mc_worker`, `mc_api` e as extensões).
3. Migração como **serviço Swarm de execução única** (a rede `mc360_interna` é *overlay* de stack: `docker run` avulso não entra nela):
   ```sh
   docker service create --name mc360_migrate --restart-condition none --network mc360_interna \
     --secret mc360_db_migrador -e MC_ENV=staging -e MC_DB_HOST=mc360_db \
     -e MC_DB_MIGRATOR_PASSWORD_FILE=/run/secrets/mc360_db_migrador <imagem-api> node dist/migrate.js migrate
   docker service logs mc360_migrate      # esperado: "N migração(ões) aplicada(s)"
   docker service rm mc360_migrate        # repetir com o comando `seed` (idempotente)
   ```
4. Conferir: `GET /healthz` (web e API) e `GET /readyz` (interno): deve ficar **pronto** (papel `mc_api` seguro, esquema 0012).
   `/api/healthz` e `/api/readyz` **não** são públicos (só `/api/v1/*` passa pelo Traefik).
5. **Medir** CPU/memória por 24–72 h (`docker stats`, `sar`) e ajustar `deploy.resources.limits`
   (memória: o ETL pesado roda **fora do pico**; ver memória "teto de CPU da VPS": cota finita → `%steal`).
6. Teste de restauração em staging (`docs/runbooks/backup-restauracao.md`).
7. Registrar os números reais em `docs/qa/f0-evidencias.md` (F0-05: "limites de recursos definidos").

## Reversão

`docker stack rm mc360` remove serviços (o volume `mc360_db` permanece; apagá-lo é decisão separada e destrutiva).
Nada de `docker system prune -a` (proibido na VPS).

## Cuidados da casa

Rede `Nutef` é compartilhada: use sempre o **nome completo** do serviço (`mc360_db`), nunca o alias `db`
(ambíguo com `supabase_db`/`cortex_db`). Serviço que muda `nginx.conf`/config exige `service update --force`.

---

## Teste interno — como foi feito (28/11/2026) e como repetir

Arquivo: `infra/compose/stack.teste-vps.yml` (igual ao de staging, **sem** rótulos do Traefik, sem porta, sem rede `Nutef`).
Pasta na VPS: `/root/minhacidade360` (código enviado com `git archive HEAD:05-projetos/minhacidade360 | ssh … tar -x`).

1. **Segredos** (valores gerados na VPS, nunca impressos): `for n in mc360_db_super mc360_db_app mc360_db_migrador mc360_db_worker; do openssl rand -hex 24 | tr -d '\n' | docker secret create $n -; done`.
2. **Imagens** com builder limitado (a VPS é compartilhada): `docker buildx create --name mc360-build --driver docker-container --driver-opt memory=3g,memory-swap=3g,cpuset-cpus=6-7`
   → `docker buildx build --builder mc360-build -f infra/docker/Dockerfile.api -t mc360-api:<tag> --load .` (idem `Dockerfile.web`). Rodar com `nice` em segundo plano;
   ao terminar `docker stop buildx_buildkit_mc360-build0` (libera ~1 GB). **Não** usar `docker system prune -a`.
3. **Stack:** `MC_DB_IMAGE=postgis/postgis:16-3.5-alpine MC_API_IMAGE=… MC_WEB_IMAGE=… MC_PAPEIS_REV=2 docker stack deploy -d --resolve-image never -c infra/compose/stack.teste-vps.yml mc360`.
   Mudou `10-papeis.sh`? Suba `MC_PAPEIS_REV` (configs do Swarm são imutáveis) e rode `docker exec <db> sh /docker-entrypoint-initdb.d/10-papeis.sh` (idempotente; cria `mc_etl`, rotaciona senhas).
4. **Migração e seed** como serviços de execução única na rede `mc360_interna` (mesmo comando do passo 3 deste arquivo, com `mc360-api:<tag>`):
   `node dist/migrate.js migrate` e `node dist/migrate.js seed`. Esperado: "N migração(ões) aplicada(s)"; repetir = "nada a aplicar".
5. **Importação (ETL)** — só sintética por enquanto: `node dist/etl.js importar --cidade <IBGE> --sintetico --count 6000` com `--secret mc360_db_worker` e
   `-e MC_DB_WORKER_PASSWORD_FILE=/run/secrets/mc360_db_worker`. A **carga real do CNPJ é recusada** até `MC_CNPJ_CARGA_REAL=autorizada` (parecer jurídico + dono). Reexecutar é seguro (idempotente).
6. **Verificação das páginas públicas:** serviço de execução única com `infra/monitoring/verifica-publico.mjs` (`WEB=http://mc360_web:3000 API=http://mc360_api:4000 CITY=<slug>`).
   O `fetch` do Next guarda a resposta por 30 s: depois de publicar dados, repita a verificação.
7. **Backup/restauração reais:** imagem local `FROM postgis/postgis:16-3.5-alpine` + `apk add bash openssl`, serviço de execução única com `infra/backup/backup.sh` e `restore-test.sh`
   (`PGURL`/`PGURL_ADMIN` montados a partir do segredo `mc360_db_super`). Resultado de 28/11/2026: 15 tabelas idênticas, RLS preservada.
8. **Medição de busca:** `apps/api/perf/busca-carga.ts` (banco temporário dentro do próprio servidor do stack, apagado ao final; opção `--manter` deixa o banco para `EXPLAIN` como `mc_app`).
   **Curta e com teto de CPU** — durante os testes o `%steal` do host chegou a ~20%.

**Reversão:** `docker stack rm mc360` (volume `mc360_db` permanece). Remover segredos: `docker secret rm mc360_db_super mc360_db_app mc360_db_migrador mc360_db_worker mc360_test_pw`.
**Limites medidos:** banco 1,5 CPU / 768 MB (teto; ~0% em repouso), API 0,5 CPU / 256 MB, web 0,5 CPU / 384 MB. Em repouso: db ~55 MB, api ~31 MB, web ~64 MB.
