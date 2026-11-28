# Orçamento de provedores (F0-05)

O PRD pede "orçamento máximo mensal de APIs e mídia" (decisão pendente do dono). Meta do plano: **custo
adicional zero** na Fase 0/1, usando a VPS existente.

| Item | Necessário quando | Custo hoje | Alternativa / observação |
|---|---|---|---|
| VPS (8 vCPU/32 GB compartilhada) | F0 staging | **R$ 0 adicional** (já paga) | Capacidade livre **não medida**; limites iniciais: db 0,75 CPU/512 MB, api 0,5/256 MB, web 0,5/384 MB (**somar ≈ 1,75 CPU / 1,15 GB**) |
| Domínio/DNS do produto | Antes de qualquer lançamento | A definir (R12) | `nutef.com` é da casa (atenção: domínio expira 22/12 — memória do El-OS) |
| Mapa-base | F1 | **R$ 0** (PMTiles próprio) | Opções B/D no ADR 0003 |
| Geocodificação | F1 (baixo volume) | **R$ 0** (Nominatim próprio) **se** houver RAM; senão, confirmação manual do ponto | Regional: requisitos não localizados — medir |
| Backup externo | F1 | **A decidir** (centavos a poucos reais/mês para dezenas de GB) | Ver `backup-restauracao.md` |
| E-mail transacional | F1 (reivindicação) | A decidir | A casa tem servidor próprio (Stalwart); reputação de IP é risco |
| CI | F1 | R$ 0 (plano gratuito do GitHub, repositório privado com minutos limitados) | Repositório ainda **não criado** |
| 3D (Cesium ion Commercial) | F4, se aprovado | US$ 149+/mês | ADR 0005 |
| Gateway de pagamento | F2 | Taxa por transação (a confirmar) | ADR 0007 |
| IA | F3 | A medir (teto por busca) | PRD F3: desativar se exceder o teto |

**Pedido ao dono:** definir o teto mensal (sugestão para F0/F1: R$ 0 em serviços novos; até R$ X só para backup externo).
