# Etapa 2 — Enriquecimento dos candidatos reais de Teixeira de Freitas (evidências)

**Data:** 01/12/2026 · **Missão de lançamento** (PRD v1.1, Fase 1C) · **Decisão técnica:** ADR 0017 · **Esquema:** 0023
(sugestões) e 0024 (termos de atividade na busca) · **Staging:** `mc360-api:f25`, `mc360-web:f17`

> **Nada foi publicado.** Os 1.542 candidatos seguem `importado` e a cidade segue **em preparação**. Tudo o que está
> aqui é SUGESTÃO para a revisão humana. Este relatório tem só contagens: os registros por empresa ficam em
> `/root/mc360-etapa2/saida/` na VPS, fora do Git.

## 1. O que foi feito

| Pedido da missão | Como ficou |
|---|---|
| Normalizar nomes | Acentos devolvidos por dicionário fechado (palavra ambígua nunca é tocada): **550 nomes** e **442 endereços** com sugestão. Nenhuma troca errada na auditoria. |
| Corrigir classificações | Categoria que o nome indica, só quando aponta para UMA categoria diferente da do CNAE: **38 sugestões**. Taxonomia corrigida pela auditoria: 4771704 (medicamento veterinário) → comércio geral (4 candidatos reclassificados na reimportação). |
| Identificar quem atende o público | Pelo CNAE (prefixo mais longo) + nome para PJ de saúde: loja **1.076**, consultório **85**, no cliente **149**, sem atendimento ao consumidor **70**, incerto **162**. |
| Duplicidades e filiais | Já vinham do importador (filial **159**, possível duplicidade **7**); agora entram na nota e a duplicidade fica fora da lista curta. Sinais novos: sigla **197**, nome B2B **99**, PJ de profissional **78**, nome curto **10**. |
| Geocodificar com fontes autorizadas e gratuitas | Recorte próprio do OSM (offline) + CNES. Sugestão de local para **1.530 de 1.542**: oficial (CNES) **119**, ponto do OSM com o mesmo nome **12**, rua + bairro **1.283**, rua **34**, só o bairro **82**. |
| Atribuir níveis de confiança | alta **131**, média **1.049**, baixa **350**, cada uma com o raio provável do erro. |
| Preservar proveniência | Cada sugestão guarda fonte (`osm-recorte` ODbL ou `cnes`), método, versão da carga e data; o que a moderação aplica passa por `business_core_update` (histórico com motivo). |
| Priorizar as empresas mais úteis | Nota 0–100 com os motivos (`pontuarPrioridade`); pesos em ADR 0017. |
| Fila simplificada de revisão humana | Moderação → Candidatos → **"Por prioridade"** (lista curta primeiro, filtros "Só a lista curta" e "Atendimento"); cartão com nota, nº na lista, atendimento, verificação e o que há para conferir. |
| Posicionar o pin diretamente no mapa | Editor de dados cadastrais: **painel de sugestões** ("Usar" campo a campo) e **mapa para marcar o pin** — clique no lugar da porta; o campo de coordenadas continua valendo sozinho. |
| Selecionar 500 perfis úteis em ≥ 10 categorias | **500 em 10 categorias** (tabela 3). 471 com porta aberta, 22 consultórios, 7 no cliente. |
| Verificar ≥ 100 por fontes confiáveis | **119** candidatos verificados no **CNES** (mesmo CNPJ, cadastro ativo); **52** deles estão na lista curta. |
| Auditar 100 registros | Seção 5. |
| 50 consultas reais e relevância | Seção 6 (com um ciclo de correção da busca). |

## 2. Execução

```
# na VPS, como serviço de execução única (sem rede no ensaio; com o banco interno no --gravar)
node dist/etl.js enriquecer --municipio 3993 --versao 2026-11 \
  --est estabelecimentos.csv --emp empresas.csv --simples simples.csv \
  --tiles teixeira-de-freitas.pmtiles --oficial-cnes cnes-293135.json \
  --out /saida --hoje 2026-12-01 --gravar --cidade 2931350
```

