# Política de publicação de dados (campo a campo)

Implementação: `packages/domain/src/publication.ts` (`decidePublication`), testada em
`packages/domain/test/rbac-status-publication.test.ts` e no ETL (`packages/etl/test/pipeline.test.ts`).
Princípio: **privacidade por padrão**. Dado público não é automaticamente publicável (PRD §4.1).

## Regras

| # | Regra | Efeito |
|---|---|---|
| 1 | Situação cadastral ≠ **ativa** (nula, suspensa, inapta, baixada) | Não elegível; só é **contada** no relatório, não é guardada. Candidato de carga anterior que fechou é **arquivado** pela importação (ADR 0014) |
| 1a | **Falida ou em liquidação pelo nome** (decisão do dono, 29/11/2026): razão social com "massa falida", "falido/a", "falência", "em liquidação", "liquidação (extra)judicial", ou nome fantasia com esses termos ("em liquidação" no nome fantasia só colado à forma jurídica — sozinho é promoção) | Não elegível, como a baixada; candidato já gravado é **arquivado**; o banco recusa aprovar ou publicar esse nome (ADR 0014). "Em recuperação judicial" **não** entra |
| 2 | **Risco de pessoa física** = opção MEI **ou** natureza jurídica de pessoa física (lista conservadora: 2135 empresário individual, 4120 produtor rural PF, 4081, 4090) **ou** razão social com **CPF** (11 dígitos, formatado ou descaracterizado) | Marca `possivel_pessoa_fisica` e vai para **quarentena** (revisão humana) |
| 3 | **Nome:** usa o **nome fantasia** se existir e não contiver CPF; senão a razão social **só se não houver risco de pessoa física** (sem sufixo LTDA/ME/EPP…); senão **bloqueado** | MEI sem nome fantasia ⇒ sem nome publicável ⇒ quarentena |
| 4 | **Endereço:** com risco de pessoa física ⇒ **não publicável** (pode ser residência); incompleto (sem logradouro ou sem CEP/bairro) ⇒ não publicável; demais ⇒ publicável como **endereço comercial** | O perfil pode existir só na lista, sem pin |
| 5 | **Telefone e e-mail do cadastro:** **nunca** publicados e **nem armazenados** pelo ETL (só "havia ou não") | Contato público só vem do comerciante (`visibility='publica'`, e o worker só grava contato **privado**: RLS) |
| 6 | **CPF** em qualquer campo | Removido/jamais emitido; teste de propriedade varre toda a saída |
| 7 | **Sócios** | Não são lidos |
| 8 | **Filial** | Empresa distinta (CNPJ completo), sinalizada `filial` |
| 9 | **Duplicidade provável** (mesmo nome + CEP + número, CNPJ diferente) | Só **sinaliza** `possivel_duplicidade`; **nunca mescla** |
| 10 | **Supressão** (`suppressions` por CNPJ ou empresa) | Não reimporta e o banco **recusa publicar** |

## Gatilhos do banco que reforçam a política

Publicar exige: cidade `publica` e não-teste, ≥ 1 categoria e registro não suprimido; contato/endereço nascem
`privada`; o worker não publica, não altera cadastro publicado e só grava contato privado. Desde a 0020, aprovar,
publicar ou renomear um perfil aprovado para um nome de empresa falida ou em liquidação é recusado
(`mc.name_indicates_winding_up`).

## Verificado por teste

- 3.000 registros sintéticos: **100%** dos MEI (com ou sem nome fantasia) vão para quarentena; nenhum CPF,
  e-mail ou telefone aparece na saída (varredura por regex de toda a saída, 4.000 registros).
- Nome fantasia que contém CPF nunca é usado.
- Falida/em liquidação: tabela de casos de referência (`WINDING_UP_CASES`) testada no domínio e, com a mesma tabela, na
  função SQL (paridade); no ETL, cada registro sintético de falida/liquidação sai como retirado e "Tudo em Liquidação"
  continua candidato.

## Limites e pendências

- A lista de naturezas jurídicas de pessoa física é **conservadora e não foi validada** contra o arquivo
  `Naturezas` da Receita (valida-se na 1ª carga real).
- Um nome fantasia pode coincidir com o nome de uma pessoa; a revisão humana cobre isso.
- A decisão final de base legal (LGPD) sobre publicar endereço comercial de PJ é ⚖️ **jurídica**.
