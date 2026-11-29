# Moderação — correções, denúncias e perfis fora do ar (F1-06)

**Quem decide:** moderador da cidade (ou administrador com 2º fator, ou operador regional). O vínculo é concedido pelo operador (`contas-e-acesso.md`). **Toda decisão é de uma pessoa; nada acontece sozinho** — nem a quantidade de denúncias tira um perfil do ar.
Painel: `/moderacao/<cidade>` (atalho em `/conta`), uma aba por fila: **Pedidos de posse** (ver `reivindicacoes.md`), **Correções**, **Denúncias** e **Perfis fora do ar**.

## Correções sugeridas

1. Leia o que a pessoa propõe e **confira por outro caminho** (visita, telefone do estabelecimento, página oficial). Nome de quem sugeriu e e-mail aparecem só para você; não os repasse.
2. Para **descrição, contato e horário**: abra "Editar o perfil", aplique a mudança (fica no histórico como "Moderação", com antes/depois) e só então **Aceitar**. Aceitar significa "já apliquei": o sistema não aplica o texto sozinho.
3. Para **nome, endereço e categoria**: ainda **não há tela** (precisa de geocodificação e conferência no mapa, F1-06c). Hoje: rejeite com "ainda não conseguimos alterar este dado pelo site" *ou* deixe em análise e peça ao operador; **não aceite sem aplicar**.
4. Rejeitar exige motivo de 10 a 500 caracteres e a pessoa **lê o texto**: seja específico e amigável ("Não conseguimos confirmar este telefone; se for seu, envie…" — nunca acusação).
5. Dono e moderação não sugerem correção: editam direto.

## Denúncias

| Motivo | Prioridade | Como conferir | Quando suspender |
|---|---|---|---|
| Dados pessoais | **alta** | Há telefone/endereço de casa/documento de pessoa? Quem é a pessoa? | Se for dado pessoal indevido: **suspenda**, corrija o perfil (edição) e **reabra** com o motivo "dado removido e conferido" |
| Golpe ou fraude | **alta** | Há queixa concreta (cobrança, falsa identidade)? Confira contatos e o cadastro | Se confirmado: suspenda; mantenha suspenso até a conclusão |
| Conteúdo ofensivo/ilegal | normal | Leia descrição e contatos | Corrija o texto (edição) e mantenha no ar; suspenda só se o conteúdo for grave |
| Empresa inexistente/fechada | normal | Confirme por outro canal | Suspenda só com confirmação (fechou) |
| Repetida | normal | Compare com o outro perfil (CNPJ) | Normalmente não suspende: mantenha o correto |
| Outro | normal | Depende da explicação | Caso a caso |

- **Procedente** pede o que foi conferido (10–500 caracteres, sem dados pessoais, fica no histórico do perfil); a caixa "Tirar o perfil do ar agora" vem **marcada** nas prioritárias, mas é você quem confirma. **Improcedente** também pede motivo.
- **Muitas denúncias para a mesma empresa não provam nada.** A tela mostra o número como sinal, com esse aviso. Desconfie de lote vindo de contas novas e **não** suspenda por quantidade: confira o conteúdo. Suspeita de ataque coordenado → registre em `10-inbox/pendencias/` e acione o operador (revogar sessões/desativar contas, `contas-e-acesso.md`).
- Você não pode decidir uma denúncia **sua**; o banco impede.

## Perfil fora do ar

- "Tirar do ar" (no editor do perfil, painel da moderação) some com o perfil da **busca e da API** na hora; a **página do site** pode levar **até 30 segundos** (cache). O dono **não consegue** editar enquanto suspenso (só a moderação).
- Para devolver: aba **Perfis fora do ar** → "Abrir para devolver ao ar" → motivo (10–500). Tudo fica no histórico: quem, quando e por quê.
- Tirar do ar por **dado pessoal** deve ser **rápido**: priorize essas denúncias; corrija e reabra assim que o dado sair.

## Histórico (auditoria)

Cada mudança de perfil e cada suspensão/reabertura fica em `mc.business_history` (append-only; só leitura para quem edita ou modera a empresa), com **antes/depois**. A trilha geral (`mc.audit_logs`) guarda só *quais campos* mudaram. Para investigar:
`SELECT at, actor_role, kind, field, old_value, new_value, reason FROM mc.business_history WHERE business_id = '<id>' ORDER BY id DESC;` (como dono do esquema, via serviço de execução única).

## Limites desta etapa

Sem aviso por e-mail ao autor (ele consulta `/conta/pedidos`); sem edição de nome/endereço/categoria pela moderação; sem duplicidades e sem fila de revisão de candidatos (F1-06c); correções e denúncias decididas ainda **não têm prazo de retenção implementado** (proposta: 12 meses; decisão do dono); sem SLA nem alerta de fila parada (acompanhe `Em análise`).
