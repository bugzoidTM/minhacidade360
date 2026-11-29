# ADR 0012 — Revisão de candidatos, duplicidades e dados cadastrais pela moderação

**Estado:** Aceita (28/11/2026) · **Requisitos:** F1-06 ("fila de revisão, duplicidades"), PRD §3 pipeline (passos 4, 6 e 8: deduplicar com pontuação e nunca mesclar ambíguo/filial; "gerar registro candidato, não página pública automática"; registrar supressão), §2.3 (slugs estáveis e 301), ADR 0003 (geocodificação) · **Complementa:** ADR 0009, 0010 e 0011

## Contexto

Até a F1-06 não havia caminho pela aplicação para um cadastro importado (`importado`) chegar a `publicado`: a publicação de teste era feita por SQL direto. O PRD exige que todo cadastro importado vire **candidato** revisado por pessoa, que duplicidades sejam **apontadas com pontuação** mas nunca mescladas sozinhas, e a ADR 0011 deixou nome, endereço e categoria fora da edição porque não há geocodificação contratada.
A cidade piloto está em **preparação**: a revisão acontece ANTES de a cidade abrir, e a guarda de publicação (migração 0006) recusa publicar em cidade não pública — de propósito.

## Decisão

1. **Fila de candidatos** (`mc.candidate_list/counts/decide`, migração 0016). A moderação da cidade decide, um a um:
   - **Aprovar**: em cidade aberta, publica na hora (a guarda de publicação confere tudo de novo); em cidade em preparação, o perfil fica **aprovado, aguardando a cidade** (`em_revisao` + `approved_at/approved_by`). A publicação em massa na abertura da cidade **não** foi implementada: abrir cidade é decisão do dono.
   - Aprovar **decide a visibilidade do endereço** (o importador grava tudo como privado). Sem endereço público nem contato público o perfil **não vai ao ar** (PRD: cobertura útil). Cadastro marcado como **possível pessoa física** só publica o endereço com explicação do que foi conferido.
   - **Arquivar** (motivo ≥ 10) ou **Suprimir** (motivo + código: residencial, fora de escopo, pedido do titular, outro). Suprimir grava em `mc.suppressions` e a importação nunca mais traz o cadastro.
   - Os sinais do importador (`possivel_pessoa_fisica`, `filial`, `sem_cep`...) passam a ser gravados em `businesses.import_flags` (nunca públicos).
2. **Duplicidade é suspeita, não fato** (`mc.duplicates_detect` no fim de toda importação; `mc.duplicates_scan` pela moderação). Para não comparar tudo com tudo, só se comparam cadastros de um mesmo **bloco**: mesmo telefone; mesmo CEP (CEP com mais de 200 cadastros: mesmo CEP **e** mesma rua); até 150 m no mapa. Pontuação 0–1 explicável: telefone 0,5 · CEP+número 0,25 · 0,6 × semelhança do nome (≥ 0,5) · proximidade 0,15 · **CNPJs diferentes −0,25** (filial é estabelecimento distinto). Grava a partir de 0,35, com os motivos. Par decidido **não reabre**; par com um lado arquivado sai da fila.
3. **"Mesma empresa"** (pessoa, motivo ≥ 10) arquiva a outra, registra supressão `duplicidade` e cria **redirecionamento** do endereço antigo (`mc.business_redirects`; superfície pública `mc.v_public_redirects`, ADR 0009; a página responde com redirecionamento permanente). Redirecionamentos antigos passam a apontar para o mantido (sem cadeia). Guardas: o arquivado **não pode ter responsável** nem pedido de posse, e não se arquiva o perfil que está no ar mantendo um que não está. **Nada é mesclado**: contatos e horários do arquivado não migram; a moderação copia o que valer.
4. **Dados cadastrais pela moderação** (`mc.business_core_update`): nome (o *slug* não muda: URL estável), categoria principal, endereço (com visibilidade) e **pin**. Sem geocodificador (ADR 0003: "confirmação manual do ponto"): a pessoa cola a coordenada conferida num mapa; o banco valida a faixa do território brasileiro e o **limite do município**. Mudar o endereço de quem tem pin exige **marcar o novo ponto, remover o pin ou confirmar** que ele continua certo. Motivo obrigatório; antes/depois em `business_history`; a trilha geral guarda só os campos. Cadastro `importado` mexido por pessoa vira `em_revisao` (a importação não sobrescreve o que uma pessoa ajustou).
5. **Defesa em profundidade:** o dono deixa de poder renomear e de escrever endereço/categoria por escrita direta (gatilho de colunas restritas e políticas de escrita só para a moderação). A API nunca fez isso; agora o banco também recusa.
6. **Telas:** abas **Candidatos** e **Duplicidades** em `/moderacao/<cidade>` — que agora abre também para cidade em preparação (só essas duas abas; posse, correções e denúncias dependem de perfil público) — e a seção **Dados cadastrais (moderação)** no editor do perfil.

## Consequências

- O caminho "importado → no ar" agora existe e é sempre humano. Revisar ~500 perfis para o lançamento é trabalho manual (um a um), coerente com "nenhuma publicação automática"; mitigação: filtros por nome e categoria, contadores, sinais visíveis.
- A detecção roda sobre a cidade inteira ao fim de cada importação. Custo medido no PostgreSQL real (ver `docs/qa/f1-evidencias.md` §8); cresce com o tamanho dos blocos, não com o quadrado da cidade.
- Sem geocodificação, perfis importados continuam **sem pin** (só lista) até alguém marcar o ponto.
- O piloto precisa de uma decisão do dono para a **abertura da cidade** publicar os aprovados (pendência registrada).

## Alternativas

- *Publicar automaticamente quem passa nas regras*: rejeitada (PRD: "registro candidato, não página pública automática").
- *Mesclar duplicidades com regra de prevalência de campo*: rejeitada por ora (PRD: nunca mesclar ambíguo; risco de sobrescrever dado verificado). Pode voltar como "copiar campos" assistido.
- *Comparar todo par da cidade por trigramas*: rejeitada (quadrático; ~70 milhões de pares com 12 mil cadastros).
- *Geocodificar pelo Nominatim público*: proibido (ADR 0003, política do serviço).
