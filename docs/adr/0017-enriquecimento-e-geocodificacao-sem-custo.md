# ADR 0017 — Enriquecimento dos candidatos e geocodificação sem custo (sugestão, nunca publicação)

**Estado:** Aceita (engenharia, 01/12/2026) — **dois pontos dependem do dono/jurídico** (ver "Pendências") ·
**Complementa:** ADR 0003 (geocodificação) e ADR 0012 (revisão de candidatos) · **PRD:** v1.1, Fase 1C — missão de
lançamento, Etapa 2

## Contexto

A missão de lançamento (Etapa 2) pede, sobre os 1.542 candidatos reais de Teixeira de Freitas: normalizar nomes,
corrigir classificações, identificar quem atende o público, detectar duplicidades e filiais, **geocodificar com fontes
autorizadas e gratuitas**, atribuir confiança, preservar a proveniência, priorizar os mais úteis, montar uma fila
simplificada com pin direto no mapa, separar 500 perfis em ≥ 10 categorias e verificar ≥ 100 por fonte confiável —
sem inventar dado comercial e sem publicar nada sem aprovação. Orçamento: R$ 0.

A ADR 0003 decidiu: nada de Nominatim/Overpass públicos; importação **não** geocodifica em lote; pin só conferido
por pessoa. Fatos medidos em 01/12/2026:

- O recorte próprio do OSM (o PMTiles do mapa-base, ODbL) tem **1.456 ruas com nome** e **58 bairros** na área de
  Teixeira de Freitas, e **nenhum número de casa** (0 pontos de endereço). Melhor nível possível: rua + bairro.
- O CNES (Cadastro Nacional de Estabelecimentos de Saúde, API de dados abertos do Ministério da Saúde) tem **476**
  estabelecimentos no município, **280 ativos com CNPJ próprio**, com coordenadas.

## Decisão

1. **Tudo o que o enriquecimento calcula é SUGESTÃO**, gravada só em `mc.business_enrichment` (0023): escrita pelo
   `mc_worker`, lida só pela moderação da cidade por funções (`mc.candidate_queue`, `mc.business_enrichment_get`).
   Nenhuma sugestão muda o cadastro ou vai ao ar sozinha: a moderação usa campo a campo ("Usar") e salva com motivo
   pela mesma `mc.business_core_update` (histórico e proveniência de sempre).
2. **Geocodificação offline pelo recorte próprio** (`packages/etl/src/geocodificador.ts`): sem serviço externo, sem
   chamada por empresa. Casa a rua da Receita com as ruas do recorte (abreviações, acentos, tipo repetido, numeral por
   extenso, nome parcial ou com 1 erro só quando UM nome casa), desempata ruas homônimas pelo bairro e devolve o
   ponto da rua mais perto do bairro, com **nível**, **confiança** e **raio provável do erro**. Ponto de interesse do
   OSM com o mesmo nome, perto da rua, sobe a confiança. Continua proibido Nominatim/Overpass públicos (ADR 0003).
3. **Fonte oficial de verificação: CNES**. Mesmo CNPJ num estabelecimento ativo = "verificado por fonte oficial"; a
   coordenada do CNES vira a sugestão de pin (nível `oficial`), salvo coordenada repetida em 3+ estabelecimentos
   (padrão, não endereço). Coleta **mínima**: identificação, endereço e coordenadas — telefone e e-mail que a API
   devolve são descartados na coleta. Ritmo de 1 página por segundo.
4. **Regras fechadas, sem IA**: acentos por dicionário (palavra ambígua nunca é tocada), atendimento ao público pelo
   CNAE (prefixo mais longo; PJ de saúde sem sinal de consultório no nome = incerto), categoria pelo nome (só sugere
   quando o nome aponta para UMA categoria diferente da do CNAE), sinais do nome (sigla, genérico, B2B, PJ de
   profissional). Determinístico e testado.
5. **Prioridade e lista curta** (`pontuarPrioridade`, `selecionarLista`): pesos públicos no código — atendimento
   (loja 40, consultório 28, no cliente 14, incerto 8, sem atendimento 0), procura da categoria (7–12), local
   (oficial 15 … bairro 3), número, endereço publicável, nome fantasia, antiguidade, verificação oficial (+6) e
   penalidades (B2B −20, PJ de profissional −12, genérico −10, sigla −8, duplicidade −8…). Lista curta: 500, mínimo
   de 20 por categoria, teto de 110, nota ≥ 35; fora quem não atende o consumidor, nome B2B, duplicidade e genérico.
6. **O que se mede, se publica no relatório** (`docs/qa/etapa2-enriquecimento.md`): só contagens. Os registros por
   empresa ficam em arquivo privado na VPS (`/root/mc360-etapa2/saida`), fora do Git.

## Medição que sustenta a decisão (01/12/2026)

Erro da sugestão do recorte do OSM contra a coordenada do CNES (117 empresas com as duas): **mediana 303 m**, 75% até
700 m, 90% até 1,7 km; 68% dentro do raio declarado. Conclusão: o ponto automático é bom para **abrir o mapa no lugar
certo**, não para publicar. Por isso a precisão gravada pela moderação é decisão dela (exata/aproximada) e a sugestão
nunca é aplicada sem clique.

## Alternativas descartadas

- Nominatim/Overpass públicos em lote — proibido pelos termos (ADR 0003).
- Google, HERE, Mapbox — pagos e/ou proíbem guardar o resultado.
- Nominatim próprio — custo de máquina sem ganho: o OSM da cidade não tem número de casa.
- Base de CEP dos Correios — paga.
- Classificar com LLM — mais caro, não determinístico, e o CNAE já resolve a maior parte; o que sobra é revisão
  humana.

## Pendências (dono / jurídico — consolidar na Etapa 3)

1. **ODbL e o pin derivado do OSM**: a sugestão é um "resultado de geocodificação" (Produced Work pela diretriz de
   geocodificação da OSMF) e só vira pin depois de uma pessoa conferir no mapa. O mapa já mostra "© OpenStreetMap".
   Confirmar no parecer jurídico se basta essa atribuição.
2. **Termos de uso dos dados abertos do Ministério da Saúde (CNES)** para usar a coordenada como sugestão de pin.

## Consequências

- A fila de revisão ganha a ordem "Por prioridade" e o editor de dados cadastrais ganha o painel de sugestões e o
  mapa para marcar o pin (clique no lugar da porta).
- Rodar de novo (`etl enriquecer --gravar`) troca o conjunto inteiro da cidade numa transação; as sugestões já
  usadas não voltam a valer nada (o cadastro é o que a moderação salvou).
