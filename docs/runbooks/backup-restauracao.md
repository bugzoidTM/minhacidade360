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

## Backup local diário (desde 29/11/2026)

`infra/cron/backup-diario.sh` no crontab do root da VPS às **04:15** (antes da limpeza das 04:30): `backup.sh` com o
contêiner do `mc360_db`, cópias cifradas em `/root/backups/mc360` (14 dias), chave em
`/root/minhacidade360-segredos/backup.key` (0600, gerada na VPS, nunca impressa). Log: `/var/log/mc360-backup.log`.
⚠️ Sem cópia da chave fora da VPS, o backup externo não serve para nada: ao ligar o externo, guardar a chave no
gerenciador de senhas do dono (nunca junto dos arquivos).

## Backup externo — orçamento R$ 0 (dono, 29/11/2026)

Sem cópia **fora da VPS**, perder a VPS perde tudo. Caminho escolhido dentro de R$ 0: **Cloudflare R2 na camada
gratuita** (10 GB; o banco cifrado tem poucos MB). Falta o dono: habilitar o R2 na conta da Cloudflare (ela pede um
meio de pagamento cadastrado mesmo sem cobrança), criar o bucket `mc360-backup` e um token de API **só desse bucket**
com permissão de escrita. Depois a engenharia configura o `rclone` na VPS com esse token e liga o envio
(`BACKUP_UPLOAD_CMD` no `backup-diario.sh`).
Alternativa sem cadastro novo: o PC do dono puxa a cópia cifrada uma vez por dia (depende do PC ligado).
Regra: cópia criptografada **antes** de sair; a chave (`BACKUP_KEY_FILE`) **não** fica junto dos backups nem no Git.

## Rotina (após staging autorizado)

Diário `backup.sh` (fora do pico) → monitorar retorno ≠ 0 → mensal `restore-test.sh` com o backup mais recente.
Rodar o teste de restauração contra a **cópia**, nunca apontando `PGURL_ADMIN` para o banco em produção sem ler o
cabeçalho do script.
