# ADR 0016 — MinhaCidade360 Explorer: reaproveitar componentes do God's Eye View

**Estado:** **Aceita — aprovada pelo dono em 30/11/2026** ("Aprovar e mesclar") · **Substitui:** ADR 0005 · **PRD:**
v1.1, Fase 1B (`docs/prd/MinhaCidade360_PRD_v1.1.md`) · **Quem decidiu:** dono

## Contexto

A ADR 0005 (28/11/2026) decidiu "ideias sim, código não" para o God's Eye View (GEV), com base apenas na leitura das
páginas do repositório; **nenhum código tinha sido baixado nem executado**. Em 30/11/2026 o dono pediu que o
diferencial do produto seja guia comercial + inteligência geoespacial + visualização imersiva + IA, aproveitando
**de fato** a tecnologia do GEV, sem serviço pago, sem vigilância e sem comprometer a Fase 1.

Fatos novos (30/11/2026, detalhes em `docs/poc/explorer-gev-levantamento.md`):

- GEV executado localmente (commit `92c28bf`), sem nenhuma chave; build de produção medido: **102 MB** de pasta,
  **21,6 MB** de JavaScript, maior pedaço 1,84 MB comprimido.
- O GEV **não é um bloco monolítico**: o `package.json` declara exports por componente e
  `scripts/package-boundaries.json` lista, para cada um, o fecho de módulos e as dependências externas. Ex.: o
  visualizador (`./application/viewer`) são 14 módulos + Cesium; o diretor de câmera (`./director`), 21 módulos sem
  dependência externa; o protocolo do link curto (`src/share/wire.js`) é puro.
- Licença: MIT ("Copyright (c) 2026 Bilawal Sidhu") **só para o código**; a nota anexada exclui dados e ativos de
  terceiros (vários não comerciais). Marca "God's Eye View" não pode nomear derivados.
- A cidade piloto segue em preparação (dados reais não aprovados); o mapa-base próprio (recorte PMTiles/OSM, ADR 0003)
  já está no ar na mesma origem.

## Decisão proposta

1. **Módulo independente `apps/explorer`** (Vue 3 + Vite + CesiumJS, a stack do próprio GEV), compilado como arquivos
   estáticos e servido em **`/explorar/...` na mesma origem** por um serviço próprio (nginx somente leitura, como o
   `mc360_tiles`). O guia (Next.js) **não muda** além de um link "Ver no Explorer"; nenhum byte de Cesium entra nas
   páginas do guia.
2. **Fork seletivo** do GEV (ver comparativo): copiar para `apps/explorer/vendor/gods-eye-view/` **só** o fecho dos
   exports aprovados, gerado pelo script `apps/explorer/scripts/sincronizar-gev.mjs` a partir do
   `package-boundaries.json` do commit fixado, com `LICENSE` original, `ORIGEM.json` (commit + SHA-256 por arquivo) e
   **lista de vetos** (CCTV, ALPR, voos, navios, satélites, rádio, militar, conflitos, notícias, voz por IA paga) que o
   teste reprova se aparecer. Alterações locais ficam em arquivos nossos, nunca dentro de `vendor/`.
3. **Dados:** o Explorer lê **só a API pública existente** (`/v1/cities/{city}`, `/boundary`, `/categories`,
   `/map/pins`, `/businesses/{slug}`), as mesmas rotas do mapa 2D — nenhum banco novo, nenhuma cópia de dados, nenhum
   dado não publicado. Rota nova, se precisar, sai das views públicas (ADR 0009).
4. **Mapa-base comercialmente seguro e sem terceiros:** o recorte PMTiles próprio (ADR 0003) desenhado em vetores no
   Cesium (ruas, água, áreas e prédios extrudados — altura do OSM quando houver, estimada e assim rotulada quando não),
   globo com a textura Natural Earth II embutida no CesiumJS e terreno elipsoidal. **Desligados por padrão:** Esri,
   Cesium ion, Google 3D Tiles, terreno Re:Earth, OSM tile server.
5. **Reaproveitado do GEV (alvo da prova de conceito):** visualizador e ritmo de renderização, entrada de cliques
   (`inputFor`), diretor de câmera (cenas v4 com âncoras e *easing*) para o voo até a empresa e o tour da cidade,
   protocolo do link curto (`wire.js`) com **tabela de campos nossa**, efeitos visuais. **Avaliados para depois:**
   meteorologia (código ok; fonte com licença comercial a escolher), Street Level (Panoramax/KartaView sem chave;
   cobertura na cidade a verificar). **Fora:** voz (depende de OpenAI/Gemini pagos) e todas as camadas vetadas.
6. **Alternativas obrigatórias:** botão 2D/3D (modo 2D do próprio Cesium); *fallback* automático para o mapa 2D do
   guia quando faltar WebGL2, quando o aparelho for fraco ou com `prefers-reduced-motion`/`?leve=1`; toda ação do
   Explorer tem equivalente no guia (lista e perfil) — 3D nunca é requisito.
7. **Rótulo de dado de teste:** marcadores de cidade fictícia/sintética exibem "DADO DE TESTE" no marcador e no
   cartão; a demonstração sobre Teixeira de Freitas usa cidade fictícia local até a cidade ser aberta.

## Comparativo das três formas de integrar

