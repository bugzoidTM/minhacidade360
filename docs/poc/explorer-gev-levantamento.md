# Explorer × God's Eye View — levantamento em andamento (30/11/2026)

**Estado:** rascunho de trabalho da branch isolada `claude/minhacidade360-explorer` (NÃO mesclar sem aprovação do dono).
Reavalia a ADR 0005 a pedido do dono ("Diretriz estratégica — integração do God's Eye View").

## Feito

- Clone raso do original em pasta isolada (fora do repositório), commit `92c28bffa04dceaecd9344d83a1dfd9462d0d120`
  (30/11/2026). Licença: MIT "Copyright (c) 2026 Bilawal Sidhu" + nota de que **dados e ativos de terceiros não são
  MIT** (TeleGeography CC BY-NC-SA, Bhote Koshi CC BY-NC, OSM ODbL etc.). O GitHub marca `NOASSERTION` por causa
  dessa nota anexada.
- `npm ci --ignore-scripts` (228 pacotes, 447 MB; scripts com instalação: esbuild, fsevents, puppeteer, vue-demi).
- **Executado localmente** (Vite, `127.0.0.1:4173`, sem nenhuma chave): abre com imagem Esri + terreno Re:Earth;
  câmera posicionada sobre Teixeira de Freitas pelo link (`#v=2&lat=-17.535&lon=-39.742&alt=6000…`).
  Medido no dev: ~10 s até DOMContentLoaded, 248+ módulos, ~13,5 MB transferidos, 235 MB de heap JS (Intel UHD 630).
- **Build de produção:** 23 s; `dist` de **102 MB**; JS total **21,6 MB**; maior pedaço 5,5 MB (1,84 MB gzip);
  `egm96-universal` 2,8 MB (1,85 MB gzip).
- 380 hosts externos distintos citados em `src/` + `server/`.

## Inventário (de `scripts/package-boundaries.json` do original: 158 grupos; módulos = fecho transitivo)

| Componente pedido | Export do GEV | Módulos | Dependências externas | Avaliação preliminar |
|---|---|---|---|---|
| Globo / visualizador | `./application/viewer` (`createApplicationViewer`) | 14 | cesium | **Reaproveitável** (céu, atmosfera, ritmo de renderização) |
| Montagem da aplicação | `./application` (`createApplication`) | 302 | vue, pinia, vue-i18n | Arrasta a UI das *Stories*; usar só o padrão |
| Entrada / clique | `./input` (`inputFor`) | 20 | cesium | **Reaproveitável** |
| Câmera cinematográfica | `./director` (cena v4: âncoras + tomadas + easing) | 21 | — | **Reaproveitável** (tour pelas empresas) |
| Compartilhar por URL | `./share/view-codec`, `./share/link-path` | 21 + 1 | — | Reaproveitável; formato carrega estado do GEV inteiro |
| Efeitos visuais | `./ui/effects`, `./ui/effects/bloom` | 12 | cesium | Reaproveitável |
| Meteorologia (efeito) | `./render/weather`, `./weather/effects` | 2 | — | Código ok; **fonte de dados a decidir** (Open-Meteo grátis é não comercial) |
| Geo / céu | `./geo`, `./sky` | 9 / 4 | — | Reaproveitável |
| Camadas (painel) | `./ui/layers` | 64 | vue | Avaliar |
| Mapas | `./maps/*` | 106 | cesium, pbf, vector-tile, kdbush | Esri = conta ArcGIS p/ uso comercial; tile.openstreetmap.org vetado (ADR 0003) |
| Street Level | `./layers/street-level*` | 127 | mapillary-js… | Panoramax/KartaView sem chave (CC BY-SA); Google pago; **cobertura em TF a verificar** |
| Voz | `./voice/*` | 86 | vue… | Depende de OpenAI/Gemini (**pago**) → fora |
| CCTV, ALPR, voos, navios, satélites, rádio | `./layers/cctv`, `./layers/alpr`… | 87–166 | — | **Vetado** (vigilância/escopo) |

## Rumo da prova de conceito (a implementar)

- `apps/explorer` (Vue + Vite + CesiumJS); **fork seletivo** dos exports acima em `vendor/` com LICENSE, commit de
  origem e SHA-256 por arquivo, gerado a partir do `package-boundaries.json` (troca para dependência direta = mudar
  o alias).
- Mapa-base: **o próprio recorte PMTiles/OSM** (ADR 0003, mesma origem) desenhado como vetores no Cesium (ruas,
  água, prédios extrudados com altura marcada como estimativa) + Natural Earth embutido no Cesium. Sem Esri, ion,
  Google ou terreno de terceiros (elipsoide).
- Dados: API existente (`/v1/cities/{city}/boundary`, `/map/pins`, `/categories`, `/businesses/{slug}`). Teixeira
  de Freitas segue em preparação → demonstração com **cidade fictícia local** sobre a área de TF (padrão da
  `mapa-local` em `apps/api/dev/dev-local.ts`), marcadores rotulados "DADO DE TESTE"; limite oficial do IBGE já
  versionado em `data/ibge/malha-2931350-maxima.geojson`.
- Pendentes: PoC, 2D/3D, URL, *fallback* para aparelho fraco, testes desktop/celular, medição, ADR nova,
  comparativo (direta × fork seletivo × adaptador próprio), proposta de PRD v1.1 (Fases 1A/1B/1C), demonstração.
