# ADR 0003 — Mapa-base, tiles e geocodificação

**Estado:** **Decidida pelo dono em 28/11/2026: opção A (PMTiles próprio)**, com a ressalva jurídica da ODbL ainda pendente (parecer). A geração do extrato e o mapa-base entram na F1-03b · **Requisitos:** F0-06, F1-03

## Contexto

O PRD exige MapLibre **sem API paga obrigatória** e proíbe usar tiles/Nominatim públicos como backend de
operação. Fatos verificados em 28/11/2026 (fontes em `docs/licenses/fontes-de-dados.md`):

- `tile.openstreetmap.org`: sem SLA, uso offline/pré-carga proibido, "serviços comerciais podem perder acesso".
- Nominatim público: máx. 1 req/s, **geocodificação em lote desencorajada**, consultas sistemáticas proibidas;
  Overpass público: "uso comercial deve usar servidor próprio ou pago".
- OpenFreeMap: gratuito, uso comercial permitido, sem SLA, financiado por doações; **termos de serviço (/tos)
  não lidos**.
- Protomaps: *basemap* é "Produced Work" ODbL com atribuição; builds diários do planeta (~120 GB) e extração
  por *bounding box* (`pmtiles extract`, ferramenta em Go); a documentação recomenda **hospedar a própria cópia**.
- Nominatim próprio: ≥ 2 GB de RAM; **os números por região/país não foram localizados** (os publicados são do planeta: 128 GB RAM, 1 TB).
- **Cobertura de dados em Teixeira de Freitas (OSM, 28/11/2026):** ~2,9 mil prédios, 74 lojas, 31 escritórios.

## Estado atual do código (nenhuma escolha foi presumida)

O mapa da F0-06 usa **fundo liso + limite municipal oficial (IBGE) + pontos próprios**, sem nenhum serviço de
terceiros. Um mapa-base entra por configuração quando houver decisão.

## Opções para o dono

| Opção | Custo | Prós | Contras / risco |
|---|---|---|---|
| **A. PMTiles próprio** (extrato Protomaps/OSM do Extremo Sul da BA, no MinIO/VPS atrás do Traefik) — **recomendada** | ~zero (centenas de MB de disco) | Controle total, sem terceiro no caminho crítico, mesma stack de produção | Rodar a ferramenta `pmtiles` (binário Go, a revisar) para gerar/atualizar; **parecer jurídico**: distribuir o PMTiles ao cliente pode ser "banco" (share-alike ODbL) e não "Produced Work" |
| B. OpenFreeMap | zero | Nada a hospedar | Sem SLA; ler os termos antes de depender; terceiro no caminho crítico |
| C. Tiles do projeto OSM | zero | — | **Não usar em produção** (política) |
| D. Provedor pago (MapTiler etc.) | por uso | SLA | Não avaliado; custo recorrente; termos comerciais |

## Geocodificação

- Importação de CNPJ **não geocodifica em lote**: entra com CEP/bairro e precisão `bairro` (sem pin; só lista).
- Pin só para endereço **confirmado pelo comerciante** (baixo volume), geocodificado em **Nominatim próprio**
  (extrato regional) **se** houver capacidade medida na VPS; caso contrário, confirmação manual do ponto no mapa.
- Nunca Nominatim/Overpass públicos em operação. Todo resultado guarda origem e precisão
  (`business_locations.precision`) e é validado contra o limite do município.

## O que preciso do dono

Escolher A/B/D (ou outra) e autorizar a tarefa de gerar o extrato; confirmar se o parecer jurídico sobre ODbL
(distribuição de PMTiles × Produced Work) pode ser encomendado.
