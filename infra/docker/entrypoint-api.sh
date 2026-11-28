#!/bin/sh
# Monta DATABASE_URL a partir do segredo (arquivo) para a API não receber senha em variável de
# ambiente visível em `docker inspect`. Se DATABASE_URL já vier definida (dev/CI), respeita.
set -eu

if [ -z "${DATABASE_URL:-}" ] && [ -n "${MC_DB_PASSWORD_FILE:-}" ]; then
  PW="$(tr -d '\r\n' < "$MC_DB_PASSWORD_FILE")"
  # Codifica caracteres reservados da senha para a URL
  ENC="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$PW")"
  export DATABASE_URL="postgres://${MC_DB_USER:-mc_api}:${ENC}@${MC_DB_HOST:-db}:${MC_DB_PORT:-5432}/${MC_DB_NAME:-mc360}"
fi
if [ -z "${DATABASE_URL_MIGRATOR:-}" ] && [ -n "${MC_DB_MIGRATOR_PASSWORD_FILE:-}" ]; then
  PW="$(tr -d '\r\n' < "$MC_DB_MIGRATOR_PASSWORD_FILE")"
  ENC="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$PW")"
  export DATABASE_URL_MIGRATOR="postgres://${MC_DB_MIGRATOR_USER:-mc_migrator}:${ENC}@${MC_DB_HOST:-db}:${MC_DB_PORT:-5432}/${MC_DB_NAME:-mc360}"
fi

if [ -z "${DATABASE_URL_WORKER:-}" ] && [ -n "${MC_DB_WORKER_PASSWORD_FILE:-}" ]; then
  PW="$(tr -d '\r\n' < "$MC_DB_WORKER_PASSWORD_FILE")"
  ENC="$(node -e 'process.stdout.write(encodeURIComponent(process.argv[1]))' "$PW")"
  export DATABASE_URL_WORKER="postgres://${MC_DB_WORKER_USER:-mc_etl}:${ENC}@${MC_DB_HOST:-db}:${MC_DB_PORT:-5432}/${MC_DB_NAME:-mc360}"
fi

exec "$@"
