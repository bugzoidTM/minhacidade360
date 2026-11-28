# Reivindicações de perfil — operação da moderação (F1-05b/c)

**Quem decide:** moderador da cidade (ou administrador com 2º fator). O vínculo de moderador é concedido pelo operador (`auth.js criar-usuario --papel moderador --cidade <slug>`; ver `contas-e-acesso.md`) — nenhuma tela concede papel.

## Telas (F1-05c)

| Quem | Onde | O que faz |
|---|---|---|
| Visitante | página do perfil → **"Sou o dono desta empresa"** (só aparece enquanto o perfil não é verificado) → `/<cidade>/empresas/<slug>/reivindicar` | Pede login/cadastro, e então o vínculo (proprietário, sócio, representante legal), mensagem opcional e de 1 a 3 provas (PDF/JPEG/PNG, ≤ 2 MB) |
| Solicitante | `/conta/pedidos` | Vê a situação (em análise, aprovado, rejeitado com o motivo, cancelado), baixa o que enviou, envia mais uma prova (até 3) e cancela (com confirmação) |
| Moderação | `/moderacao/<cidade>` (atalho em `/conta`) | Fila por situação (em análise, aprovados, rejeitados), com quem pediu, a mensagem e as provas; **Aprovar** fica indisponível sem prova (o botão explica) e **Rejeitar** exige motivo de ≥ 10 caracteres, que o solicitante lê |

Ainda **não há aviso por e-mail**: o solicitante precisa voltar a `/conta/pedidos` para ver a decisão (a tela diz isso). Moderador com 2º fator ativo é levado a `/conta/verificacao` antes de ver a fila.
As provas **baixam como anexo** (nunca abrem no navegador do site): abra no computador com um leitor de PDF/imagem. Quem decide continua sendo o banco: um moderador de outra cidade, ou o próprio solicitante, recebe recusa mesmo que acerte a URL.

A API continua disponível para automação: fila em `GET /v1/cities/{cidade}/claims`, detalhe e documentos em `/v1/claims/{id}`, decisão em `POST /v1/claims/{id}/decision`.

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
