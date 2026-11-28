#!/bin/sh
# Papéis de LOGIN e extensões do banco. IDEMPOTENTE: roda sozinho na criação do volume (entrypoint do
# Postgres) e pode ser reexecutado à mão num volume existente para criar papéis novos ou rotacionar senhas:
#   docker exec <contêiner do db> sh /docker-entrypoint-initdb.d/10-papeis.sh
# Superusuário `postgres`. Cria o que exige privilégio e entrega o resto a papéis sem privilégio:
#   mc_migrator  dono do banco e dos objetos (usado só pelo job de migração)
#   mc_app       papel de runtime SEM login (as políticas RLS são concedidas a ele)
#   mc_worker    papel do worker de importação, SEM login (ETL/jobs; só toca cadastro não publicado)
#   mc_api       LOGIN da API, membro de mc_app (sem superusuário, sem BYPASSRLS, sem ser dono)
#   mc_etl       LOGIN do ETL, membro de mc_worker (idem)
# Senhas vêm de Docker secrets (arquivos); nada é impresso.
set -eu

read_secret() { tr -d '\r\n' < "$1"; }
MIGRADOR_PW="$(read_secret /run/secrets/mc360_db_migrador)"
APP_PW="$(read_secret /run/secrets/mc360_db_app)"
WORKER_PW=""
[ -r /run/secrets/mc360_db_worker ] && WORKER_PW="$(read_secret /run/secrets/mc360_db_worker)"

psql -v ON_ERROR_STOP=1 -U postgres -d "${POSTGRES_DB:-mc360}" \
  -v migrador_pw="$MIGRADOR_PW" -v app_pw="$APP_PW" -v worker_pw="$WORKER_PW" \
  -v dbname="${POSTGRES_DB:-mc360}" <<'SQL'
-- extensões (PostGIS exige superusuário; as migrações usam IF NOT EXISTS e viram no-op)
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

SELECT 'CREATE ROLE mc_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS'
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_migrator') \gexec
SELECT 'CREATE ROLE mc_app NOLOGIN NOSUPERUSER NOBYPASSRLS'
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_app') \gexec
SELECT 'CREATE ROLE mc_worker NOLOGIN NOSUPERUSER NOBYPASSRLS'
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_worker') \gexec
SELECT 'CREATE ROLE mc_api LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE mc_app'
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_api') \gexec
SELECT 'CREATE ROLE mc_etl LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS IN ROLE mc_worker'
 WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_etl') \gexec

ALTER ROLE mc_migrator PASSWORD :'migrador_pw';
ALTER ROLE mc_api PASSWORD :'app_pw';
-- sem o segredo do worker o mc_etl fica SEM senha utilizável (login impossível por senha)
SELECT format('ALTER ROLE mc_etl PASSWORD %L', :'worker_pw') WHERE :'worker_pw' <> '' \gexec

ALTER DATABASE :"dbname" OWNER TO mc_migrator;
REVOKE ALL ON DATABASE :"dbname" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"dbname" TO mc_migrator, mc_api, mc_etl;
SQL
