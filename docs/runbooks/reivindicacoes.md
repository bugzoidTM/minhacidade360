# Reivindicações de perfil — operação da moderação (F1-05b)

**Quem decide:** moderador da cidade (ou administrador com 2º fator). **Como (hoje, só API):** fila em `GET /v1/cities/{cidade}/claims`, detalhe e documentos em `/v1/claims/{id}`, decisão em `POST /v1/claims/{id}/decision`. Telas: F1-06.

## Critério para APROVAR

Aprove só quando a prova ligar **esta pessoa a esta empresa** (o CNPJ do perfil):
- contrato social/requerimento de empresário/cartão CNPJ **e** documento da pessoa que mostre que ela é o sócio/titular/representante; **ou**
- procuração/ato que a nomeie representante legal.
Dúvida? **Rejeite com motivo claro e amigável** (o solicitante lê o texto): "Faltou o documento que mostra seu nome como sócio. Envie o contrato social completo." — ele pode pedir de novo com provas melhores.
Nunca aprove por mensagem convincente, por telefonema ou por conhecer o CNPJ (público). **Não pode aprovar o próprio pedido** (o banco impede).

## Dados e retenção

Os documentos são sensíveis (LGPD): **baixe só o necessário, não encaminhe, não salve em pasta pessoal**. Cancelados somem na hora; decididos são apagados após 90 dias:
`node dist/auth.js limpar-evidencias --dias 90` (serviço Swarm de execução única, como o de migração) — **agendar quinzenalmente** (decisão de agenda pendente; hoje é manual).

## Casos de exceção

| Situação | O que fazer |
|---|---|
| Duas pessoas dizem ser donas | Rejeite ambas com motivo e peça contato com o suporte; confirme por canal independente (telefone do estabelecimento, visita) antes de aprovar uma |
| Dono antigo saiu / fraude descoberta depois da aprovação | O **administrador** revoga o vínculo (`memberships.status = 'revogado'`) e volta o selo (`verificado → nao_reivindicado`); registrar o motivo. Fluxo próprio de revogação: F1-06 |
| Solicitante perdeu o acesso à conta | Recuperação de conta: `docs/runbooks/contas-e-acesso.md` |
| Pedido parado (> 7 dias) | Decida ou rejeite com "precisamos de mais tempo"; o limite de 5 pedidos abertos por pessoa não deve virar bloqueio permanente |
