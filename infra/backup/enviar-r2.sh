#!/bin/sh
# Envia a cópia CIFRADA do backup ao Cloudflare R2 (camada gratuita — decisão do dono em 01/12/2026). Chamado pelo
# backup.sh como BACKUP_UPLOAD_CMD (recebe o caminho do .dump.enc; o .sha256 ao lado vai junto). O arquivo já sai
# cifrado da VPS; a chave de criptografia NUNCA vai para o R2.
# Usa o rclone oficial em contêiner; a configuração (com o token do R2) fica em /root/minhacidade360-segredos, 0600,
# criada pelo próprio dono com configurar-r2.sh. Retenção no R2: 35 dias (~250 MB; a camada grátis tem 10 GB).
#
# NUNCA PASSAR DA COTA GRÁTIS (pedido do dono, 01/12/2026). Só este script escreve no bucket (o token vale só para ele):
#   - teto de espaço: se o envio deixar o bucket acima de MC360_R2_TETO_GB (padrão 5 GB = metade da cota de 10 GB),
#     NÃO envia (a cópia local continua) e avisa o dono — hora de ligar o backup no PC;
#   - alerta: acima de MC360_R2_ALERTA_GB (padrão 2 GB) envia, mas avisa;
#   - operações: no máximo MC360_R2_MAX_ENVIOS_DIA envios por dia (padrão 4; o normal é 1). Cada envio faz ~8
#     operações de classe A: ~250/mês contra 1 milhão grátis.
# Aviso ao dono: Telegram (único canal; WhatsApp pessoal nunca), com o bot e o chat de MC360_TELEGRAM_ENV.
#
#   MC360_R2_CONF          configuração do rclone (padrão /root/minhacidade360-segredos/rclone-r2.conf)
#   MC360_R2_DESTINO       destino no rclone (padrão r2:mc360-backup/mc360)
#   MC360_R2_DIAS          retenção no R2, em dias (padrão 35)
#   MC360_R2_VOLUME_EXTRA  montagem extra para o contêiner (só para testar com destino local, ex.: /tmp/x:/teste)
#   MC360_TELEGRAM_ENV     arquivo com TELEGRAM_BOT_TOKEN e TELEGRAM_CHAT_ID (padrão /root/minhacidade360-segredos/telegram.env)
# Saída 10 = envio bloqueado pelo teto (a cópia local existe; o dono foi avisado).
set -eu
ARQ="${1:?uso: enviar-r2.sh <arquivo .dump.enc>}"
CONF="${MC360_R2_CONF:-/root/minhacidade360-segredos/rclone-r2.conf}"
DESTINO="${MC360_R2_DESTINO:-r2:mc360-backup/mc360}"
DIAS="${MC360_R2_DIAS:-35}"
TETO_GB="${MC360_R2_TETO_GB:-5}"
ALERTA_GB="${MC360_R2_ALERTA_GB:-2}"
MAX_DIA="${MC360_R2_MAX_ENVIOS_DIA:-4}"
TELEGRAM_ENV="${MC360_TELEGRAM_ENV:-/root/minhacidade360-segredos/telegram.env}"
IMG="${MC360_RCLONE_IMAGE:-rclone/rclone:1.69.1}"

[ -s "$ARQ" ] && [ -s "$ARQ.sha256" ] || { echo "r2: arquivo ou .sha256 ausente: $ARQ" >&2; exit 2; }
[ -r "$CONF" ] || { echo "r2: configuração ausente: $CONF (rode configurar-r2.sh)" >&2; exit 2; }
DIR=$(cd "$(dirname "$ARQ")" && pwd)
NOME=$(basename "$ARQ")
GB=1073741824

