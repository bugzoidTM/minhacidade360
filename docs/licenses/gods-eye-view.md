# God's Eye View — análise de licença e reaproveitamento

> **Atualização 30/11/2026 (proposta, branch isolada):** o código foi baixado, executado localmente e auditado no
> commit `92c28bf`; a proposta da ADR 0016 reaproveita 42 arquivos por **fork seletivo** (visualizador, céu, diretor de
> câmera, link compacto). Inventário, matriz de licenças e achados: `docs/poc/explorer-gev-levantamento.md`. O texto
> abaixo é a leitura original de 28/11, mantida como registro.

**Leitura de 28/11/2026** (páginas web; **nenhum código foi baixado nem executado**). Repositório:
`github.com/bilawalsidhu/gods-eye-view`. Não é parecer jurídico.

## Resumo executivo

| Pergunta | Resposta |
|---|---|
| Posso reutilizar o código? | **Sim, em tese** (MIT), preservando o aviso de copyright e o texto da licença. **Não é recomendável**: stack incompatível e escopo fora de propósito |
| Os dados vêm junto? | **Não.** O próprio LICENSE diz que a MIT cobre só o código; os dados de terceiros têm termos próprios, vários **não comerciais** |
| Posso usar o nome/logo? | **Não.** "God's Eye View™" é marca (Metaversity LLC, licenciada à Halfpixel, Inc.); derivado precisa de nome e logo próprios e não pode se apresentar como oficial |
| Há dúvida de titularidade? | **Sim:** LICENSE = "Copyright (c) 2026 Bilawal Sidhu"; rodapé do site = "© 2026 Halfpixel, Inc." ⚖️ esclarecer antes de uso comercial |
| Decisão | **Reaproveitar ideias, não código** (ADR 0005) |

## Licença

MIT. Exigência: manter aviso de copyright + texto da licença em cópias ou partes substanciais; "as is", sem garantia.

## Stack (package.json, .env.example, compose.yaml)

Vue 3.5 + Pinia + vue-i18n; Vite 6; **Cesium ^1.124**; servidor Node próprio (`server/`); h3-js, satellite.js,
mapillary-js, hls.js, WebRTL-SDR etc.; Node `>=24.14.0 <25 || >=26 <27`; Docker com um serviço em `127.0.0.1:4173`.
**Sem MapLibre, sem React.** 18 arquivos `*.test.mjs`; 5.807 commits; ~67 mil estrelas.

## Fontes de dados do `DATA_SOURCES.md` (resumo; arquivo de 254 mil caracteres, lido em parte)

- **Abertas com atribuição** (CC BY 4.0, ODbL, domínio público/CC0): NOAA, ECMWF, Open-Meteo, USGS, NASA FIRMS/GIBS,
  OSM/OpenFreeMap/Overture, Natural Earth, Wikidata, Mapillary/KartaView/Panoramax (CC BY-SA), SMTR-Rio (CC BY 4.0).
- **Não comerciais ou restritas:** TeleGeography (CC BY-NC-SA), Bhote Koshi (CC BY-NC), iNaturalist (padrão CC BY-NC),
  S2 Underground (CC BY-NC-SA), OpenSky (pesquisa), Google News RSS (uso pessoal), adsbdb (sem cópia), feeds sem licença publicada.
- **Chave/cobrança:** Google Maps/Street View/Places, TomTom, OpenAI/Gemini, Liveuamap, World News API.
- **Vigilância/escopo vetado pelo PRD:** câmeras de trânsito, leitores de placa (ALPR), aviação/navios/satélites, conflitos.

## Pontos de atenção técnicos

- `GOOGLE_MAPS_API_KEY`, `CESIUM_ION_TOKEN` e `MAPILLARY_CLIENT_TOKEN` são **expostos ao navegador por design** —
  padrão não adotado aqui (chaves de terceiros ficam no servidor).
- Voz: captura de tela pode ser enviada à OpenAI; log de depuração de voz sem expiração (conteúdo off por padrão).
- Alguns feeds usam HTTP sem TLS.

## Não lido

`ATTRIBUTION.md`, `THIRD_PARTY_NOTICES.md`, `docs/`, `src/`, `server/`, `README` completo, `Dockerfile`; trechos
de ~100 mil caracteres do `DATA_SOURCES.md` só por resumo; data do último commit e linguagens. Antes de **qualquer**
reuso de código: auditar `src/` e `server/` (chaves, telemetria) e ler `THIRD_PARTY_NOTICES.md`.

## Reaproveitamento adotado

| Ideia do GEV | No MinhaCidade360 |
|---|---|
| Camadas modulares | Módulos por domínio e adaptadores de mapa (2D/3D consomem o mesmo endpoint geográfico) |
| Compartilhar a visão por URL | Rotas estáveis `/{uf}/{slug}/empresas/{slug}` e (F1) `?bbox=` |
| Tours/câmera | F4 (opcional) |
| Testes de contrato por fonte | Fixtures sintéticas + paridade/mutações |
