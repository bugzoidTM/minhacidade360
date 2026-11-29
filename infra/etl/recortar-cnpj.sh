#!/bin/sh
# Recorte do CNPJ da Receita Federal para UM município (F1-01c). Autorização do dono em 29/11/2026
# ("sim, com atribuição à Receita"; MEI só quando o próprio dono reivindicar — o importador já o deixa de fora).
#
#   sh recortar-cnpj.sh <AAAA-MM> <codigo-municipio-RECEITA> <UF> <pasta-de-saida>
#   ex.: sh recortar-cnpj.sh 2026-11 3993 BA /root/minhacidade360-cnpj/2026-11-3993
#
# 1) Baixa os 21 arquivos necessários (Estabelecimentos0-9, Empresas0-9, Simples; ~7,3 GB) da pasta pública da
#    Receita (Nextcloud/WebDAV) para RFB_CACHE, em paralelo: a Receita limita ~0,8 MB/s POR CONEXÃO, então
#    RFB_PARALELO=5 leva ~30 min em vez de ~2,5 h. Baixa em `.part` com retomada (`curl -C -`) e só renomeia
#    quando completo — rodar de novo continua de onde parou.
# 2) Guarda só as linhas do município e APAGA cada arquivo da Receita depois de usado (RFB_MANTER=1 mantém).
# Saída (latin1, layout original, sem cabeçalho):
#   estabelecimentos.csv  (UF + município exatos)
#   empresas.csv          (só os CNPJ básicos dos estabelecimentos acima)
#   simples.csv           (idem; é dele que sai a marcação de MEI)
# O importador (`node dist/etl.js importar ... --est/--emp/--simples`) refaz o filtro com CSV de verdade: este
# recorte só reduz 7 GB para poucos MB. Filtragem com prioridade mínima de CPU e disco (VPS compartilhada).
# Endereço conferido em 29/11/2026 (pasta mensal publicada em 16/11/2026); o token de compartilhamento pode mudar:
# confira em https://arquivos.receitafederal.gov.br/index.php/s/gn672Ad4CF8N6TK?dir=/Dados/Cadastros/CNPJ
set -eu

MES="${1:?informe o mes AAAA-MM}"
MUN="${2:?informe o codigo do municipio na tabela da Receita}"
UF="${3:?informe a UF}"
OUT="${4:?informe a pasta de saida}"
TOKEN="${RFB_SHARE_TOKEN:-gn672Ad4CF8N6TK}"
PARALELO="${RFB_PARALELO:-5}"
CACHE="${RFB_CACHE:-$OUT/.cache}"
BASE="https://arquivos.receitafederal.gov.br/public.php/dav/files/${TOKEN}/Dados/Cadastros/CNPJ/${MES}"

case "$MES" in [0-9][0-9][0-9][0-9]-[0-9][0-9]) ;; *) echo "mes invalido: $MES" >&2; exit 1 ;; esac
case "$MUN" in *[!0-9]*|'') echo "municipio invalido: $MUN" >&2; exit 1 ;; esac
case "$UF" in [A-Z][A-Z]) ;; *) echo "UF invalida: $UF" >&2; exit 1 ;; esac
case "$PARALELO" in [1-8]) ;; *) echo "RFB_PARALELO deve ser de 1 a 8" >&2; exit 1 ;; esac

umask 022
mkdir -p "$OUT" "$CACHE"
export LC_ALL=C TOKEN BASE CACHE
LENTO="nice -n 19 ionice -c3"
log() { echo "[recorte] $(date -u +%H:%M:%S) $*"; }

ARQUIVOS=""
for i in 0 1 2 3 4 5 6 7 8 9; do ARQUIVOS="$ARQUIVOS Estabelecimentos$i.zip"; done
for i in 0 1 2 3 4 5 6 7 8 9; do ARQUIVOS="$ARQUIVOS Empresas$i.zip"; done
ARQUIVOS="$ARQUIVOS Simples.zip"

# ---- 1) download paralelo, com retomada; o nome final só aparece quando o arquivo está completo
log "baixando $(echo $ARQUIVOS | wc -w) arquivos de $MES com $PARALELO conexões para $CACHE"
for f in $ARQUIVOS; do [ -f "$CACHE/$f" ] || echo "$f"; done | xargs -r -P "$PARALELO" -I{} sh -c '
  f="{}"
  curl -fsS -C - --retry 8 --retry-delay 20 --retry-all-errors --connect-timeout 30 \
    -u "${TOKEN}:" -o "$CACHE/$f.part" "$BASE/$f" && mv "$CACHE/$f.part" "$CACHE/$f" \
    && echo "[recorte] $(date -u +%H:%M:%S) ok $f" || { echo "[recorte] FALHOU $f" >&2; exit 255; }
'
for f in $ARQUIVOS; do
  [ -f "$CACHE/$f" ] || { log "faltou $f — rode de novo para retomar"; exit 1; }
done
log "downloads completos"

usar() { # $1 = arquivo; apaga depois de usado (a menos que RFB_MANTER=1)
  [ "${RFB_MANTER:-0}" = "1" ] || rm -f "$CACHE/$1"
}

# ---- 2) filtragem
: > "$OUT/estabelecimentos.csv"
for i in 0 1 2 3 4 5 6 7 8 9; do
  f="Estabelecimentos$i.zip"
  # "UF";"MUNICIPIO"; são colunas vizinhas (20 e 21): casamento exato, sem depender de ; dentro de aspas antes.
  $LENTO unzip -p "$CACHE/$f" | $LENTO grep -F "\"$UF\";\"$MUN\";" >> "$OUT/estabelecimentos.csv" || true
  usar "$f"
  log "estabelecimentos até $f: $(wc -l < "$OUT/estabelecimentos.csv")"
done

# CNPJ básico = 1º campo ("XXXXXXXX").
cut -c2-9 "$OUT/estabelecimentos.csv" | sort -u > "$OUT/.basicos.txt"
log "CNPJ básicos distintos: $(wc -l < "$OUT/.basicos.txt")"

filtrar_por_basico() { # $1 = zip, $2 = saída (acrescenta)
  $LENTO unzip -p "$CACHE/$1" | $LENTO awk 'NR==FNR { k[$0] = 1; next } (substr($0, 2, 8) in k)' "$OUT/.basicos.txt" - >> "$2"
}

: > "$OUT/empresas.csv"
for i in 0 1 2 3 4 5 6 7 8 9; do
  filtrar_por_basico "Empresas$i.zip" "$OUT/empresas.csv"
  usar "Empresas$i.zip"
done
log "empresas: $(wc -l < "$OUT/empresas.csv")"

: > "$OUT/simples.csv"
filtrar_por_basico Simples.zip "$OUT/simples.csv"
usar Simples.zip
log "simples: $(wc -l < "$OUT/simples.csv")"
rm -f "$OUT/.basicos.txt"

chmod 0644 "$OUT"/*.csv
chmod 0755 "$OUT"
printf '{"mes":"%s","municipio_receita":"%s","uf":"%s","gerado_em":"%s","estabelecimentos":%s,"empresas":%s,"simples":%s}\n' \
  "$MES" "$MUN" "$UF" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  "$(wc -l < "$OUT/estabelecimentos.csv")" "$(wc -l < "$OUT/empresas.csv")" "$(wc -l < "$OUT/simples.csv")" > "$OUT/recorte.json"
log "pronto: $(cat "$OUT/recorte.json")"
