# PoC F0-06 — mapa 3D (CesiumJS / God's Eye View): avaliação

**Resultado: viável tecnicamente, não recomendado agora.** A decisão fica para a Fase 4 (ADR 0005). O spike vive
na **branch isolada** `poc/f0-06-3d-cesium` (`05-projetos/minhacidade360/poc/3d-cesium/`), **que não deve ser mesclada**.

## Medições (navegador integrado, 28/11/2026)

| Item | Valor |
|---|---|
| CesiumJS | 1.147.0, Apache-2.0 (pacote npm descompactado: 80 MB) |
| Carga pelo CDN | 4 arquivos, **~1,6 MB comprimidos** (≈ 1,5× o MapLibre) |
| 1º quadro após o script | **188 ms** (desktop; celular fraco **não medido**) |
| Hosts contatados | `cdn.jsdelivr.net` e o servidor local — **nenhum** Cesium ion, Google ou tile de terceiros |
| O que mostra | Limite municipal (IBGE) + 40 caixas 3D (mesma fonte de dados do 2D) |
| O que NÃO mostra | Terreno, prédios reais ou imagem de satélite (exigiriam serviço pago ou dados que não temos) |

## Cobertura e custos

| Caminho | Cobertura em Teixeira de Freitas | Custo / termos |
|---|---|---|
| Prédios do OSM (extrusão) | **~2,9 mil prédios** no retângulo da cidade (OSM, 28/11/2026) ⇒ quase vazio | Grátis (ODbL) |
| Google Photorealistic 3D Tiles | **Não verificada** (página de cobertura do Google: 404; verificar exige chave com cobrança) | Chave + cobrança; **proibido** cachear/offline/derivar; atribuição obrigatória |
| Cesium ion — Community | Terreno e prédios globais (OSM Buildings) | **Uso pessoal/não comercial** (FAQ fala também em "desenvolvimento comercial exploratório": contradição a esclarecer) |
| Cesium ion — Commercial | idem | **US$ 149/mês** (individual) ou US$ 524/mês (equipe) |

## God's Eye View

Stack Vue/Cesium, escopo enorme e **dados não comerciais** em vários pacotes; marca restrita; titularidade
ambígua. **Nenhum código foi baixado ou executado.** Detalhes: `docs/licenses/gods-eye-view.md`.

## Recomendação

1. 2D é o produto; 3D nunca é requisito.
2. **Não** adotar o God's Eye View (reaproveitar ideias).
3. Na F4, **só se houver demanda medida**: adaptador próprio CesiumJS sob demanda, com *fallback* 2D; sem Google/ion
   até haver orçamento e termos aprovados; alternativa leve: extrusão no MapLibre onde houver altura de prédios.
4. Antes de qualquer 3D público: auditoria de licença e *benchmark* em celular de entrada (gate F4).
