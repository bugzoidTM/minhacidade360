#!/bin/sh
# Monitoramento do staging por N horas (padrão 72) — Etapa 3 da preparação do lançamento (PRD v1.1, gate F1A/F1C).
# A cada INTERVALO segundos (padrão 300) grava UMA linha em CSV: recursos da VPS (CPU, memória, swap, disco, carga,
# %steal), consumo dos serviços mc360* e latência/disponibilidade das páginas públicas. Só leitura: não mexe em nada.
#
#   setsid nohup sh infra/monitoring/monitor-72h.sh > /dev/null 2>&1 < /dev/null &
#   saída: /root/mc360-monitor/AAAAMMDD-HHMM.csv  (resumo: infra/monitoring/resumo-monitor.mjs)
set -u
HOST=${MC_HOST:-https://minhacidade360.nutef.com}
CIDADE=${MC_CIDADE:-cidade-sintetica}
HORAS=${HORAS:-72}
INTERVALO=${INTERVALO:-300}
PASTA=${PASTA:-/root/mc360-monitor}
mkdir -p "$PASTA"
ARQ="$PASTA/$(date +%Y%m%d-%H%M).csv"
echo "data,cpu_ocupada_pct,steal_pct,carga_1m,mem_usada_mb,mem_disponivel_mb,swap_usada_mb,disco_usado_pct,mc360_mem_mb,mc360_cpu_pct,home_ms,home_status,pins_ms,pins_status,explorar_ms,explorar_status,api_ready_status" > "$ARQ"

cpu() { # % ocupada e % steal em 5 s, a partir de /proc/stat
  set -- $(head -1 /proc/stat); a_total=0; for v in $2 $3 $4 $5 $6 $7 $8 $9; do a_total=$((a_total + v)); done; a_idle=$(($5 + $6)); a_steal=$9
  sleep 5
  set -- $(head -1 /proc/stat); b_total=0; for v in $2 $3 $4 $5 $6 $7 $8 $9; do b_total=$((b_total + v)); done; b_idle=$(($5 + $6)); b_steal=$9
  dt=$((b_total - a_total)); [ "$dt" -gt 0 ] || dt=1
  echo "$(( (100 * (dt - (b_idle - a_idle))) / dt )),$(( (100 * (b_steal - a_steal)) / dt ))"
}
med() { # tempo total (ms) e status HTTP
  curl -s -o /dev/null -m 20 -w '%{time_total} %{http_code}' "$1" | awk '{printf "%d,%s", $1*1000, $2}'
}

fim=$(( $(date +%s) + HORAS * 3600 ))
while [ "$(date +%s)" -lt "$fim" ]; do
  c=$(cpu)
  carga=$(cut -d' ' -f1 /proc/loadavg)
  mem=$(free -m | awk '/^Mem:/{print $3","$7} /^Swap:/{s=$3} END{print ","s}' | tr -d '\n')
  disco=$(df / | awk 'NR==2{gsub("%","",$5); print $5}')
  svc=$(docker stats --no-stream --format '{{.Name}} {{.MemUsage}} {{.CPUPerc}}' 2>/dev/null | awk '/^mc360/{
    split($2,m,"MiB"); if (index($2,"GiB")) { split($2,g,"GiB"); mm+=g[1]*1024 } else mm+=m[1];
    gsub("%","",$NF); cc+=$NF } END{printf "%d,%.1f", mm, cc}')
  home=$(med "$HOST/$CIDADE")
  pins=$(med "$HOST/api/v1/cities/$CIDADE/map/pins?bbox=-0.5,-0.5,0.5,0.5&limit=50")
  expl=$(med "$HOST/explorar/$CIDADE")
  ready=$(curl -s -o /dev/null -m 10 -w '%{http_code}' "$HOST/api/v1/version")
  echo "$(date -Iseconds),$c,$carga,$mem,$disco,$svc,$home,$pins,$expl,$ready" >> "$ARQ"
  sleep $((INTERVALO - 5))
done
