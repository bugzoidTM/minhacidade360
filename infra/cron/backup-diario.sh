#!/bin/sh
# Backup diário do banco do MinhaCidade360 — RODA NA VPS (crontab do root, 04:15, antes da limpeza das 04:30).
# Cópia LOCAL cifrada (AES-256, retenção de 14 dias) em /root/backups/mc360. A chave fica FORA da pasta de backups
# (/root/minhacidade360-segredos/backup.key, 0600) e fora do Git.
# Cópia EXTERNA (fora da VPS, R$ 0): Cloudflare R2 na camada gratuita (dono, 29/11 e 01/12/2026),
# ligada pelo bloco abaixo assim que existir a configuração gravada pelo dono (configurar-r2.sh).
# Instalar:  ( crontab -l; echo '15 4 * * * sh /root/minhacidade360/infra/cron/backup-diario.sh >> /var/log/mc360-backup.log 2>&1' ) | crontab -
set -eu
C=$(docker ps -q -f name=mc360_db. | head -1)
if [ -z "$C" ]; then
  echo "$(date -Is) backup: contêiner do banco não encontrado"
  exit 1
fi
# Cópia EXTERNA no Cloudflare R2 (dono, 01/12/2026): liga sozinha quando o dono roda infra/backup/configurar-r2.sh
# (que grava a configuração com o token). Sem ela, segue só a cópia local — e o backup.sh avisa no log.
if [ -s /root/minhacidade360-segredos/rclone-r2.conf ]; then
  BACKUP_UPLOAD_CMD="sh /root/minhacidade360/infra/backup/enviar-r2.sh"
  export BACKUP_UPLOAD_CMD
fi
BACKUP_KEY_FILE=/root/minhacidade360-segredos/backup.key DB_CONTAINER="$C" BACKUP_DIR=/root/backups/mc360 \
  nice -n 10 bash /root/minhacidade360/infra/backup/backup.sh
echo "$(date -Is) backup: ok ($(ls -1 /root/backups/mc360/*.enc 2>/dev/null | wc -l) cópias locais)"
