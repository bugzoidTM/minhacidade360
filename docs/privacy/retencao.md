# Retenção (proposta do PRD §8, a validar)

| Dado | Prazo proposto | Estado de implementação |
|---|---|---|
| Evidências de reivindicação | 90 dias após a decisão (salvo disputa/obrigação legal) | **Agendado** (`infra/cron/limpeza-diaria.sh`, 04:30, `auth.js limpar-evidencias --dias 90`) — conferido em 01/12/2026 |
| Correções, denúncias e histórico de mudanças do perfil (F1-06) | 12 meses após a decisão (dono, 29/11/2026) | **Implementado** (migração 0018; `auth.js limpar-registros --meses 12` no expurgo diário das 04:30) |
| Logs operacionais (aplicação/acesso) | 90 dias | Logs sem token/PII; rotação definida no deploy (staging) |
| `audit_logs` | Operacional 90 dias; **trilha legal a definir** ⚖️ | Tabela imutável criada; **expurgo/particionamento ainda não**: a imutabilidade (gatilho) bloqueia `DELETE` — exigirá rotina própria `SECURITY DEFINER` na F1 |
| Analytics | 12 meses, agregados | **Implementado** (F1-07c, migração 0021): `mc.records_purge` apaga os dias com mais de 12 meses no expurgo diário das 04:30 |
| `source_records.payload` | Até `retention_until` (campo existe) | Rotina de expurgo na F1-01 |
| Dados brutos do CNPJ | Não retidos (streaming); só candidatos | ETL implementado |
| Backups | Retenção local 14 dias; externa a definir | `infra/backup/backup.sh` (14 dias padrão) |
| Obrigações legais/fiscais | Conforme política específica | Contabilidade (F2) |

Regra: **bloquear exclusão apenas com obrigação legal documentada**; nunca reter "por conveniência".
