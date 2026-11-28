# Resposta a incidentes (esqueleto)

Aplica-se a partir do staging. **Ainda não há ambiente público**; este roteiro existe para a F1.

| Gravidade | Exemplos | Primeira ação |
|---|---|---|
| Crítica | Vazamento de dado pessoal, acesso indevido entre cidades, segredo exposto | Conter (despublicar/suspender cidade; revogar credencial), preservar `audit_logs`, avisar o dono **imediatamente** |
| Alta | Indisponibilidade > 30 min, backup falhando, publicação indevida | Reverter o release; despublicar o perfil (transição imediata `publicado → suspenso`) |
| Média/Baixa | Dado incorreto, lentidão | Fila de correção; acompanhar |

## Passos

1. **Conter** — `UPDATE mc.cities SET status='suspensa'` (cidade inteira sai do público pela RLS) ou
   suspender o perfil; revogar o segredo no cofre/Docker secret e rotacionar.
2. **Avaliar** — consultar `mc.audit_logs` (administrador com MFA): quem, o quê, quando. O RLS e a trilha
   imutável permitem delimitar o alcance.
3. **Comunicar** — dono; titulares afetados e ANPD quando a LGPD exigir (⚖️ prazo e critério a definir com o jurídico).
4. **Corrigir e testar** — escrever o teste que reproduz o incidente **antes** da correção.
5. **Registrar** — pendência/decisão no El-OS (`10-inbox/pendencias/`, `00-core/decisoes/`) e armadilha em `ARMADILHAS.md`.

## Contatos e canais

A definir pelo dono (canal de suporte público e e-mail do encarregado). Alertas de sistema: Telegram do dono
(padrão da casa); **nunca** WhatsApp pessoal.
