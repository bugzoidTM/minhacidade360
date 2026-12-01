# MinhaCidade360 Explorer — evidências da prova de conceito (F1B)

**30/11/2026 · branch isolada `claude/minhacidade360-explorer` · aguardando aprovação do dono.** Decisão proposta:
ADR 0016. Inventário e licenças: `docs/poc/explorer-gev-levantamento.md`.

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
| `celular-4g-cpu4x-1-visao-geral.png`, `-3-empresa.png` | O mesmo no celular (Pixel 7) |
| `desktop-software-1-visao-geral.png` | Sem placa de vídeo (WebGL por software): mesmo desenho, a 1–4 quadros/s; o aviso "A visão 3D está lenta… usar a versão leve" aparece ~11 s após a abertura (confirmado na medição, `avisoDeLentidao: true`) |
| `celular-5-modo-leve.png` | Versão leve (`?leve=1`): caminho para o guia e lista, sem baixar o Cesium |

## Testes

- **Unitários (21, `apps/explorer/test`)**: link compacto (ida e volta, adulterado, truncado, fora de faixa, slug
  inválido); rota no padrão do guia; regras do aparelho (WebGL2, memória, economia de dados, `?leve=1`); roteiros de
  câmera validados pelo **validador do próprio God's Eye View** e tocados pelo executor dele (ordem e cancelamento);
  ladrilhos; fork seletivo (manifesto SHA-256, licença MIT presente, só Cesium como dependência, vetos de vigilância).
- **Site (`apps/web/test/explorer.test.ts`)**: o link "Ver no Explorer 3D" só existe com `MC_EXPLORER_CIDADES`.
- **E2E (`apps/e2e/tests/10-explorer.spec.ts`, desktop + Pixel 7, build de produção sob a CSP de produção, WebGL por
  software)**: abertura com 40 marcadores e ruas, sem nenhuma requisição externa; lista → voo → cartão com selo e link
  certo para o guia; link compartilhado restaura câmera (±10 m), camadas e empresa, e link adulterado cai na visão
  padrão; 2D↔3D sem perder a cidade; tour começa, seleciona e para; modo leve não baixa o Cesium; axe WCAG A/AA sem
  violações (3D, créditos e modo leve) e "pular para a lista" pelo teclado; link do guia para o Explorer.

## Desempenho

Medido com `apps/e2e/scripts/medir-explorer.mjs` (Playwright, build de produção servido localmente; resultados
brutos em `medicoes.json`). "Celular" = Pixel 7 emulado com CPU 4× mais lenta e 4G lento (1,6 Mbit/s, 150 ms).

| Cenário | 1º quadro (desde a navegação) | Ruas e quadras visíveis | Quadros/s no tour | Heap JS | Transferido |
|---|---|---|---|---|---|
| Desktop, GPU Intel UHD 630, 1440×900 (navegador sem janela) | 1,0 s | 2,5 s | 23–27 | 61 MB | 2,18 MB |
| Desktop sem placa (WebGL por software, como o CI) | 1,4 s | 4,2 s | 2–4,5 → **aviso de versão leve** | 36 MB | 2,19 MB |
| Celular Pixel 7, CPU 4×, 4G lento (1,6 Mbit/s) | **11,0 s** | **27,8 s** | 57–60 | 65 MB | 2,13 MB |
| Versão leve (`?leve=1`), celular | — | — | — | — | **0,05 MB** |

Comparação com o God's Eye View original: 21,6 MB de JavaScript no build (maiores pedaços 1,84 + 1,85 MB
comprimidos) e 235 MB de heap no modo dev; o Explorer baixa 1,34 MB comprimidos de JavaScript da cena, só no 3D.

Otimizações já aplicadas nesta prova: recorte baixado em paralelo com o Cesium (celular: recorte de 27,6 s → 15,3 s),
raio de detalhe ajustado às empresas, quadras sem duplicar a visão ampla e ruas locais em linha simples.

### Leitura

- **Desktop com GPU integrada:** atende (primeiro quadro em ~1 s, ruas completas em ~2,5 s). Em navegador sem
  janela (como medido aqui) a contagem de quadros fica em ~18/s a 1440×900; no navegador do app, com janela, o tour
  rodou a ~40 quadros/s em 1280×800 e ~60 parado. A medição oscila com a carga da máquina (outras rodadas: 17–19 q/s e ruas em 3,7–5 s).
- **Celular de entrada, primeiro acesso em 4G lento:** pesado. O Cesium sozinho são 1,34 MB comprimidos (~7 s só de
  transferência nessa rede) e o mapa-base é montado no próprio aparelho. Depois de pronto, roda a 40–55 quadros/s.
- **Sem aceleração gráfica:** 1–5 quadros/s; o Explorer detecta e oferece a versão leve (não troca sozinho).
- **Versão leve:** 52 KB.

### Otimizações propostas (antes da 1C)

1. **Cache do Explorer no aparelho** (service worker próprio para `/explorar/assets` e `/explorar/cesium`, como a PWA
   do guia faz com a casca): da 2ª visita em diante, o Cesium não é baixado de novo.
2. **Mapa-base pré-montado no servidor** (geometria pronta, gerada do mesmo recorte na hora de publicar), em vez de
   montar 3 mil trechos de rua no celular — exige confirmar a leitura da ODbL para esse arquivo derivado.
3. **Brotli no nginx** (~15–20% menor que gzip) e HTTP/2 (já no Traefik).
4. **Detalhe progressivo**: vias principais primeiro, ruas locais e quadras depois (hoje já aparecem por partes).

Orçamento do PRD v1.1 (F1B-09) a decidir pelo dono com estes números.
