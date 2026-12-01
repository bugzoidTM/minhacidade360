# ADR 0005 — Mapa 3D opcional (CesiumJS e God's Eye View)

**Estado:** **Substituída pela ADR 0016** (30/11/2026: Explorer com fork seletivo do God's Eye View, PRD v1.1 Fase 1B). Era: Proposta · **Requisitos:** F0-06, F4-01, F4-02

## Contexto e evidências (28/11/2026)

- **God's Eye View** (MIT, "Copyright (c) 2026 Bilawal Sidhu"): Vue 3 + Pinia + Vite + **Cesium 1.124** + servidor
  Node próprio; 5,8 mil commits; dezenas de camadas (voo, navio, satélite, câmeras, ALPR, conflitos, voz via
  OpenAI). **Incompatível** com a nossa stack (Next/React/MapLibre) e **fora de propósito** — algumas camadas
  (ALPR, câmeras, rastreio) o PRD veta. MIT cobre só o código; vários dados são **não comerciais**. A marca
  "God's Eye View™" não pode ser usada por derivados. Relatório: `docs/licenses/gods-eye-view.md`.
- **CesiumJS** 1.147.0, Apache-2.0, 80 MB descompactado. **Spike** (branch `poc/f0-06-3d-cesium`): renderiza o
  limite do município e 40 pontos 3D **sem Cesium ion, sem Google e sem imagem**, ~1,6 MB comprimidos, 188 ms até
  o 1º quadro em desktop (celular fraco **não** medido).
- **Cesium ion:** plano gratuito = uso pessoal/não comercial (a FAQ também fala em "desenvolvimento comercial
  exploratório": **contradição a esclarecer com a Cesium**); Commercial a partir de **US$ 149/mês** (individual).
- **Google Photorealistic 3D Tiles:** chave própria + cobrança; **proibido** cachear/offline/derivar; atribuição
  obrigatória; **cobertura em Teixeira de Freitas não verificada** (página de cobertura do Google: 404).
- **Dados de prédios do OSM** no retângulo da cidade: ~2,9 mil → extrusão 3D ficaria praticamente vazia.

## Decisão proposta

1. O **2D (MapLibre) é a interface principal**; 3D nunca é requisito para uma tarefa comum.
2. **Nenhum código do God's Eye View** entra no produto. Reaproveitam-se **ideias** (tours de câmera, link de
   visão compartilhável, arquitetura por camadas).
3. Se o dono aprovar o 3D na F4: adaptador próprio **CesiumJS** (Apache-2.0) carregado sob demanda, consumindo o
   **mesmo endpoint geográfico** do 2D, com *fallback* para 2D em aparelho fraco. Sem Google/ion enquanto não
   houver orçamento e termos adequados; alternativa barata: extrusão de prédios no MapLibre **somente onde
   houver dados** de altura.
4. Gate F4 (PRD): auditoria de licença + *benchmark* mobile antes de qualquer 3D público.

## O que preciso do dono

Nada agora. Reavaliar na F4 com: cobertura 3D verificada (exige chave Google de teste, que é cobrada),
orçamento mensal, e parecer sobre a titularidade do God's Eye View (LICENSE × site) se um dia houver reuso.
