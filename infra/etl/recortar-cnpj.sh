#!/bin/sh
# Recorte do CNPJ da Receita Federal para UM município (F1-01c). Autorização do dono em 29/11/2026
# ("sim, com atribuição à Receita"; MEI só quando o próprio dono reivindicar — o importador já o deixa de fora).
#
#   sh recortar-cnpj.sh <AAAA-MM> <codigo-municipio-RECEITA> <UF> <pasta-de-saida>
#   ex.: sh recortar-cnpj.sh 2026-11 3993 BA /root/minhacidade360-cnpj/2026-11-3993
#
# Baixa UM arquivo por vez da pasta pública da Receita (Nextcloud/WebDAV), guarda só as linhas do município e
# APAGA o arquivo baixado na hora. Saída (latin1, layout original, sem cabeçalho):
#   estabelecimentos.csv  (UF + município exatos)
#   empresas.csv          (só os CNPJ básicos dos estabelecimentos acima)
#   simples.csv           (idem; é dele que sai a marcação de MEI)
# O importador (`node dist/etl.js importar ... --est/--emp/--simples`) refaz o filtro com CSV de verdade: este
# recorte só reduz 7 GB para poucos MB. Roda com prioridade mínima de CPU e disco (VPS compartilhada).
# Endereço conferido em 29/11/2026 (pasta mensal publicada em 16/11/2026); o token de compartilhamento pode mudar:
# confira em https://arquivos.receitafederal.gov.br/index.php/s/gn672Ad4CF8N6TK?dir=/Dados/Cadastros/CNPJ
set -eu

MES="${1:?informe o mes AAAA-MM}"
MUN="${2:?informe o codigo do municipio na tabela da Receita}"
UF="${3:?informe a UF}"
OUT="${4:?informe a pasta de saida}"
TOKEN="${RFB_SHARE_TOKEN:-gn672Ad4CF8N6TK}"
BASE="https://arquivos.receitafederal.gov.br/public.php/dav/files/${TOKEN}/Dados/Cadastros/CNPJ/${MES}"

case "$MES" in [0-9][0-9][0-9][0-9]-[0-9][0-9]) ;; *) echo "mes invalido: $MES" >&2; exit 1 ;; esac
case "$MUN" in *[!0-9]*|'') echo "municipio invalido: $MUN" >&2; exit 1 ;; esac
case "$UF" in [A-Z][A-Z]) ;; *) echo "UF invalida: $UF" >&2; exit 1 ;; esac

umask 022
mkdir -p "$OUT"
TMP="$OUT/.baixando"
mkdir -p "$TMP"
trap 'rm -rf "$TMP"' EXIT
export LC_ALL=C
LENTO="nice -n 19 ionice -c3"

baixar() { # $1 = nome do arquivo
  echo "[recorte] $(date -u +%H:%M:%S) baixando $1"
  curl -fsS --retry 5 --retry-delay 20 --connect-timeout 30 -u "${TOKEN}:" -o "$TMP/$1" "$BASE/$1"
}

: > "$OUT/estabelecimentos.csv"
for i in 0 1 2 3 4 5 6 7 8 9; do
  f="Estabelecimentos$i.zip"
  baixar "$f"
  # "UF";"MUNICIPIO"; são colunas vizinhas (20 e 21): casamento exato, sem depender de ; dentro de aspas antes.
  $LENTO unzip -p "$TMP/$f" | $LENTO grep -F "\"$UF\";\"$MUN\";" >> "$OUT/estabelecimentos.csv" || true
  rm -f "$TMP/$f"
  echo "[recorte] estabelecimentos ate agora: $(wc -l < "$OUT/estabelecimentos.csv")"
done

# CNPJ básico = 1º campo ("XXXXXXXX").
cut -c2-9 "$OUT/estabelecimentos.csv" | sort -u > "$TMP/basicos.txt"
echo "[recorte] CNPJ basicos distintos: $(wc -l < "$TMP/basicos.txt")"

filtrar_por_basico() { # $1 = zip, $2 = saída (acrescenta)
  $LENTO unzip -p "$TMP/$1" | $LENTO awk 'NR==FNR { k[$0] = 1; next } (substr($0, 2, 8) in k)' "$TMP/basicos.txt" - >> "$2"
}

: > "$OUT/empresas.csv"
for i in 0 1 2 3 4 5 6 7 8 9; do
  f="Empresas$i.zip"
  baixar "$f"
  filtrar_por_basico "$f" "$OUT/empresas.csv"
  rm -f "$TMP/$f"
done
echo "[recorte] empresas: $(wc -l < "$OUT/empresas.csv")"

: > "$OUT/simples.csv"
baixar Simples.zip
filtrar_por_basico Simples.zip "$OUT/simples.csv"
rm -f "$TMP/Simples.zip"
echo "[recorte] simples: $(wc -l < "$OUT/simples.csv")"

chmod 0644 "$OUT"/*.csv
chmod 0755 "$OUT"
printf '{"mes":"%s","municipio_receita":"%s","uf":"%s","gerado_em":"%s","estabelecimentos":%s,"empresas":%s,"simples":%s}\n' \
  "$MES" "$MUN" "$UF" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
  "$(wc -l < "$OUT/estabelecimentos.csv")" "$(wc -l < "$OUT/empresas.csv")" "$(wc -l < "$OUT/simples.csv")" > "$OUT/recorte.json"
echo "[recorte] $(date -u +%H:%M:%S) pronto: $(cat "$OUT/recorte.json")"
