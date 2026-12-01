#!/usr/bin/env bash
# TESTE DE RESTAURAÇÃO: prova que o backup volta. Restaura num banco TEMPORÁRIO e compara, tabela a
# tabela (contagem + hash do conteúdo), com o banco de origem. Sai com 1 se QUALQUER tabela divergir.
#
#   PGURL_ADMIN=postgres://...        servidor com permissão de CREATE/DROP DATABASE (obrigatória)
#   SOURCE_DB=mc360                   banco de origem a comparar (padrão mc360)
#   BACKUP_KEY_FILE=...               necessária se o arquivo for .enc
#   restore-test.sh [arquivo.dump.enc|arquivo.dump]
# Sem argumento: gera um dump novo do banco de origem e testa esse (modo CI: valida pg_dump/pg_restore).
# Requer psql, pg_dump e pg_restore (versão compatível com o servidor). NUNCA aponte para produção sem
# ter lido docs/runbooks/backup-restauracao.md: o banco temporário é apagado ao final (somente o dele).
set -euo pipefail

: "${PGURL_ADMIN:?defina PGURL_ADMIN}"
SOURCE_DB="${SOURCE_DB:-mc360}"
TEMP_DB="mc360_restore_$(date -u +%Y%m%d%H%M%S)_$$"
work="$(mktemp -d)"
trap 'rm -rf "$work"; psql "$(url_for postgres)" -qAtc "DROP DATABASE IF EXISTS \"$TEMP_DB\" WITH (FORCE)" >/dev/null 2>&1 || true' EXIT

url_for() { # troca o nome do banco na URL administrativa
  local base="${PGURL_ADMIN%%\?*}" query=""
  [[ "$PGURL_ADMIN" == *\?* ]] && query="?${PGURL_ADMIN#*\?}"
  echo "${base%/*}/$1$query"
}

# pg_restore MAIS NOVO que o servidor grava parâmetros que o servidor não conhece (ex.: o 17 emite
# "SET transaction_timeout", que o 16 recusa) e a restauração quebra no meio. Falha cedo, com a causa.
server_major="$(psql "$(url_for postgres)" -qAtc 'SHOW server_version_num')"
server_major="$((server_major / 10000))"
# Sem `| head -1`: com pipefail, o head fecha o pipe e o grep morre de SIGPIPE (saída 141) ao escrever o 2º número
# de "16.15" — o script abortava sem mensagem (Etapa 3, VPS, 01/12/2026). O awk lê tudo e devolve a 1ª linha.
client_major="$(pg_restore --version | grep -oE '[0-9]+' | awk 'NR == 1')"
if [ "$client_major" -gt "$server_major" ]; then
  echo "restore-test: pg_restore $client_major é mais novo que o servidor $server_major; use o cliente $server_major" \
    "(ex.: /usr/lib/postgresql/$server_major/bin no PATH)" >&2
  exit 1
fi

dump="${1:-}"
if [ -z "$dump" ]; then
  dump="$work/novo.dump"
  pg_dump "$(url_for "$SOURCE_DB")" -Fc --no-owner --no-privileges -f "$dump"
elif [[ "$dump" == *.enc ]]; then
  : "${BACKUP_KEY_FILE:?defina BACKUP_KEY_FILE para abrir o .enc}"
  if [ -f "$dump.sha256" ]; then ( cd "$(dirname "$dump")" && sha256sum -c "$(basename "$dump").sha256" >/dev/null ) \
    || { echo "restore-test: CHECKSUM DIVERGE — backup corrompido" >&2; exit 1; }; fi
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass "file:$BACKUP_KEY_FILE" -in "$dump" -out "$work/aberto.dump"
  dump="$work/aberto.dump"
fi

psql "$(url_for postgres)" -qAtc "CREATE DATABASE \"$TEMP_DB\"" >/dev/null
# As extensões vêm no dump (CREATE EXTENSION); pg_restore recria os objetos do esquema mc.
pg_restore --no-owner --no-privileges --exit-on-error -d "$(url_for "$TEMP_DB")" "$dump"

fingerprint() { # $1 = url do banco
  psql "$1" -qAtF'|' <<'SQL'
SELECT n.nspname || '.' || c.relname
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname IN ('mc', 'mc_ops') AND c.relkind = 'r' ORDER BY 1;
SQL
}

status=0
printf '%-38s %-8s %s\n' TABELA LINHAS RESULTADO
while IFS= read -r table; do
  q="SELECT count(*) || ':' || md5(COALESCE(string_agg(x::text, '|' ORDER BY x::text), '')) FROM $table x"
  a="$(psql "$(url_for "$SOURCE_DB")" -qAtc "$q")"
  b="$(psql "$(url_for "$TEMP_DB")" -qAtc "$q")"
  if [ "$a" = "$b" ]; then r=OK; else r=DIVERGE; status=1; fi
  printf '%-38s %-8s %s\n' "$table" "${a%%:*}" "$r"
done < <(fingerprint "$(url_for "$SOURCE_DB")")

# o isolamento sobrevive à restauração: RLS ligada em todas as tabelas do esquema mc
sem_rls="$(psql "$(url_for "$TEMP_DB")" -qAtc "SELECT count(*) FROM pg_class c WHERE c.relnamespace='mc'::regnamespace AND c.relkind='r' AND NOT c.relrowsecurity")"
if [ "$sem_rls" != "0" ]; then echo "restore-test: $sem_rls tabela(s) sem RLS após restaurar" >&2; status=1; fi

[ "$status" = 0 ] && echo "restore-test: OK — backup restaurado e idêntico à origem" || echo "restore-test: FALHOU" >&2
exit "$status"
