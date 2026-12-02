# Inventário de fontes de dados (F0-04)

Registro por fonte: versão, licença/termos **como lidos**, campos publicáveis, limites e retenção. Leituras de
**28/11/2026**. Isto **não é parecer jurídico**; itens marcados ⚖️ dependem de advogado.

## 1. Receita Federal — Cadastro Nacional da Pessoa Jurídica (dados abertos)

| Item | Situação |
|---|---|
| Uso no produto | Base cadastral de empresas (candidatos a perfil) |
| Licença citada | Páginas oficiais declaram **"Creative Commons Atribuição-SemDerivações 3.0 (CC BY-ND 3.0)"** para o conteúdo do site. ⚖️ **Não confirmado** que rege os arquivos de dados nem seu efeito sobre dados transformados. **Bloqueia a carga real.** |
| Edição / periodicidade | **Não localizada**: a listagem de arquivos (`arquivos.receitafederal.gov.br/cnpj/dados_abertos_cnpj/`) respondeu 404 e `dadosabertos.rfb.gov.br` recusou conexão. Confirmar o servidor atual antes de baixar |
| Tamanho | **Não localizado nas fontes lidas.** Por conhecimento prévio **(não verificado)** são dezenas de GB descompactados — mais do que cabe no disco do PC de dev (D: com ~5 GB livres): usar *streaming* |
| Layout | **Lido do PDF oficial** `cnpj-metadados.pdf` (6 págs.): Estabelecimentos **30** campos, Empresas **7**, Simples **7**, Sócios; domínios: Países, Municípios, Qualificações, Naturezas, CNAEs. Separador `;`. Implementado em `packages/etl/src/rfb-layout.ts` |
| A confirmar na 1ª amostra real | Codificação (ISO-8859-1?), uso de aspas, existência de cabeçalho, tabela de **Municípios da Receita** (código ≠ IBGE), códigos de natureza jurídica "pessoa física" |
| Campos publicáveis (política) | nome fantasia; razão social **só de pessoa jurídica** (sem sufixo societário); endereço comercial **só de pessoa jurídica**; CNAE → categoria sugerida. **Nunca:** CPF, nome de pessoa física, sócios, telefone/e-mail do cadastro sem confirmação do comerciante |
| Observação do layout | Sócios: o CPF vem descaracterizado (`***.123.456-**`) por força do art. 129 §2º da LDO 2018 — **não usamos sócios** |
| Retenção | Arquivos brutos: não ficam no repositório nem na VPS (streaming → candidatos); candidatos: enquanto o perfil existir; `source_records.payload`: até `retention_until` |
| Limites técnicos | Mantemos só estabelecimentos do município, ativos, com CNAE de escopo; filiais são empresas distintas; CNPJ ativo ≠ funcionando |

## 2. IBGE — municípios e malha territorial

| Item | Situação |
|---|---|
| Uso | Cadastro da cidade (nome, microrregião) e **limite oficial** (validação de coordenadas, mapa) |
| Coletado (28/11/2026) | `GET servicodados.ibge.gov.br/api/v1/localidades/municipios/2931350` (447 bytes, SHA-256 `50099f6f…`) e `GET /api/v3/malhas/municipios/2931350?formato=application/vnd.geo+json&qualidade=maxima` (7.570 bytes, **341 pontos**, SHA-256 `5669bde0…`), versionados em `data/ibge/` |
| Verificação | Polígono válido (`ST_IsValid`), área ≈ **1.172 km²**, contém o centro urbano e exclui Itabuna/Salvador (testado) |
| Licença/termos | **Não lidos**: as páginas de documentação do IBGE responderam 403 ao leitor. Dado público oficial de malha; ⚖️ confirmar termos de reuso/atribuição ("Fonte: IBGE") |
| Atribuição | Exibida no mapa: "Limite municipal: IBGE" |

## 3. OpenStreetMap (ODbL 1.0)

| Item | Situação |
|---|---|
| Uso | **Mapa-base com ruas** (F1-03b): recorte do build da Protomaps **sem alteração**, servido em `/tiles/` do nosso domínio |
| Obrigações | Atribuição "© OpenStreetMap contributors" visível (no mapa e na nota); *share-alike* ao distribuir banco derivado — **leitura aceita pelo dono em 29/11/2026**: o recorte é tratado como banco ODbL e fica disponível para baixar (`/tiles/LEIAME.txt`); os dados das empresas ficam FORA do arquivo |
| Fontes e ícones do mapa | Noto Sans (SIL OFL 1.1) e ícones derivados de tangrams/icons (MIT), do repositório protomaps/basemaps-assets, hospedados por nós |
| Cobertura medida (retângulo de Teixeira de Freitas, Overpass público, 28/11/2026) | **2.887** elementos `building`, **74** `shop`, **31** `office`; `amenity` não obtido (servidor sem capacidade; não repetido) ⇒ **OSM não alcança a meta de 500 perfis**; CNPJ + reivindicação são essenciais |
| Políticas | Nominatim/Overpass/tiles públicos **não** servem a operação (ver ADR 0003). Foram feitas 4 consultas de contagem (3 respondidas; `amenity` devolveu 502), espaçadas e dentro do uso justo |

