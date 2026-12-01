# MinhaCidade360 Explorer — evidências da prova de conceito (F1B)

**30/11/2026 · aprovada pelo dono e mesclada no master (ainda não está na VPS).** Decisão: ADR 0016 (aceita). Inventário e licenças: `docs/poc/explorer-gev-levantamento.md`.

Tudo com a cidade FICTÍCIA `explorer-demo` da API local: limite oficial do IBGE de Teixeira de Freitas (dado público) e
40 empresas inventadas ("… Fictícia …", fonte `sintetico`), rotuladas **DADO DE TESTE** na faixa do topo, no rótulo do
marcador, na lista e no cartão. Nenhum dado real, nenhum serviço pago, nenhuma requisição para fora da nossa origem.

## Como ver no PC

```
pnpm --filter @mc360/api run dev:local          # API local (127.0.0.1:4360) com a cidade explorer-demo
pnpm --filter @mc360/explorer run dev           # Explorer em http://127.0.0.1:5360/explorar/explorer-demo
```

Build de produção com a CSP de produção: `pnpm --filter @mc360/explorer run build` e
`MC_API_URL=http://127.0.0.1:4360 pnpm --filter @mc360/explorer exec vite preview` (porta 4364). A primeira execução
baixa o recorte de ruas público do staging para `apps/explorer/.cache/` (o mesmo do guia, ODbL).

## Capturas

