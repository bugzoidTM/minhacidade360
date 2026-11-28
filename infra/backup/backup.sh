#!/usr/bin/env bash
# Backup lógico do banco do MinhaCidade360: pg_dump (formato custom, comprimido) → criptografado
# (AES-256, PBKDF2) → checksum → retenção local → envio externo opcional.
#
# Como roda (escolha UMA origem):
#   DB_CONTAINER=<contêiner do db>   usa `docker exec` (típico na VPS: o nome vem de `docker ps`)
#   PGURL=postgres://...             usa o pg_dump do host (CI, outro servidor)
# Variáveis:
#   BACKUP_KEY_FILE         (obrigatória) arquivo com a chave de criptografia — FORA do Git e FORA da pasta de backups
#   BACKUP_DIR              destino local (padrão /var/backups/mc360)
#   BACKUP_RETENTION_DAYS   dias de retenção local (padrão 14)
#   BACKUP_UPLOAD_CMD       comando do operador que recebe o caminho do arquivo (ex.: rclone/mc). Vazio = só local.
#   PGUSER/PGDATABASE       com DB_CONTAINER (padrão postgres / mc360)
# O backup EXTERNO (fora da VPS) é decisão pendente de orçamento — docs/runbooks/backup-restauracao.md.
# Nunca imprime senhas, chaves ou o conteúdo do banco.
set -euo pipefail

: "${BACKUP_KEY_FILE:?defina BACKUP_KEY_FILE (arquivo com a chave; fora do Git)}"
: "${BACKUP_DIR:=/var/backups/mc360}"
: "${BACKUP_RETENTION_DAYS:=14}"
[ -r "$BACKUP_KEY_FILE" ] || { echo "backup: chave ilegível: $BACKUP_KEY_FILE" >&2; exit 2; }
[ -n "${DB_CONTAINER:-}" ] || [ -n "${PGURL:-}" ] || { echo "backup: defina DB_CONTAINER ou PGURL" >&2; exit 2; }

umask 077
mkdir -p "$BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
out="$BACKUP_DIR/mc360-$stamp.dump.enc"
tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT

dump() {
  if [ -n "${DB_CONTAINER:-}" ]; then
    docker exec -i "$DB_CONTAINER" pg_dump -U "${PGUSER:-postgres}" -d "${PGDATABASE:-mc360}" -Fc --no-owner --no-privileges
  else
    pg_dump "$PGURL" -Fc --no-owner --no-privileges
  fi
}

dump | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass "file:$BACKUP_KEY_FILE" -out "$tmp"
[ -s "$tmp" ] || { echo "backup: arquivo vazio, abortando" >&2; exit 3; }
mv "$tmp" "$out"
( cd "$BACKUP_DIR" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256" )
echo "backup: criado $(basename "$out") ($(wc -c < "$out") bytes)"

# retenção local: só arquivos deste script, mais antigos que o prazo
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name 'mc360-*.dump.enc' -o -name 'mc360-*.dump.enc.sha256' \) \
  -mtime "+$BACKUP_RETENTION_DAYS" -print -delete | sed 's/^/backup: removido por retenção: /' || true

if [ -n "${BACKUP_UPLOAD_CMD:-}" ]; then
  sh -c "$BACKUP_UPLOAD_CMD \"\$1\"" _ "$out"
  echo "backup: enviado ao destino externo"
else
  echo "backup: SEM cópia externa (BACKUP_UPLOAD_CMD vazio) — risco de perder tudo junto com a VPS" >&2
fi