## 3a. OpenStreetMap como geocodificador offline (Etapa 2, 01/12/2026)

| Item | Situação |
|---|---|
| Uso | Sugestão de pin para candidato sem coordenada: rua + bairro do CNPJ casados com o **mesmo recorte** do mapa-base (`teixeira-de-freitas.pmtiles`), lido no nosso servidor — nenhum serviço externo (Nominatim/Overpass) é chamado |
| Licença | ODbL 1.0 (a mesma do §3). A sugestão é gravada só para a moderação (`mc.business_enrichment`); vira pin publicado apenas quando uma pessoa aprova, e **sempre como "aproximado"** |
| Qualidade medida | Erro contra a coordenada do CNES (117 empresas): **mediana 303 m**. Por isso a coordenada sugerida nunca é apresentada como exata (perfil, mapa, Explorer e JSON-LD) |

## 3b. CNES — Cadastro Nacional de Estabelecimentos de Saúde (Ministério da Saúde)

| Item | Situação |
|---|---|
| Uso | **Verificação** (mesmo CNPJ num estabelecimento ativo = "verificado por fonte oficial") e **sugestão de pin** (coordenada oficial, nível `oficial`). Nada do CNES é publicado como dado de saúde |
| Coleta | API de dados abertos do Ministério da Saúde, município 293135, 1 página/s (`infra/etl/coletar-cnes.mjs`); **telefone e e-mail descartados na coleta**; 476 estabelecimentos, 280 ativos com CNPJ |
| Resultado | **119** candidatos verificados (mesmo CNPJ, ativo). Desde 01/12/2026 todo verificado elegível entra na lista de lançamento (regra em `selecionarLista`) |
| Licença/termos | ⚖️ Não declarada na resposta da API. Leitura provisória: Decreto 8.777/2016 (dado aberto do Executivo federal = livre uso, com crédito da fonte). **Pendente com o dono** (`docs/legal/pendencias-juridicas.md`) |
| Atribuição | "Verificado no CNES (Ministério da Saúde)" na moderação. **No perfil aprovado (esquema 0026, 02/12/2026):** selo "Conferido no CNES" e a linha "Conferência em fonte oficial" com o nome completo da fonte (Ministério da Saúde) e a data — só o fato da conferência, nada do cadastro de saúde |

## 4. Fontes avaliadas e NÃO usadas

| Fonte | Motivo |
|---|---|
| Guia Extremo Sul (concorrente) | PRD veta copiar base, textos, imagens ou identidade; "1.500 anunciantes" é autodeclaração não auditada |
| God's Eye View (dados e camadas) | Vários datasets **não comerciais**; ver `gods-eye-view.md` |
| Google Maps/3D/Street View, Cesium ion | Termos/custos incompatíveis com custo zero e com cache/offline; ver ADR 0005 |
| Qualquer base comprada/raspada de terceiros | Proibido pelo PRD |
| **Cadastur** (Ministério do Turismo) — avaliado em 01/12/2026 | Sem arquivo aberto para baixar; só API no Conecta/Serpro, com adesão de órgão público, chave e IP cadastrado. Traz telefone e e-mail (de guias também CPF). Licença não declarada. **Não usado**; alternativa sem custo: o dono conferir à mão, na consulta pública do Cadastur, as hospedagens da lista (são 18) |
| **ANVISA** (dados.anvisa.gov.br) — avaliado em 01/12/2026 | Os CSVs ligados a empresas são de **filas e ciclos de análise de petições** (AFE), não um cadastro de estabelecimentos com endereço; sem licença declarada na listagem; nenhum arquivo de farmácias/drogarias visível. **Não baixado** (a missão exige termos revisados e autorização); o CNES já cobre a verificação de saúde |

## 5. Amostra real de 100 registros (gate F0)

**Feita em 29/11/2026** com autorização do dono ("sim, com atribuição à Receita"; MEI só quando o próprio dono
pedir): edição **2026-11** da Receita, recorte de Teixeira de Freitas, amostra de 100 auditada e **1.545 candidatos**
gravados para a moderação — nada publicado (a cidade segue em preparação). Detalhes, funil e achados:
`docs/qa/f1-evidencias.md` §13. Atribuição exibida: "Cadastro público de CNPJ (Receita Federal)"; a proveniência de
cada registro guarda a edição e a licença. Antes disso o pipeline foi validado com 20.000 registros **sintéticos**
(`docs/qa/amostra-100-registros.md`).