| Arquivo | O que mostra |
|---|---|
| `desktop-gpu-1-visao-geral.png` | Abertura concluída: ruas do recorte próprio, quadras, marcadores por categoria, faixa de dado de teste, camadas e lista |
| `desktop-gpu-2-tour.png` | Tour da cidade (diretor de câmera do God's Eye View) |
| `desktop-gpu-3-empresa.png` | Empresa escolhida na lista: voo, rótulo e cartão com "Ver perfil completo no guia" |
| `desktop-gpu-4-2d.png` | Mesma visão em 2D |
| `celular-4g-cpu4x-1-visao-geral.png`, `-3-empresa.png` | O mesmo no celular (Pixel 7, 4G lento) |
| `desktop-software-1-visao-geral.png` | Sem placa de vídeo (WebGL por software): mesmo desenho, a 1–4 quadros/s; o aviso "A visão 3D está lenta… usar a versão leve" aparece ~11 s após a abertura (confirmado na medição, `avisoDeLentidao: true`) |
| `celular-5-modo-leve.png` | Versão leve (`?leve=1`): caminho para o guia e lista, sem baixar o Cesium |

## Testes

- **Unitários (25, `apps/explorer/test`)**: link compacto (ida e volta, adulterado, truncado, fora de faixa, slug
  inválido); rota no padrão do guia; regras do aparelho (WebGL2, memória, economia de dados, `?leve=1`); roteiros de
  câmera validados pelo **validador do próprio God's Eye View** e tocados pelo executor dele (ordem e cancelamento);
  malhas do mapa-base (WGS84, triangulação com buraco, prédio com teto e paredes, ladrilho real do recorte); ladrilhos;
  fork seletivo (manifesto SHA-256, licença MIT presente, só Cesium como dependência, vetos de vigilância).
- **Site (`apps/web/test/explorer.test.ts`)**: o link "Ver no Explorer 3D" só existe com `MC_EXPLORER_CIDADES`.
- **E2E (`apps/e2e/tests/10-explorer.spec.ts`, desktop + Pixel 7, build de produção sob a CSP de produção, WebGL por
  software)**: abertura com 40 marcadores e ruas, sem nenhuma requisição externa; lista → voo → cartão com selo e link
  certo para o guia; link compartilhado restaura câmera (±10 m), camadas e empresa, e link adulterado cai na visão
  padrão; 2D↔3D sem perder a cidade; tour começa, seleciona e para; modo leve não baixa o Cesium; axe WCAG A/AA sem
  violações (3D, créditos e modo leve) e "pular para a lista" pelo teclado; link do guia para o Explorer; cache do
  aparelho só com `/explorar/assets` e `/explorar/cesium` (nunca API, empresas ou recorte). 18 testes (9 × 2 aparelhos).

## Desempenho (30/11/2026, depois da otimização para celular)

Medido com `apps/e2e/scripts/medir-explorer.mjs` (Playwright, build de produção servido localmente; resultados
brutos em `medicoes.json`). "Celular" = Pixel 7 emulado com CPU 4× mais lenta. "2ª visita" = mesma pessoa voltando,
com o cache do aparelho preenchido (service worker + cache HTTP do recorte).

| Cenário | 1º quadro | Ruas e quadras visíveis | Quadros/s no tour | Transferido | 2ª visita: 1º quadro / ruas / transferido |
|---|---|---|---|---|---|
| Desktop, GPU Intel UHD 630, 1440×900 (sem janela) | **1,1 s** | **2,3 s** | 27–30 | 1,34 MB | 0,6 s / 1,7 s / 0 MB |
| Celular, **4G típico** (9 Mbit/s, 70 ms) | **3,5 s** | **5,1 s** | 58–60 | 1,34 MB | 0,8 s / 3,3 s / 0 MB |
| Celular, **4G lento** (1,6 Mbit/s, 150 ms) | **10,8 s** | **12,3 s** | 38–60 | 1,34 MB | **1,1 s / 7,0 s / 0,01 MB** |
| Sem placa de vídeo (WebGL por software, como o CI) | 1,3 s | 3,3 s | 1,5–7 → **aviso de versão leve** | 1,34 MB | — |
| Versão leve (`?leve=1`), celular | — | — | — | **0,05 MB** | — |

**Antes desta otimização** (mesma máquina e método): celular em 4G lento com ruas em **27,8 s** e 2,13 MB transferidos;
desktop sem janela a 17–27 quadros/s.

### O que foi otimizado (F1B-09)

1. **Mapa-base em worker com malhas prontas** (`src/cena/mapaBase.worker.ts` + `src/cena/malha.ts`): o worker baixa e
   decodifica os ladrilhos, triangula quadras e prédios (earcut) e entrega vértices no globo + índices; a cena junta
   cada classe num único primitivo (antes: ~4 mil geometrias montadas uma a uma pelo Cesium). Ruas em 12,3 s em vez
   de 27,8 s no celular em 4G lento; o desktop sem janela foi de ~18 para ~29 quadros/s (menos objetos a desenhar).
2. **Carregamento progressivo**: 1ª leva = visão ampla em **z11** (vias principais e água, 16 ladrilhos em vez de 49 em
   z12); 2ª leva = detalhe perto das empresas. Recorte baixado: 336 KB em vez de 594 KB.
3. **Cena baixada junto com os dados**: o pedaço do Cesium começa a baixar assim que o aparelho passa na avaliação,
   em paralelo com a API; aviso "Carregando a visão 3D…" até o 1º quadro.
4. **Cache seguro no aparelho** (`public/sw.js`): só `/explorar/assets/` (nomes com hash) e `/explorar/cesium/`;
   **nunca** a página, a API, os dados de empresas ou o recorte; build novo apaga o cache antigo. Teste E2E confere
   que o cache só contém esses caminhos.
5. **Compressão**: `.gz` de nível máximo gerado no build (9,15 → 3,00 MB) e entregue pronto pelo nginx
   (`gzip_static`). Brotli fica para quando o proxy suportar (o nginx padrão não tem o módulo).

### Pré-processamento × ODbL

O recorte é o **mesmo arquivo** distribuído pelo guia (ODbL, disponível para baixar em `/tiles/LEIAME.txt`). As malhas
são geradas **no aparelho de quem abre**, a cada visita, para desenhar o mapa — é uma *Produced Work* (a imagem), com a
atribuição "© OpenStreetMap" visível. Nenhum banco derivado do OSM é gravado na VPS, publicado ou guardado no cache
(o service worker não guarda o recorte nem as malhas). Se um dia valer a pena pré-montar no servidor, esse arquivo
seria um *Derivative Database* em uso público: teria de ser oferecido sob a ODbL junto com o recorte (sem dados de
empresas dentro) — não foi necessário.

### Leitura para a F1B-09 (orçamento do PRD v1.1: 1º quadro ≤ 3 s no desktop e ≤ 6 s no celular emulado)

- Desktop: ✅ (1,1 s). JS da cena ≤ 3 MB comprimidos: ✅ (1,34 MB). Quadros/s ≥ 30 com GPU integrada: ✅ no navegador
  com janela (~40–60 medidos no navegador do app); 27–30 no navegador sem janela.
- Celular em 4G típico: ✅ (3,5 s). Celular em **4G lento na 1ª visita: ❌ 10,8 s** — limite da rede: só o Cesium leva
  ~6,7 s a 1,6 Mbit/s. Da 2ª visita em diante: ✅ 1,1 s.
- Proposta de orçamento para o dono decidir: **≤ 6 s em 4G típico; ≤ 12 s em 4G lento na 1ª visita e ≤ 3 s nas
  seguintes**, com o aviso de carregamento e a versão leve sempre disponíveis.
