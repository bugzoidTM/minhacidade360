#!/bin/sh
# Teste de restauração NA VPS: restaura um .dump.enc num banco TEMPORÁRIO do próprio servidor do stack e compara tabela
# a tabela com o banco vivo (restore-test.sh, que apaga o temporário ao final). Serviço de execução única na rede
# interna; a senha do superusuário vem do segredo do Swarm e nunca é impressa.
#   restaurar-na-vps.sh [arquivo.dump.enc]   (padrão: o backup local mais recente)
# Imagem de ferramentas: postgis 16 (psql/pg_dump/pg_restore da mesma versão do servidor) + bash + openssl.
set -eu
ARQ="${1:-$(ls -1t /root/backups/mc360/*.dump.enc | head -1)}"
[ -s "$ARQ" ] || { echo "restaurar: arquivo não encontrado: $ARQ" >&2; exit 2; }
DIR=$(cd "$(dirname "$ARQ")" && pwd)
NOME=$(basename "$ARQ")
SCRIPTS=$(cd "$(dirname "$0")" && pwd)

if ! docker image inspect mc360-restaura:1 > /dev/null 2>&1; then
  printf 'FROM postgis/postgis:16-3.5-alpine\nRUN apk add --no-cache bash openssl\n' |
    docker build -q -t mc360-restaura:1 - > /dev/null
fi

docker service rm mc360_restaura > /dev/null 2>&1 || true
docker service create --detach --name mc360_restaura --restart-condition none --network mc360_interna \
  --secret mc360_db_super \
  --mount "type=bind,source=$SCRIPTS,target=/b,readonly" \
  --mount "type=bind,source=$DIR,target=/bk,readonly" \
  --mount type=bind,source=/root/minhacidade360-segredos/backup.key,target=/k/backup.key,readonly \
  -e BACKUP_KEY_FILE=/k/backup.key -e SOURCE_DB=mc360 -e "ARQ=/bk/$NOME" \
  --limit-cpu 1 --limit-memory 512m --entrypoint sh mc360-restaura:1 \
  -c 'export PGURL_ADMIN="postgres://postgres:$(cat /run/secrets/mc360_db_super)@mc360_db:5432/postgres"; bash /b/restore-test.sh "$ARQ"' \
  > /dev/null 2>&1
i=0
estado=""
while [ $i -lt 120 ]; do
  estado=$(docker service ps mc360_restaura --format '{{.CurrentState}}' 2>/dev/null | head -1)
  case "$estado" in Complete* | Failed* | Rejected*) break ;; esac
  sleep 5
  i=$((i + 1))
done
docker service logs --raw mc360_restaura 2>&1 || true
docker service rm mc360_restaura > /dev/null 2>&1 || true
echo "restaurar: $NOME → $estado"
case "$estado" in Complete*) exit 0 ;; *) exit 1 ;; esac
