# PoC F0-06 — mapa 2D (MapLibre) sem API paga

**Resultado: aprovada tecnicamente** (verificada no navegador integrado em 28/11/2026). Código:
`apps/web/src/app/prototipo/busca/MapView.tsx` (+ `ResultsPane.tsx`).

## O que roda

- **MapLibre GL JS 6.20 (BSD-3-Clause)**, estilo próprio **sem nenhuma fonte de tiles**: fundo liso, **limite
  municipal oficial do IBGE** (polígono de 341 pontos) e **pontos próprios** em GeoJSON.
- **Agrupamento** (*clusters*) nativo do MapLibre (`cluster: true`), cores/tamanhos por contagem; clique no grupo
  aproxima. **Pin** amarelo com contorno escuro; selecionado ganha anel. Atribuição: "Limite municipal: IBGE · Pontos fictícios".
- **Carregamento sob demanda:** o MapLibre (~1,1 MB) só é baixado quando a pessoa chega ao mapa (`next/dynamic`).
- **Lista e mapa sincronizados:** "Ver no mapa" seleciona e centraliza; clicar no pin destaca e rola até o cartão.
- **Mapa indisponível não impede o uso** (F1-04): sem WebGL, mostra um aviso e a lista segue completa; resultados
  sem localização precisa (precisão `bairro`/`desconhecida`) aparecem **só na lista**, explicado no cartão.
- **Alternativa por lista para toda ação do mapa** (acessibilidade, PRD §8). O mapa não é operável por teclado
  além do pan/zoom do MapLibre; por isso nada que só exista no mapa.

## Verificações feitas

| Verificação | Resultado |
|---|---|
| Hosts contatados pelo mapa | Somente a própria origem (worker em `/vendor/maplibre/`) |
| Pins dentro do limite oficial | Teste: todos os 28+ pontos fictícios passam `pointInArea` |
| Eventos `style.load`/`load` | Disparam; `styleLoaded: true` (log de diagnóstico, removido) |
| Seleção lista→mapa, clusters, zoom | Interação manual no navegador integrado |
| CSP | `worker-src 'self' blob:`, `connect-src 'self'` (sem hosts de terceiros) |

## Achados/armadilhas (para a F1)

1. **Turbopack × MapLibre 6:** o worker não carregava (URL derivada de `import.meta.url`); resolvido servindo o
   worker da nossa origem (`scripts/copy-maplibre-worker.mjs` + `setWorkerUrl`). Arquivos `*-shared.mjs` do pacote 6.20
   vêm **vazios** e não são usados.
2. **CSS:** `.maplibregl-map { position: relative }` anulava o `position: absolute` do contêiner (altura 0). Corrigido por especificidade.
3. **Painel do navegador oculto pausa `requestAnimationFrame`:** o mapa "não carrega" sem erro. Não é bug do código.

## Não coberto

Desempenho com ≥ 10 mil perfis (F1-03: carregamento por *viewport*), mapa-base (decisão do dono, ADR 0003),
celular de entrada, teclado/leitor de tela sobre o canvas, impressão.