- Recorte do OSM lido: **1.456 ruas** com nome (1.633 trechos), **58 bairros**, **177 pontos de interesse**,
  **0 números de casa**. Tempo: ~9 s.
- CNES: coleta mínima pela API de dados abertos do Ministério da Saúde (476 estabelecimentos, 280 ativos com CNPJ;
  telefone e e-mail descartados na coleta; 1 página/s).
- Gravação: 1.542 sugestões, 500 na lista curta, 1.530 com local, 119 verificadas; 1.415 com termos de atividade.

## 3. Lista curta (500)

| Categoria | Candidatos | Na lista | Nota média | Com local | Porta aberta |
|---|---:|---:|---:|---:|---:|
| Alimentação | 207 | 97 | 77,1 | 205 | 190 |
| Beleza | 55 | 25 | 77,5 | 55 | 55 |
| Comércio geral | 208 | 82 | 77,6 | 208 | 208 |
| Construção | 294 | 20 | 56,8 | 291 | 144 |
| Farmácias e saúde | 362 | 88 | 62,9 | 358 | 109 |
| Hospedagem | 18 | 18 | 79,7 | 18 | 18 |
| Oficinas e autopeças | 151 | 65 | 74,8 | 150 | 140 |
| Serviços domésticos e técnicos | 48 | 20 | 54,3 | 48 | 13 |
| Supermercados | 87 | 43 | 80,2 | 85 | 87 |
| Vestuário | 112 | 42 | 77,2 | 112 | 112 |

Regras: mínimo de 20 por categoria, teto de 110, nota ≥ 35; ficam de fora quem não atende o consumidor, nome B2B,
possível duplicidade e nome genérico. Nota mínima que entrou: 55. Local na lista: oficial 52, POI 8, rua + bairro 435,
rua 2, bairro 3.

**Observação para o dono:** Construção tem 144 lojas de material, mas só 20 entraram (o peso da categoria, 7, é menor
que o de alimentação/farmácia/supermercado, 12). Se preferir mais lojas de material de construção no lançamento, é
um ajuste de peso em `PESO_CATEGORIA`.

## 4. Qualidade da geocodificação (medida contra o CNES)

117 empresas têm, ao mesmo tempo, sugestão pelo recorte do OSM e coordenada no CNES:

| Nível / confiança | n | Mediana | 75% até | 90% até | Dentro do raio declarado |
|---|---:|---:|---:|---:|---:|
| rua + bairro / média | 95 | 283 m | 688 m | 1.883 m | 65 |
| rua + bairro / baixa | 14 | 508 m | 806 m | 1.732 m | 10 |
| só bairro / baixa | 6 | 560 m | 992 m | 1.108 m | 4 |
| rua / média e baixa | 2 | — | — | — | 1 |
| **Total** | **117** | **303 m** | **700 m** | **1.732 m** | **80 (68%)** |

Conclusão: a sugestão abre o mapa **no lugar certo do bairro**, mas não é a porta. Por isso nunca é aplicada sozinha
e começa como "aproximada" no editor; quem marca é a pessoa (e o CNES, quando existe, vira a sugestão oficial).

## 5. Auditoria de 100 registros

Amostra estável da lista curta (hash da semente `2026-12` + CNPJ; `infra/qa/amostra-auditoria.mjs`), lida registro a
registro em 01/12/2026. Composição: 19 alimentação, 5 supermercados, 22 farmácias e saúde, 15 oficinas, 4 construção,
6 serviços, 5 vestuário, 5 beleza, 4 hospedagem, 15 comércio geral; 15 filiais; 9 verificados no CNES; 1 POI.

| Campo | Certo | Errado / discutível | O que foi feito |
|---|---:|---:|---|
| Atendimento ao público | 99 | 1 (SPE de eficiência energética na lista) | "SPE" virou sinal de empresa sem atendimento ao consumidor |
| Categoria | 97 | 3 (2 lojas agropecuárias em Farmácias; 1 nome que sugere material médico em Beleza) | 4771704 → comércio geral; o 3º fica para a moderação |
| Nome sugerido (acentos) | 40 de 40 trocas certas | 0 trocas erradas; 11 palavras que faltavam (recuperação, delícias, estação…) | Dicionário ampliado |
| Sugestão de local | 100 com sugestão (72 média, 18 baixa, 10 alta) | erro medido na seção 4 | — |
| Verificação oficial | 9 de 9 conferem (CNPJ e nome do CNES) | 0 | — |

