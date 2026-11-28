# Staging na VPS Nutef — procedimento (NÃO EXECUTADO)

> **Exige autorização expressa do dono.** A VPS é compartilhada (57 serviços, CPU finito). Nada abaixo foi
> executado nem validado com Docker neste PC. Hospedagem, domínio e custos: decisão do dono (R12).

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
