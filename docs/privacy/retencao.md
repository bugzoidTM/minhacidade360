# Retenção (proposta do PRD §8, a validar)

| Dado | Prazo proposto | Estado de implementação |
|---|---|---|
| Evidências de reivindicação | 90 dias após a decisão (salvo disputa/obrigação legal) | F1-05 (não existe ainda) |
| Logs operacionais (aplicação/acesso) | 90 dias | Logs sem token/PII; rotação definida no deploy (staging) |
| `audit_logs` | Operacional 90 dias; **trilha legal a definir** ⚖️ | Tabela imutável criada; **expurgo/particionamento ainda não**: a imutabilidade (gatilho) bloqueia `DELETE` — exigirá rotina própria `SECURITY DEFINER` na F1 |
| Analytics | 12 meses, agregados | F1-07 |
| `source_records.payload` | Até `retention_until` (campo existe) | Rotina de expurgo na F1-01 |
| Dados brutos do CNPJ | Não retidos (streaming); só candidatos | ETL implementado |
| Backups | Retenção local 14 dias; externa a definir | `infra/backup/backup.sh` (14 dias padrão) |
| Obrigações legais/fiscais | Conforme política específica | Contabilidade (F2) |

Regra: **bloquear exclusão apenas com obrigação legal documentada**; nunca reter "por conveniência".
