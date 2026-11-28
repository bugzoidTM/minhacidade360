# ADR 0007 — Pagamentos e cobrança

**Estado:** **Proposta — Fase 2** (nada é implementado agora) · **Requisitos:** F2-01, F2-02, PRD §6

## Contexto

A monetização é por **assinatura do comerciante** (receita da NUTEF), com Pix. O PRD sugere "Woovi ou outro
gateway após confirmar Pix, recorrência e webhooks; renovação manual se necessária". A casa já usa a conta
Woovi da NUTEF em outros produtos e tem uma restrição registrada: **nada de saldo de terceiros na conta da
Nutef** (parecer sobre conta-bolsão, Res. BCB 518/2025).

## Decisão proposta

1. **Adaptador de cobrança** atrás de uma interface (`createCharge`, `getCharge`, `verifyWebhook`, `refund`),
   para trocar de gateway sem tocar no domínio.
2. **Fonte da verdade = pagamento confirmado e reconciliado**, nunca o retorno do navegador. Webhook
   autenticado por assinatura, **idempotente** (chave única `external_id`) e reconciliado por rotina.
3. Estados `pending → active → past_due → canceled/expired`, tolerância configurável (hipótese: 3 dias) e
   **downgrade ao plano gratuito** sem apagar o cadastro básico. Limites (`entitlements`) **impostos no servidor**.
4. **Só a NUTEF recebe** (assinatura do comerciante). Cupons/clube/marketplace (F4+) **não** movimentam dinheiro
   de terceiros pela NUTEF sem decisão jurídica específica.
5. Pagar/estornar/trocar plano com valor ou destinatário diferente do que o usuário confirmou é proibido ao
   agente; reembolso exige humano.

## O que preciso do dono (na F2)

Confirmar o gateway, se há recorrência Pix e o custo por transação; emissão de nota fiscal (contabilidade).
