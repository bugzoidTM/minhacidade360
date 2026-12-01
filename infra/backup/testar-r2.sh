#!/bin/sh
# Prova que a cópia do R2 VOLTA: baixa do R2 o backup mais recente (e o .sha256), confere a integridade e restaura num
# banco temporário (restaurar-na-vps.sh), comparando tabela a tabela com o banco vivo. Roda na VPS; a pasta baixada é
# apagada ao final. Mesmas variáveis do enviar-r2.sh (MC360_R2_CONF, MC360_R2_DESTINO, MC360_R2_VOLUME_EXTRA).
set -eu
CONF="${MC360_R2_CONF:-/root/minhacidade360-segredos/rclone-r2.conf}"
DESTINO="${MC360_R2_DESTINO:-r2:mc360-backup/mc360}"
IMG="${MC360_RCLONE_IMAGE:-rclone/rclone:1.69.1}"
[ -r "$CONF" ] || { echo "r2: configuração ausente: $CONF (rode configurar-r2.sh)" >&2; exit 2; }
BAIXADO=$(mktemp -d /root/mc360-r2-baixado.XXXXXX)
trap 'rm -rf "$BAIXADO"' EXIT

rc() {
  if [ -n "${MC360_R2_VOLUME_EXTRA:-}" ]; then
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$BAIXADO:/baixado" -v "$MC360_R2_VOLUME_EXTRA" "$IMG" "$@"
  else
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$BAIXADO:/baixado" "$IMG" "$@"
  fi
}

ULTIMO=$(rc lsf --files-only --include 'mc360-*.dump.enc' "$DESTINO" | sort | tail -n 1)
[ -n "$ULTIMO" ] || { echo "r2: nenhum backup encontrado em $DESTINO" >&2; exit 3; }
rc copy --include "/$ULTIMO" --include "/$ULTIMO.sha256" "$DESTINO" /baixado
( cd "$BAIXADO" && sha256sum -c "$ULTIMO.sha256" ) || { echo "r2: SHA-256 não confere em $ULTIMO" >&2; exit 4; }
echo "r2: baixado e íntegro: $ULTIMO ($(wc -c < "$BAIXADO/$ULTIMO" | tr -d ' ') bytes)"
sh "$(cd "$(dirname "$0")" && pwd)/restaurar-na-vps.sh" "$BAIXADO/$ULTIMO"
