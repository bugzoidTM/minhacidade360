#!/bin/sh
# Gera (ou atualiza) o recorte do mapa-base de uma cidade a partir do build diário da Protomaps — RODA NA VPS.
# Decisão do dono em 29/11/2026 (ADR 0003, opção A, leitura da ODbL aceita): dados do OpenStreetMap SEM alteração,
# separados dos dados das empresas, com atribuição e o próprio recorte disponível para baixar (LEIAME.txt).
#
#   sh gerar-recorte.sh <slug> <oeste,sul,leste,norte> [build AAAAMMDD]
#   ex.: sh gerar-recorte.sh teixeira-de-freitas -40.095,-17.66,-39.575,-17.20
#
# Saída: /root/minhacidade360-tiles/publico/<slug>.pmtiles (servido em /tiles/ pelo serviço mc360_tiles).
# Ferramenta: go-pmtiles (BSD-3) em /root/minhacidade360-tiles/bin, baixada do GitHub com o SHA-256 conferido.
# Fontes (OFL) e ícones (MIT) já ficam em publico/fonts e publico/sprites (ver docs/licenses/fontes-de-dados.md).
set -eu
SLUG="${1:?slug da cidade}"
BBOX="${2:?retângulo oeste,sul,leste,norte}"
BUILD="${3:-$(date -u +%Y%m%d)}"
T=/root/minhacidade360-tiles
case "$SLUG" in *[!a-z0-9-]*) echo "slug inválido" >&2; exit 1 ;; esac
tmp="$T/$SLUG.novo.pmtiles"
nice -n 10 "$T/bin/pmtiles" extract "https://build.protomaps.com/$BUILD.pmtiles" "$tmp" --bbox="$BBOX" --download-threads=2
"$T/bin/pmtiles" verify "$tmp"
mv "$tmp" "$T/publico/$SLUG.pmtiles"
chmod a+r "$T/publico/$SLUG.pmtiles"
echo "ok: $T/publico/$SLUG.pmtiles (build $BUILD, retângulo $BBOX) — atualize o LEIAME.txt com o build."
