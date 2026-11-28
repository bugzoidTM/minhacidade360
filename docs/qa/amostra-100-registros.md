# Amostra de 100 registros (F0-04)

**Estado:** a análise com dados **reais** está **pendente** (autorização do dono para baixar o CNPJ + parecer
sobre a licença). O que existe e foi verificado é o **pipeline** e uma execução com dados **sintéticos**.

## Execução sintética (28/11/2026) — comprovação do pipeline

`pnpm --filter @mc360/etl run sintetico --count 20000 --seed 1` (layout oficial: 30/7/7 campos, ISO-8859-1, `;`):

| Etapa | Registros |
|---|---|
| Linhas de estabelecimentos lidas (2 arquivos) | 20.000 |
| Fora do município (código da Receita ≠ o configurado) | 1.420 |
| Situação baixada (não elegível) | 1.368 |
| Suprimidos (`suppressions`) | 205 |
| CNAE fora do escopo do piloto (grupo `01`, agricultura) | 550 |
| CNPJ repetido em outra parte do arquivo | 448 |
| **Mantidos após filtros** | **15.415** |
| → **Candidatos** (sem restrição) | **12.346** |
| → **Quarentena** | **3.663** = 3.069 MEI/pessoa física (nome ou endereço bloqueados) + 594 linhas malformadas |
| Candidatos com endereço comercial publicável | 12.346 (100%); com CEP 11.368 (92%) |
| Filiais / possíveis duplicidades (sinalizadas, nunca mescladas) | 756 / 598 |

Distribuição por categoria (10 categorias do piloto): alimentação 2.161 · serviços 1.175 · beleza 1.169 ·
supermercados 1.149 · hospedagem 1.165 · oficinas 1.146 · vestuário 1.112 · construção 1.104 · comércio geral 1.105 ·
farmácias/saúde 1.060. *(Distribuição artificial: o gerador sorteia o tipo; não prevê a real.)*

**Acerto contra a verdade conhecida** (cada registro sintético carrega o destino esperado): 3.000 registros ⇒
**0 divergências** entre o esperado e o obtido (candidato / quarentena / excluído). Privacidade: varredura de toda a
saída (4.000 registros) sem CPF, e-mail ou telefone. **Isto prova o pipeline, não a qualidade dos dados reais.**

## Como executar a amostra REAL (depois de autorizada)

1. Confirmar a licença e o servidor atual dos arquivos; baixar **em streaming** (sem gravar em disco):
   `Estabelecimentos0..9`, `Empresas0..9`, `Simples`, `Municipios`, `Cnaes`, `Naturezas`.
2. Ler `Municipios` e achar o **código da Receita** de Teixeira de Freitas (≠ IBGE 2931350); gravar em
   `cities.config.rfb_municipality_code`.
3. `pnpm --filter @mc360/etl run run --municipio <código> --versao <AAAA-MM> --est <zip...> --emp <zip...> --simples <zip> --out .data/etl`
   (zip lido por `tar -xOf`/`unzip -p`, sem shell). Conferir: codificação, aspas, cabeçalho, naturezas de PF.
4. Abrir `report.json → sample` (100 registros, CNPJ **mascarado**, ordem estável) e preencher a tabela abaixo.

## Planilha de auditoria (preencher por pessoa)

| # | CNPJ (máscara) | Nome correto? | Endereço correto? | Categoria correta? | Deveria ser publicado? | Observação |
|---|---|---|---|---|---|---|
| 1 | | | | | | |

**Critério (PRD, F0-04/F1):** ≥ **90%** dos campos essenciais corretos na amostra; divergências **bloqueantes**
(nome de pessoa física, CPF, endereço residencial) = **0**. Resultado e decisão ficam registrados aqui, com data.