| Critério | A. Integração direta (dependência `gods-eye-view` fixada por commit) | **B. Fork seletivo (recomendado)** | C. Adaptador próprio (ADR 0005) |
|---|---|---|---|
| Reaproveitamento real do código | Alto | Alto (só o que é usado) | Nenhum (só ideias) |
| O que entra na árvore | Repositório inteiro (~200 MB) + 18 dependências de produção (mapillary-js, hls.js, webrtlsdr, eccodes-wasm…) | Fecho dos exports escolhidos + `cesium` (+ `kdbush` se usar agrupamento) | Só `cesium` |
| Licenças a auditar | Todas as do GEV, inclusive dados embarcados não comerciais | Só os arquivos copiados (verificados um a um) | Só Cesium |
| Camadas vetadas no pacote | Presentes (não usadas, mas distribuídas) | Ausentes, com teste que reprova | Ausentes |
| Atualizar com o original | Trocar o commit | Rodar o script de sincronização + testes | Manual (reescrever) |
| Risco de quebra (contrato "versão 0", ~centenas de commits/semana) | Alto a cada atualização | Médio, só nos arquivos copiados | Baixo |
| Instalação (o pnpm não roda scripts de dependência) | `git` dependency sem build; precisa do Vite config do GEV | Normal | Normal |

**Recomendação: B.** Aproveita o código de verdade, mantém fora o que o PRD veta e o que não é comercial, e a troca para A
fica barata (mudar o *alias* de `vendor/gods-eye-view` para o pacote) se um dia o GEV publicar versões estáveis.

## Resultado da prova de conceito (30/11/2026)

Feita na branch isolada, com a cidade FICTÍCIA `explorer-demo` da API local (limite real do IBGE de Teixeira de
Freitas, 40 empresas inventadas em 10 categorias, todas rotuladas "DADO DE TESTE"). Detalhes:
`docs/poc/explorer-gev-levantamento.md` (inventário e matriz) e `docs/qa/explorer/README.md` (medições e capturas).

- **Rota:** `/explorar/{cidade}` (+ `?e={empresa}`, `?v={visão}`, `?leve=1`), no padrão que o guia implementou
  (`/{cidade}`, `/{cidade}/mapa`, `/{cidade}/empresas/{slug}`). O guia mostra "Ver no Explorer 3D" no mapa e no perfil
  só nas cidades de `MC_EXPLORER_CIDADES` (vazio = Fase 1 intacta).
- **Do GEV, sem alteração:** 42 arquivos (visualizador, céu, diretor de câmera, `wire.js`) — só `cesium` como
  dependência. Entrada de cliques, camadas, efeitos e marcadores do original **não** entraram: dependem do adaptador de
  renderização dele (94–128 módulos) e dos estilos com nomes de vigilância.
- **Tamanho:** casca do Explorer 37 KB comprimidos; cena (Cesium + GEV) 1,34 MB comprimidos, baixada só no 3D; modo
  leve 52 KB. O GEV original: 21,6 MB de JS, maiores pedaços 1,84 + 1,85 MB comprimidos.
- **Cesium 1.138.0 fixado** (o mesmo do lockfile do GEV) com `pnpm.overrides` de `@cesium/widgets` 14.3.0 e
  `@cesium/engine` 22.3.0: sem isso o pnpm instala dois motores e o céu do GEV quebra.
- **CSP sem `'unsafe-eval'`:** o Knockout dos widgets do Cesium usa `eval` quando vira módulo; o build troca só essa
  expressão (plugin `knockoutSemEval`). A CSP do preview é a de produção e o E2E roda sob ela.
- **Testes:** 21 unitários (link, rota, aparelho, roteiro de câmera validado pelo validador do GEV, fork seletivo) +
  E2E em desktop e celular (abertura, lista → voo → cartão, link compartilhado e adulterado, 2D/3D, tour, modo leve
  sem baixar o Cesium, acessibilidade WCAG A/AA, nenhuma requisição para fora da nossa origem, link do guia).
- **Desempenho:** bom em desktop com GPU integrada; em celular de entrada o primeiro acesso é pesado (o Cesium sozinho
  são 1,34 MB comprimidos e o mapa-base é montado no aparelho). Aparelho sem aceleração gráfica recebe o aviso para a
  versão leve. Números e propostas de otimização no relatório de QA.

## Otimização para celular (30/11/2026, F1B-09)

Mapa-base num worker próprio que entrega malhas prontas (uma por classe, triangulação no aparelho), carga em duas
levas (z11 amplo, depois z14 perto das empresas), cena baixada junto com os dados, service worker que guarda só
`/explorar/assets` e `/explorar/cesium` (nunca API, empresas ou recorte) e `.gz` pronto no build. Celular emulado em
4G lento: ruas de 27,8 s → 12,3 s; 2ª visita 1,1 s até o 1º quadro. 4G típico: 3,5 s. O processamento acontece no
aparelho — nenhum banco derivado do OSM é gravado ou distribuído (ODbL: *Produced Work* com atribuição). Números em
`docs/qa/explorer/README.md`.

## Consequências

- Mais um serviço estático no stack (`mc360_explorer`, poucos MB de RAM); build do Explorer no mesmo `verify` e no CI.
- O Cesium traz ~80 MB descompactado no `node_modules`; no site, só o que o Explorer usa, carregado sob demanda.
- Medições, testes em desktop e celular e o *fallback* são condição para publicar (gate da Fase 1C).
- A ADR 0005 passa a "Substituída por 0016" se o dono aprovar.

## Decisão do dono (30/11/2026)

Aprovados o fork seletivo, o Explorer em `/explorar` e o PRD v1.1. **Continuam abertos:** o orçamento de desempenho
no celular (F1B-09) e a titularidade do God's Eye View antes de uso comercial. O Explorer ainda **não** está na VPS
(serviço `/explorar` = F1C-02).

### O que foi pedido ao dono

1. Aprovar o fork seletivo (B) e o Explorer em `/explorar` na mesma origem.
2. Aprovar a reorganização do PRD (Fases 1A, 1B, 1C) — proposta v1.1.
3. Ciente: titularidade a esclarecer antes do uso comercial (LICENSE = Bilawal Sidhu; rodapé do site = Halfpixel, Inc.).