## 6. Relevância da busca — 50 consultas de consumidor

`docs/qa/etapa2/consultas-consumidor.json` (45 dentro do escopo, 5 fora: posto, escola, academia, advogado, banco).
Relevante = CNAE do tipo procurado ou nome que casa. Mesma pontuação da busca pública
(`infra/qa/busca-consumidor.mjs`, transação só de leitura no banco do staging).

| Universo | Medição | Precisão nos 5 primeiros | Máximo possível | Consultas com acerto no top 5 | MRR |
|---|---|---:|---:|---:|---:|
| Lista curta (500) | antes | 0,591 | 0,864 | 36 de 44 | 0,789 |
| Lista curta (500) | **depois** | **0,764** | 0,864 | **43 de 44** | **0,966** |
| Todos (1.542) | antes | 0,729 | 0,996 | 40 de 45 | 0,878 |
| Todos (1.542) | **depois** | **0,920** | 0,996 | **45 de 45** | **0,989** |

**Achado e correção (ciclo implementação → medição → correção → nova medição):** "dentista", "eletricista", "loja de
roupas", "marmitex", "lava jato", "conserto de celular" casavam a CATEGORIA inteira com a mesma nota e o desempate
alfabético trazia clínicas, lojas e serviços quaisquer. A 0024 acrescenta os **termos da atividade do CNAE**
(ex.: 8630504 → "dentista odontologia consultório odontológico") com peso acima da categoria; um 2º ajuste exige
similaridade ≥ 0,6 nesses termos ("banco" chegou a trazer "cama, mesa e banho"). Fora do escopo: posto 0, academia
0, advogado 0, banco 0, escola 1 resultado na lista curta.

Ainda fracas na lista curta: "hamburgueria", "lingerie", "sorveteria" (o catálogo tem pouco e a palavra não está no
nome nem no CNAE) e "vidraçaria" (nenhuma vidraçaria entrou na lista curta).

## 7. Testes

- Domínio (acentos, atendimento, categoria pelo nome, sinais, chaves de endereço, nota, lista curta, termos):
  `packages/domain/test/enriquecimento.test.ts`.
- ETL (geocodificador com recorte de mentira e com o recorte real; CNES; gravação com RLS; fila e sugestões só para
  a moderação): `packages/etl/test/geocodificador.test.ts`, `packages/etl/test/enriquecer.test.ts`.
- API (fila priorizada, sugestões no editor, termos na busca, OpenAPI): `apps/api/test/review.test.ts`,
  `apps/api/test/directory.test.ts`, `apps/api/test/openapi.test.ts`.
- Site (fila por prioridade, painel de sugestões, mapa do pin com dublê, axe): `apps/web/test/revisao.test.tsx`.
- Navegador: `apps/e2e/tests/11-enriquecimento.spec.ts` (fila → sugestões → clique no mapa preenche o pin).

  ![Editor da moderação: círculo tracejado = raio de erro da sugestão; ponto branco = sugestão; pin amarelo = onde a pessoa clicou](etapa2/pin-no-mapa.png)
- Staging: verificador público **65/65** com `f22`/`f17` e com `f24`.

## 8. O que falta (não é engenharia)

1. **Revisão humana dos 500** pela moderação (dono), na ordem da fila: conferir nome, categoria, endereço e marcar o
   pin no mapa. Só depois disso algo pode ir ao ar — e só com a abertura da cidade, que é decisão expressa do dono.
2. **Mais fontes oficiais** para verificar além da saúde: ANVISA (autorização de funcionamento de farmácias) e
   CADASTUR (hospedagem) — dados abertos, R$ 0; dependem do dono autorizar a coleta.
3. **Pendências jurídicas** (consolidar na Etapa 3): ODbL do pin derivado do OSM e termos dos dados abertos do CNES
   (ADR 0017).
