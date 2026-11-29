# ADR 0014 — Empresa falida ou em liquidação fora do guia; o importador retira o que saiu da fonte

**Estado:** Aceita (29/11/2026) · **Requisito:** F1-06e; decisão do dono · **Complementa:** ADR 0012 (revisão de candidatos) e a política de publicação

## Contexto

A auditoria da carga real de Teixeira de Freitas (29/11/2026) achou candidatos com "Falida" no nome e situação **ativa** na Receita. A Receita só muda a situação na baixa, então a falência e a liquidação ficam escritas na razão social ("XYZ LTDA - MASSA FALIDA", "COOPERATIVA XYZ EM LIQUIDACAO") enquanto o CNPJ segue "ativo". O dono decidiu: *"não faz sentido colocar no site 'falida', 'massa falida' ou 'em liquidação'"*.

Lacuna correlata: uma empresa que vira candidata numa edição e **fecha** na seguinte continuava na fila (a importação só acrescentava e atualizava).

## Decisão

1. **Regra do nome, em duas forças** (`packages/domain/src/winding-up.ts`):
   - **nome de exibição** (o que iria à página; também é a regra do banco, `mc.name_indicates_winding_up`): "massa falida", "falido/falida", "falência", "liquidação (extra)judicial" e "em liquidação" **colado à forma jurídica** ("Ltda em Liquidação", "S/A em Liquidação");
   - **razão social** (só o importador a vê): também "em liquidação" sozinho, que na razão social é sempre a situação da empresa.

   "Em liquidação" sozinho **não** barra o nome de exibição, porque no comércio é promoção ("Tudo em Liquidação"). "Em recuperação judicial" não entra: a empresa continua funcionando. "Recuperadora", "Recuperação" (oficinas) não são afetadas.
2. **Importação:** empresa assim **não é elegível**, como a baixada: não vira candidato nem quarentena; só é contada (`nome_indica_encerramento`).
3. **Retirada pelo importador** (`mc.import_withdraw`, só `mc_worker`): a cada carga, o candidato **só importado** (ninguém aprovou, reivindicou ou mexeu) cujo CNPJ a fonte diz não pertencer mais ao guia — **fechou** (situação não ativa) ou o nome indica encerramento — é **arquivado**, com linha no histórico do perfil (ator "importador") e auditoria. O que uma pessoa já tocou fica como está. Arquivar não publica nada: é o sentido seguro da regra "nada importado vai ao ar sozinho".
4. **Guarda no banco** (`businesses_winding_up`): perfil com esse nome **não é aprovado, não entra no ar e não é renomeado para isso** depois de aprovado (`revisao:nome_indica_encerramento`). Sair do ar (suspender, arquivar) continua sempre possível; na abertura da cidade um aprovado antigo assim fica de fora e entra no relatório.
5. **Saneamento:** a migração 0020 arquiva os candidatos já gravados (intocados) cujo nome de exibição indica encerramento; a reimportação da mesma edição pega os que só têm o termo na razão social.

## Consequências

- Em Teixeira de Freitas: 2 dos 1.545 candidatos saem pelo nome de exibição; a reimportação mede o restante (ver `docs/qa/f1-evidencias.md` §14).
- Empresa que **reabre** depois de arquivada pelo importador não volta sozinha (arquivado é protegido); a moderação pode reabrir o perfil, ou o dono da empresa pedir.
- Falso positivo no nome de exibição: a moderação corrige o nome (com motivo, no histórico) antes de aprovar.
- A regra do banco e a do domínio precisam andar juntas: a tabela `WINDING_UP_CASES` alimenta o teste do domínio e o de paridade com a função SQL.

## Alternativas

- *Só sinalizar para a moderação* (plano inicial): recusado pelo dono — não há caso em que faça sentido publicar.
- *Mandar para a quarentena*: a quarentena é para dado pessoal a revisar; aqui não há o que revisar.
- *Tirar o termo do nome e publicar*: esconderia do visitante que a empresa está encerrando.
