#!/bin/sh
# Envia a cópia CIFRADA do backup ao Cloudflare R2 (camada gratuita — decisão do dono em 01/12/2026). Chamado pelo
# backup.sh como BACKUP_UPLOAD_CMD (recebe o caminho do .dump.enc; o .sha256 ao lado vai junto). O arquivo já sai
# cifrado da VPS; a chave de criptografia NUNCA vai para o R2.
# Usa o rclone oficial em contêiner; a configuração (com o token do R2) fica em /root/minhacidade360-segredos, 0600,
# criada pelo próprio dono com configurar-r2.sh. Retenção no R2: 35 dias (~250 MB; a camada grátis tem 10 GB).
#   MC360_R2_CONF          configuração do rclone (padrão /root/minhacidade360-segredos/rclone-r2.conf)
#   MC360_R2_DESTINO       destino no rclone (padrão r2:mc360-backup/mc360)
#   MC360_R2_DIAS          retenção no R2, em dias (padrão 35)
#   MC360_R2_VOLUME_EXTRA  montagem extra para o contêiner (só para testar com destino local, ex.: /tmp/x:/teste)
set -eu
ARQ="${1:?uso: enviar-r2.sh <arquivo .dump.enc>}"
CONF="${MC360_R2_CONF:-/root/minhacidade360-segredos/rclone-r2.conf}"
DESTINO="${MC360_R2_DESTINO:-r2:mc360-backup/mc360}"
DIAS="${MC360_R2_DIAS:-35}"
IMG="${MC360_RCLONE_IMAGE:-rclone/rclone:1.69.1}"

[ -s "$ARQ" ] && [ -s "$ARQ.sha256" ] || { echo "r2: arquivo ou .sha256 ausente: $ARQ" >&2; exit 2; }
[ -r "$CONF" ] || { echo "r2: configuração ausente: $CONF (rode configurar-r2.sh)" >&2; exit 2; }
DIR=$(cd "$(dirname "$ARQ")" && pwd)
NOME=$(basename "$ARQ")

rc() {
  if [ -n "${MC360_R2_VOLUME_EXTRA:-}" ]; then
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$DIR:/dados:ro" -v "$MC360_R2_VOLUME_EXTRA" "$IMG" "$@"
  else
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$DIR:/dados:ro" "$IMG" "$@"
  fi
}

rc copyto "/dados/$NOME" "$DESTINO/$NOME" --retries 3 --low-level-retries 5
rc copyto "/dados/$NOME.sha256" "$DESTINO/$NOME.sha256" --retries 3 --low-level-retries 5

# Confere no destino: o mesmo tamanho do arquivo local (o rclone já confere o MD5 no envio quando o destino informa).
REMOTO=$(rc size --json --include "/$NOME" "$DESTINO" | sed -E 's/.*"bytes":([0-9]+).*/\1/')
LOCAL=$(wc -c < "$ARQ" | tr -d ' ')
if [ "$REMOTO" != "$LOCAL" ]; then
  echo "r2: tamanho diferente no destino ($REMOTO ≠ $LOCAL bytes): envio NÃO confirmado" >&2
  exit 3
fi

# Retenção no R2: só os arquivos deste backup, mais antigos que o prazo (nunca outra coisa do bucket).
rc delete --min-age "${DIAS}d" --include 'mc360-*.dump.enc' --include 'mc360-*.dump.enc.sha256' "$DESTINO"

echo "r2: enviado $NOME ($LOCAL bytes) → $DESTINO; no R2 ficam $(rc size --json --include 'mc360-*.dump.enc' "$DESTINO" | sed -E 's/.*"count":([0-9]+).*/\1/') cópia(s) (retenção ${DIAS} dias)"
