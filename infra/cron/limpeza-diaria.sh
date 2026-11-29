#!/bin/sh
# Limpeza diária do MinhaCidade360 — RODA NA VPS (crontab do root, 04:30, fora do horário de uso):
#   1. provas de reivindicação de pedidos decididos há mais de 90 dias (ADR 0010);
#   2. retenção de 12 meses: correções/denúncias decididas e histórico de mudanças (decisão do dono, 29/11/2026; 0018).
# Serviço de execução única na rede interna do stack, com a MESMA imagem da API em uso e o segredo do dono do esquema.
# Instalar:  ( crontab -l; echo '30 4 * * * sh /root/minhacidade360/infra/cron/limpeza-diaria.sh >> /var/log/mc360-limpeza.log 2>&1' ) | crontab -
set -eu
NAME=mc360_limpeza
IMG=$(docker service inspect mc360_api --format '{{.Spec.TaskTemplate.ContainerSpec.Image}}' | cut -d@ -f1)
docker service rm "$NAME" >/dev/null 2>&1 || true
docker service create -d --name "$NAME" --restart-condition none --network mc360_interna \
  --secret mc360_db_migrador -e MC_ENV=staging -e MC_DB_HOST=mc360_db \
  -e MC_DB_MIGRATOR_PASSWORD_FILE=/run/secrets/mc360_db_migrador \
  --limit-cpu 0.25 --limit-memory 128m \
  "$IMG" sh -c 'node dist/auth.js limpar-evidencias --dias 90 && node dist/auth.js limpar-registros --meses 12' >/dev/null 2>&1
s=""
for i in $(seq 1 60); do
  s=$(docker service ps "$NAME" --format '{{.CurrentState}}' | head -1)
  case "$s" in Complete*|Failed*|Rejected*) break ;; esac
  sleep 5
done
echo "$(date -Is) limpeza: $s ($IMG)"
docker service logs --raw "$NAME" 2>&1 | grep '^\[auth\]' | tail -3
docker service rm "$NAME" >/dev/null