rc() {
  if [ -n "${MC360_R2_VOLUME_EXTRA:-}" ]; then
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$DIR:/dados:ro" -v "$MC360_R2_VOLUME_EXTRA" "$IMG" "$@"
  else
    docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" -v "$DIR:/dados:ro" "$IMG" "$@"
  fi
}
bytes_no_destino() { rc size --json "$@" "$DESTINO" | sed -E 's/.*"bytes":([0-9]+).*/\1/'; }
em_gb() { awk -v b="$1" 'BEGIN { printf "%.2f", b / 1073741824 }'; }
avisar() {
  echo "r2: AVISO AO DONO: $1" >&2
  if [ -r "$TELEGRAM_ENV" ]; then
    # shellcheck disable=SC1090
    (set -a && . "$TELEGRAM_ENV" && set +a &&
      [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${TELEGRAM_CHAT_ID:-}" ] &&
      curl -s -m 15 -X POST "https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage" \
        --data-urlencode "chat_id=${TELEGRAM_CHAT_ID}" --data-urlencode "text=MinhaCidade360 — backup no R2: $1" \
        > /dev/null) || echo "r2: o aviso pelo Telegram falhou" >&2
  else
    echo "r2: sem $TELEGRAM_ENV — aviso só no log" >&2
  fi
}

# Teto de operações: quantos envios já houve hoje (marcador por dia na pasta dos backups locais).
HOJE="$DIR/.r2-envios-$(date -u +%Y%m%d)"
find "$DIR" -maxdepth 1 -name '.r2-envios-*' ! -name "$(basename "$HOJE")" -delete 2> /dev/null || true
FEITOS=$(cat "$HOJE" 2> /dev/null || echo 0)
if [ "$FEITOS" -ge "$MAX_DIA" ]; then
  avisar "envio BLOQUEADO: já foram $FEITOS envios hoje (teto $MAX_DIA por dia). A cópia local de hoje existe; nada foi enviado."
  exit 10
fi

# Teto de espaço: o que já está no R2 + este arquivo (sem contar a retenção, que só roda depois do envio).
LOCAL=$(wc -c < "$ARQ" | tr -d ' ')
ATUAL=$(bytes_no_destino)
PREVISTO=$((ATUAL + LOCAL))
if [ "$PREVISTO" -gt $((TETO_GB * GB)) ]; then
  avisar "envio BLOQUEADO para não passar da cota grátis: o R2 iria a $(em_gb "$PREVISTO") GB (teto ${TETO_GB} GB; grátis 10 GB). A cópia local continua. Hora de ligar o backup no PC."
  exit 10
fi

rc copyto "/dados/$NOME" "$DESTINO/$NOME" --retries 3 --low-level-retries 5
rc copyto "/dados/$NOME.sha256" "$DESTINO/$NOME.sha256" --retries 3 --low-level-retries 5
echo $((FEITOS + 1)) > "$HOJE"

# Confere no destino: o mesmo tamanho do arquivo local (o rclone já confere o MD5 no envio quando o destino informa).
REMOTO=$(bytes_no_destino --include "/$NOME")
if [ "$REMOTO" != "$LOCAL" ]; then
  echo "r2: tamanho diferente no destino ($REMOTO ≠ $LOCAL bytes): envio NÃO confirmado" >&2
  exit 3
fi

# Retenção no R2: só os arquivos deste backup, mais antigos que o prazo (nunca outra coisa do bucket).
rc delete --min-age "${DIAS}d" --include 'mc360-*.dump.enc' --include 'mc360-*.dump.enc.sha256' "$DESTINO"

TOTAL=$(bytes_no_destino)
if [ "$TOTAL" -gt $((ALERTA_GB * GB)) ]; then
  avisar "o R2 está com $(em_gb "$TOTAL") GB (alerta a partir de ${ALERTA_GB} GB; teto ${TETO_GB} GB; grátis 10 GB). Planejar o backup no PC."
fi
echo "r2: enviado $NOME ($LOCAL bytes) → $DESTINO; no R2: $(em_gb "$TOTAL") GB (teto ${TETO_GB} GB de 10 GB grátis; retenção ${DIAS} dias; envios hoje: $((FEITOS + 1))/${MAX_DIA})"
