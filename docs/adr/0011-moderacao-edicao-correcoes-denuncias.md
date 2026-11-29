# ADR 0011 — Moderação: edição auditável do perfil, correções, denúncias e despublicação imediata

**Estado:** Aceita (28/11/2026) · **Requisitos:** F1-06a/b, PRD §2.1 ("botão de correção, denúncia e reivindicação"), §4 ("despublicação"), §8 ("proteção contra spam e abuso", LGPD) · **Complementa:** ADR 0002, 0009 e 0010

## Contexto

Depois da reivindicação (ADR 0010) existem donos verificados, mas eles ainda não conseguem manter o perfil em dia, e o visitante não tem como avisar que um dado está errado ou que um perfil é golpe.
Três riscos: (a) **edição sem rastro** — alguém muda o telefone de uma empresa e ninguém sabe quem nem quando; (b) **denúncia como arma** — um concorrente derruba o perfil do outro com denúncias em massa; (c) **perfil perigoso no ar** — dado pessoal exposto ou golpe precisam sair da busca depressa.
O PRD pede "despublicação imediata" e "trilha em `audit_logs`".

## Decisão

1. **Toda escrita passa por função do banco** (`mc.profile_update`, `mc.business_suspend/reopen`, `mc.correction_*`, `mc.report_*`, migração 0015), como na ADR 0010: as tabelas novas só têm política de **leitura**; a função confere quem pergunta, aplica a regra e grava o fato e o rastro na MESMA transação.
2. **O dono edita descrição, contatos e horários** (`business.edit_profile`; a moderação também, `business.moderate`). **Endereço, nome e categoria não** — mudam por correção decidida pela moderação: não há geocodificação contratada, e trocar o texto do endereço sem refazer o pin deixaria o mapa mentindo.
   O envio é a lista **inteira** (substituição): o banco compara, grava só o que mudou e devolve os campos alterados. Tudo ou nada: um campo inválido desfaz também os válidos do mesmo envio.
3. **Histórico com antes/depois** em `mc.business_history` (append-only, sem FK de propósito, política de leitura própria: quem edita ou modera a empresa). A trilha geral (`audit_logs`) recebe só **quais campos** mudaram, nunca valores — contato e texto livre não vão para ela. Origem do dado vira `comerciante` (dono) ou `manual` (moderação), e o contato editado recebe `verified_at`.
4. **Contato só se for utilizável:** a API valida cada valor pelo mesmo critério que a página usa para montar o link seguro (telefone/WhatsApp com DDD e pontuação comum, e-mail simples, site e redes só http(s), sem usuário/senha e com ponto no domínio). `javascript:`, `data:` e `ftp://` são recusados.
5. **Correção sugerida** (qualquer pessoa autenticada, empresa **pública**): campo da lista + texto de 3 a 500 caracteres. A **moderação decide por pessoa** e *aceitar* significa "já apliquei no perfil" — o sistema **não aplica texto livre sozinho**. Quem pode editar o perfil edita direto (não sugere). Antiabuso: 1 aberta por campo e empresa, 3 por pessoa e empresa, 10 por pessoa, 30 por empresa.
6. **Denúncia** (motivo da lista; "outro" exige explicação): decidida por **pessoa**, com motivo obrigatório (10–500 caracteres). Procedente pode **tirar o perfil do ar na mesma transação**. **Nada suspende automaticamente**: muitas denúncias viram *prioridade* (e um contador, sempre com o aviso de que quantidade não prova nada), nunca punição — senão denunciar vira arma contra concorrente.
   Antiabuso: 1 aberta por pessoa e empresa, 5 por pessoa, 50 por empresa; dono e moderação não denunciam a própria empresa; ninguém decide a própria correção/denúncia. Quem denuncia vê só a situação (sem a nota interna).
7. **Despublicação imediata:** `mc.business_suspend` põe o perfil em `suspenso` (transição já permitida) e as visões públicas (`mc.v_public_*`, ADR 0009) o escondem **na hora** na API e na busca; a página do site pode levar **até 30 s** (cache de dados do Next). Só a moderação da cidade suspende e reabre, sempre com motivo, e o dono não reedita perfil suspenso.
8. **Telas**: editor do perfil (`/conta/empresas/<cidade>/<slug>`), "Sugerir uma correção" e "Denunciar" (`.../corrigir`, `.../denunciar`, `noindex`), situação em `/conta/pedidos` e o painel `/moderacao/<cidade>` com uma aba por fila (posse, correções, denúncias, perfis fora do ar).

## Consequências

- Duas fontes da verdade para o formato do contato (a validação da API e o `contactHref` da página) precisam andar juntas; há teste dos dois lados.
- Aceitar uma correção depende de a pessoa da moderação ter aplicado a mudança antes. É uma regra de processo (runbook `moderacao.md`), não uma garantia do banco.
- A decisão é sempre humana: com a F1 ainda sem equipe de moderação formada, a fila pode crescer. Mitigações: prioridade visível, limites por pessoa/empresa e, adiante, SLA e alertas.
- Sem aviso por e-mail ao autor; ele consulta `/conta/pedidos` (depende da decisão do e-mail transacional).
- Duplicidades e a fila de revisão de candidatos a publicação (F1-06c) **não** entram aqui.

## Alternativas

- *Suspensão automática por N denúncias*: rejeitada (arma contra concorrente; viola "nenhuma punição sem decisão humana").
- *Aplicar a correção automaticamente a partir do texto*: rejeitada (texto livre; o endereço exige geocodificação e conferência no mapa).
- *Edição por escrita direta com RLS (como a política já permitia ao dono)*: rejeitada para o caminho da API — sem antes/depois nem validação de contato; a política antiga continua só como defesa em profundidade.
- *Denúncia anônima*: rejeitada por ora — sem CAPTCHA gratuito confiável nem verificação de e-mail, a conta com limites é o freio mais barato. O canal de direitos da LGPD (remoção a pedido do titular) é separado e depende de decisão do dono sobre o e-mail do encarregado.
