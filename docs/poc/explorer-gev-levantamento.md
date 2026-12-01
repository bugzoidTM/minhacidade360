# Explorer × God's Eye View — avaliação, inventário e matriz de licenças (30/11/2026)

**Estado:** prova de conceito pronta na branch isolada `claude/minhacidade360-explorer` — **aguardando aprovação do
dono; nada mesclado no master.** Pedido: diretriz estratégica do dono de 30/11/2026 (integração do God's Eye View).
Decisão proposta: ADR 0016. Planejamento: `docs/prd/MinhaCidade360_PRD_v1.1_proposta.md`. Medições e capturas:
`docs/qa/explorer/README.md`. Não é parecer jurídico.

## 1. O original executado localmente

| Item | Resultado |
|---|---|
| Repositório | `github.com/bilawalsidhu/gods-eye-view`, commit `92c28bffa04dceaecd9344d83a1dfd9462d0d120` (30/11/2026), clone raso em pasta isolada fora do repositório |
| Licença | MIT "Copyright (c) 2026 Bilawal Sidhu" + nota anexa: **dados e ativos de terceiros não são MIT** (o GitHub mostra `NOASSERTION` por causa da nota) |
| Instalação | `npm ci --ignore-scripts` (nenhum script de terceiro executado): 228 pacotes, 447 MB |
| Execução | Vite em `127.0.0.1:4173`, **sem nenhuma chave**: abre com imagem Esri + terreno Re:Earth; link de visão posicionou a câmera sobre Teixeira de Freitas |
| Modo dev | ~10 s até o DOM pronto, 248+ módulos, ~13,5 MB transferidos, 235 MB de heap JS |
| Build de produção | 23 s; pasta de **102 MB**; **21,6 MB** de JavaScript; maiores pedaços 1,84 MB + 1,85 MB comprimidos |
| Hosts externos citados no código | 380 |
| Tamanho do código | ~465 mil linhas em `src/` + `server/` (1.551 arquivos) |

## 2. Inventário dos componentes pedidos

O `package.json` do original declara exports por componente e `scripts/package-boundaries.json` lista o fecho de
módulos e as dependências externas de cada um (158 grupos). Foi isso que tornou viável o fork seletivo.

| Componente pedido | Export / módulos do GEV | Fecho | Externas | Situação no Explorer |
|---|---|---|---|---|
| Renderização do globo | `./application/viewer` (`createApplicationViewer`) | 14 | cesium | **Usado sem alteração** (céu, atmosfera, limite de afastamento, ritmo de quadros) |
| Câmeras cinematográficas | `./director` (documento de cena v7, âncoras, `playSceneQueue`, `sampleCameraMove`) | 21 | — | **Usado sem alteração**: abertura, voo até a empresa e tour são documentos de cena validados e tocados pelo executor do original |
| Compartilhamento de visualizações | `src/share/wire.js` (protocolo do link curto) | 1 | — | **Usado sem alteração** com tabela de campos nossa (o codec completo carrega o estado das camadas do GEV) |
| Efeitos visuais | `./ui/effects`, `bloom.js` | 12 | cesium | Não copiado: o pipeline do original é acoplado aos estilos dele (inclui "surveillance"/"thermal"); usamos o *bloom* do próprio Cesium |
| Navegação 3D | `./input` (`inputFor`) | 20 | cesium | Não copiado: exige o adaptador de renderização do GEV (`./render/cesium/unbound`, 94 módulos). Usamos o manipulador de eventos do Cesium |
| Sistema de camadas | `./ui/layers`, `./application/layers` | 64 / 876 | vue, cesium… | Não copiado (acoplado às camadas dele); camadas por categoria são nossas, mesma ideia |
| Marcadores geográficos | `./render/cesium/plugin` (draw sets) | 128 | cesium, pbf, kdbush… | Não copiado (pesado); primitivas de pontos do Cesium |
| Animações | `./render/motion`, `./render/recession` | — | — | Não necessário na PoC |
| Visualização meteorológica | `./render/weather`, `./weather/effects` | 2 | — | **Reaproveitável**; falta fonte de dados com licença comercial (Open-Meteo grátis é não comercial; NOAA GFS é domínio público, a avaliar) |
| Integração de fontes de dados | `server/providers/*`, `src/sources/*` | — | — | Não usado: o Explorer só lê a API pública do MinhaCidade360 |
| Comandos por voz | `./voice/*` | 86 | vue… | **Fora**: depende de OpenAI/Gemini (pago); Web Speech do navegador manda áudio ao fornecedor |
| Street Level | `./layers/street-level*` | 127 | mapillary-js… | Avaliar: Panoramax/KartaView sem chave (CC BY-SA), Mapillary com token gratuito; **cobertura em Teixeira de Freitas não verificada**; Google pago |
| Vigilância | `./layers/cctv`, `./layers/alpr`, voos, navios, satélites, rádio, militar | 87–166 | — | **Vetado** (PRD); a lista de vetos do script reprova a cópia |

**Copiado:** 42 arquivos do original (589 KB, incluindo os dados do céu) + o `LICENSE`; única dependência externa:
`cesium`. `apps/explorer/vendor/gods-eye-view/ORIGEM.json` guarda o commit e o SHA-256 de cada arquivo; o teste
`apps/explorer/test/fork-seletivo.test.ts` reprova arquivo alterado à mão, caminho vetado, import de outro pacote ou
falta do aviso de licença. Atualizar = `pnpm --filter @mc360/explorer run gev:sincronizar <clone>` + testes.

**Auditoria dos 42 arquivos copiados:** nenhum `XMLHttpRequest`, `WebSocket`, `sendBeacon`, `localStorage` ou URL de
terceiro; o único `fetch` (`src/data/bundledJson.js`) lê o catálogo de estrelas empacotado, da nossa própria origem. O
E2E confirma: nenhuma requisição sai de `127.0.0.1`.

## 3. Matriz de licenciamento

| Item | Licença | Uso comercial | Obrigação | Situação |
|---|---|---|---|---|
| Código do God's Eye View (42 arquivos) | MIT | Sim | Manter aviso + texto da licença | `vendor/gods-eye-view/LICENSE` + diálogo "Créditos e licenças" |
| Catálogo de estrelas Yale (BSC5, via CDS) | Domínio público | Sim | Agradecimento pedido pelo CDS | Nos créditos |
| Via Láctea ESO/S. Brunier (eso0932a, modificada) | CC BY 4.0 | Sim | Crédito + indicar alterações | Nos créditos; alterações descritas no README copiado |
| CesiumJS 1.138.0 (`@cesium/engine` 22.3.0, `@cesium/widgets` 14.3.0) | Apache-2.0 | Sim | Avisos | Política de licenças do projeto ✔ |
| Dependências do Cesium (draco3d, lerc, long, wasm-splats, protobufjs, zip.js, earcut, kdbush, topojson-client, dompurify, pako) | Apache-2.0 / BSD-3 / ISC / (MPL-2.0 OU Apache-2.0) / (MIT E Zlib) | Sim | Avisos | `scripts/check-licenses.mjs` ✔ |
| Vue 3.5.44, Vite, @vitejs/plugin-vue | MIT | Sim | Aviso | ✔ |
| pmtiles, pbf, @mapbox/vector-tile | BSD-3 | Sim | Aviso | ✔ (os mesmos do guia) |
| Natural Earth II (textura embutida no Cesium) | Domínio público | Sim | — | Nos créditos |
| Recorte OpenStreetMap/Protomaps (o do guia) | ODbL 1.0 | Sim | Atribuição; recorte disponível para baixar | Mesma leitura aceita pelo dono (ADR 0003): recorte sem alteração, separado dos dados das empresas |
| Limite municipal IBGE | Dado público | Sim | Fonte | Nos créditos |
| **Não usados (bloqueados)** | | | | |
| Esri World Imagery (padrão do GEV) | Termos Esri | Exige conta ArcGIS | — | Desligado |
| Google Photorealistic 3D Tiles / Street View | Termos Google (pago) | Pago; proibido cachear | — | Desligado |
| Cesium ion (terreno, OSM Buildings) | Termos Cesium | Plano gratuito não comercial | — | Desligado |
| Terreno Re:Earth (keyless) | CC BY 4.0 (dados) | Serviço sem SLA nem termos lidos | — | Desligado (terreno elipsoidal) |
| TeleGeography, Bhote Koshi, OpenSky, adsb, notícias, CCTV | NC / restritos / vigilância | Não | — | Não copiados (vetos) |
| Marca "God's Eye View" | Marca registrada | Não | Não usar nome/logo | Produto chama "MinhaCidade360 Explorer"; o nome do original só aparece na atribuição |

⚖️ Titularidade a esclarecer antes do uso comercial: LICENSE = Bilawal Sidhu; rodapé do site = Halfpixel, Inc.

## 4. Comparativo das formas de integrar

Na ADR 0016 (tabela "Comparativo"). Resumo: **fork seletivo** reaproveita o código de verdade com 42 arquivos e só o
Cesium como dependência; **integração direta** traria o repositório inteiro (~200 MB) e 18 dependências de produção,
inclusive dados não comerciais e as camadas vetadas; **adaptador próprio** não reaproveita nada.

## 5. Achados técnicos

- **Duas cópias do motor do Cesium:** o `cesium@1.138.0` pede `@cesium/widgets@^14.3.0` e o pnpm resolveu 14.5.0, que
  traz `@cesium/engine@24` além do 22.3.0. O `Viewer` (widgets) e o resto (engine) passaram a usar instâncias
  diferentes e o céu do GEV quebrou ("maximum cube map size (0)"). Corrigido com `pnpm.overrides` fixando
  `cesium>@cesium/widgets` 14.3.0 e `cesium>@cesium/engine` 22.3.0 (as versões do lockfile do próprio GEV).
- **Knockout × CSP:** os widgets do Cesium trazem o Knockout, que faz `(0,eval)("this")` quando roda como módulo. Sem
  `'unsafe-eval'` (a nossa CSP) o Explorer não abria. Corrigido no build (plugin do Vite troca só essa expressão por
  `globalThis`); o teste E2E roda sob a CSP de produção.
- **Prédios:** o recorte tem poucos prédios mapeados (351 na área urbana em z14); ruas (3,3 mil trechos) e quadras são o
  que dá forma à cidade. Prédio sem altura no OSM aparece com 6 m (estimativa declarada nos créditos).
- **Celular:** o peso está no Cesium (1,34 MB comprimidos) e em montar a geometria do mapa-base nos workers; ver as
  medições e as propostas de otimização em `docs/qa/explorer/README.md`.
