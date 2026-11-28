# Backup e restauração

Metas do PRD §8: **RPO 24 h, RTO 4 h**, backup criptografado externo diário, teste de restauração antes do
lançamento e mensal.

## Ferramentas

| Script | Função |
|---|---|
| `infra/backup/backup.sh` | `pg_dump -Fc` → AES-256 (PBKDF2, 600 mil iterações) → `.sha256` → retenção local (14 dias) → envio externo opcional (`BACKUP_UPLOAD_CMD`) |
| `infra/backup/restore-test.sh` | Restaura num **banco temporário**, compara **tabela a tabela** (contagem + hash) com a origem, confere RLS ligada, apaga o temporário |

## O que foi comprovado e onde

| Comprovação | Onde | Estado |
|---|---|---|
| Cópia física do diretório de dados restaurada em instância nova: **todas as tabelas idênticas**, RLS/papéis/auditoria íntegros, migrações sem pendência | `packages/db/test/backup-restore.test.ts` (PGlite) | ✔ **local** |
| `pg_dump` → `pg_restore` em PostgreSQL de verdade, mesma comparação | `infra/backup/restore-test.sh` no job `db-real` do CI | ⏳ **ainda não executado** (sem Docker/`psql` neste PC; o CI não rodou) |
| Sintaxe e LF dos scripts, ausência de segredos | `tests/tooling/infra.test.ts` | ✔ |
| Restauração **na VPS** | staging | ⏳ aguarda autorização |

## Backup externo — decisão pendente

Sem cópia **fora da VPS**, perder a VPS perde tudo (o script avisa). Opções (custo a decidir pelo dono): bucket
de objetos de baixo custo (R2/B2/Wasabi), outra VPS, ou o MinIO **em outro host**. Regra: cópia criptografada
**antes** de sair; a chave (`BACKUP_KEY_FILE`) **não** fica junto dos backups nem no Git.

## Rotina (após staging autorizado)

Diário `backup.sh` (fora do pico) → monitorar retorno ≠ 0 → mensal `restore-test.sh` com o backup mais recente.
Rodar o teste de restauração contra a **cópia**, nunca apontando `PGURL_ADMIN` para o banco em produção sem ler o
cabeçalho do script.
