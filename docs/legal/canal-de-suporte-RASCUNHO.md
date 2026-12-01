# Canal de suporte e de direitos do titular — RASCUNHO

> Proposta para aprovação do dono (Etapa 3, 01/12/2026). Depende da pendência nº 5 do STATUS: qual endereço aparece.
> **Nada foi criado** (nenhuma caixa de e-mail nova, nenhuma mensagem enviada).

## Proposta

| Item | Proposta | Por quê |
|---|---|---|
| Endereço | Uma caixa nova no servidor de e-mail da NUTEF — `minhacidade360@nutef.com` (ou `contato@nutef.com`) | R$ 0; mesmo servidor do `nao-responda@nutef.com` já em uso; como as outras caixas, **com cópia ao Yahoo do dono** |
| Onde aparece | `/para-empresas` (já preparado: variável `MC_SUPPORT_EMAIL`), rodapé, Termos e Política de Privacidade | Um único endereço para tudo |
| Quem responde | O dono (moderador hoje) | Volume previsto baixo no piloto |
| Prazos | Empresas: 2 dias úteis. Privacidade (LGPD): até 15 dias | Art. 19 da LGPD |
| WhatsApp | **Não** (regra da casa: número pessoal nunca automatizado; o oficial é de outro negócio) | — |

## O que o próprio site já resolve sem e-mail

- Sugerir correção e denunciar: botões no perfil (fila da moderação, com motivo registrado).
- Reivindicar o perfil e cadastrar a empresa: formulários com envio de documento cifrado.
- Tirar do ar: a moderação faz na hora (despublicação imediata, inclusive do Explorer — testado na Etapa 3).

## Respostas-modelo

**Retirada a pedido (empresa ou titular):** "Recebemos seu pedido em [data]. O perfil [nome] foi retirado do guia em
[data] e registramos uma supressão para que ele não volte na próxima atualização do cadastro público. Se quiser voltar
ao guia no futuro, use 'Cadastrar minha empresa'."

**Acesso aos dados (LGPD):** "Sobre [nome/CNPJ], guardamos: [lista do que existe — perfil, histórico, pedidos]. Fonte:
[cadastro público da Receita Federal / informado por você]. Não guardamos telefone nem e-mail do cadastro da Receita."

**Correção de dado:** "Corrigimos [campo] em [data]. A mudança aparece no site em até 30 segundos."

## Para ligar (quando o dono aprovar)

1. Criar a caixa no Stalwart e ligar a cópia ao Yahoo (`copia-dono.py ligar`, como as outras caixas).
2. `MC_SUPPORT_EMAIL=<endereço>` no serviço web do staging (`docker service update --env-add …`).
3. Trocar `[e-mail de suporte]` nos Termos e na Política e publicar as páginas.
