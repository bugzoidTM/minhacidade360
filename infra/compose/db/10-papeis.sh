#!/bin/sh
# Executado UMA vez pelo entrypoint do Postgres, na criação do volume (superusuário postgres).
# Cria o que exige privilégio de superusuário e entrega o resto aos papéis sem privilégio:
#   mc_migrator  dono do banco e dos objetos (usado só pelo job de migração)
#   mc_app       papel de runtime SEM login (as políticas RLS são concedidas a ele)
#   mc_worker    papel do worker de importação, SEM login (ETL/jobs; só toca cadastro não publicado)
#   mc_api       LOGIN da API, membro de mc_app (sem superusuário, sem BYPASSRLS, sem ser dono)
# Senhas vêm de Docker secrets (arquivos); nada é impresso.
set -eu

read_secret() { tr -d '\r\n' < "$1"; }
MIGRADOR_PW="$(read_secret /run/secrets/mc360_db_migrador)"
APP_PW="$(read_secret /run/secrets/mc360_db_app)"

psql -v ON_ERROR_STOP=1 -U postgres -d "${POSTGRES_DB:-mc360}" \
  -v migrador_pw="$MIGRADOR_PW" -v app_pw="$APP_PW" -v dbname="${POSTGRES_DB:-mc360}" <<'SQL'
-- extensões (PostGIS exige superusuário; as migrações usam IF NOT EXISTS e viram no-op)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE ROLE mc_migrator LOGIN PASSWORD :'migrador_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
CREATE ROLE mc_app    NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE mc_worker NOLOGIN NOSUPERUSER NOBYPASSRLS;
CREATE ROLE mc_api    LOGIN PASSWORD :'app_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE mc_app;

ALTER DATABASE :"dbname" OWNER TO mc_migrator;
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO mc_migrator, mc_api;
SQL
