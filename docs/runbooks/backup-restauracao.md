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
| Restauração **na VPS** com o esquema atual | `infra/backup/restaurar-na-vps.sh` (staging, 01/12/2026) | ✔ **32 tabelas idênticas** |
| Envio ao destino externo, retenção, download, conferência do SHA-256 e restauração da cópia baixada | `enviar-r2.sh` + `testar-r2.sh` na VPS, primeiro com destino local e depois **no R2 de verdade** (01/12/2026) | ✔ cópia no R2 restaurada idêntica |

## Backup local diário (desde 29/11/2026)

`infra/cron/backup-diario.sh` no crontab do root da VPS às **04:15** (antes da limpeza das 04:30): `backup.sh` com o
contêiner do `mc360_db`, cópias cifradas em `/root/backups/mc360` (14 dias), chave em
`/root/minhacidade360-segredos/backup.key` (0600, gerada na VPS, nunca impressa). Log: `/var/log/mc360-backup.log`.
⚠️ Sem cópia da chave fora da VPS, o backup externo não serve para nada: ao ligar o externo, guardar a chave no
gerenciador de senhas do dono (nunca junto dos arquivos).

## Backup externo — Cloudflare R2, camada gratuita (dono, 29/11 e 01/12/2026)

Sem cópia **fora da VPS**, perder a VPS perde tudo. Escolha do dono (01/12/2026): **Cloudflare R2 na camada
gratuita**. A engenharia já deixou pronto: `infra/backup/enviar-r2.sh` (envio da cópia cifrada + `.sha256`,
conferência do tamanho no destino, retenção de 35 dias só dos arquivos do backup), `testar-r2.sh` (baixa o mais
recente, confere o SHA-256 e restaura num banco temporário) e o `backup-diario.sh` liga o envio sozinho quando existe
`/root/minhacidade360-segredos/rclone-r2.conf`. Ferramenta: `rclone` oficial em contêiner (`rclone/rclone:1.69.1`).

**Estado (01/12/2026): ✅ LIGADO.** R2 ativado (US$ 0/mês, conta Cloudflare do login; o Account ID fica no `rclone-r2.conf` da VPS, não aqui), bucket `mc360-backup` (Standard, privado), token do dono gravado na VPS pelo `configurar-r2.sh`. Conferido: a cópia cifrada está no R2 e o `testar-r2.sh` baixou, conferiu o SHA-256 e restaurou num banco temporário idêntico à origem. A partir das 04:15 de 02/12 o envio é diário e automático.

### Nunca passar da cota grátis (pedido do dono, 01/12/2026)

Só o `enviar-r2.sh` escreve no bucket (o token vale só para ele), e ele mesmo se limita:

| Limite | Padrão | O que acontece |
|---|---|---|
| Espaço — teto | 5 GB (metade dos 10 GB grátis) | Se o envio deixaria o bucket acima disso, **não envia** (a cópia local continua), sai com 10 e avisa: hora de ligar o backup no PC |
| Espaço — alerta | 2 GB | Envia e avisa: planejar o backup no PC |
| Operações | 4 envios por dia (o normal é 1) | Bloqueia o envio a mais e avisa. Cada envio faz ~8 operações de classe A: ~250/mês contra 1 milhão grátis |

Aviso: Telegram (`/root/minhacidade360-segredos/telegram.env`, 0600, mesmo bot e chat dos avisos do CasoCerto); teste enviado em 01/12/2026. Ajustar: `MC360_R2_TETO_GB`, `MC360_R2_ALERTA_GB`, `MC360_R2_MAX_ENVIOS_DIA`. Uso hoje: 0,01 GB.

**1º envio automático conferido (02/12/2026):** o cron das 04:15 gerou e enviou `mc360-20261202T071502Z.dump.enc`
(7.155.152 bytes, envio 1 de 4 do dia, bucket em 0,01 GB); `rclone lsl` no bucket mostra o arquivo e o `.sha256`.

**Lacuna conhecida (auditoria F1C):** o teto mede **só o bucket `mc360-backup`**, não a conta inteira. A cota grátis
do R2 (10 GB, 1 milhão de operações classe A e 10 milhões classe B por mês) é **por conta**: se outro projeto usar R2
na mesma conta, o somatório pode passar dela sem este script ver. O token só enxerga este bucket (de propósito), então
a medida da conta inteira só existe no painel. Fecho recomendado (dono, R$ 0): **alerta de uso/orçamento no painel da
Cloudflare** (Billing → notificações) e não criar outro bucket nesta conta sem rever o teto.

### O que só o dono faz (≈ 10 min, uma vez)

1. **Ativar o R2:** painel da Cloudflare → **R2 Object Storage** → ativar o plano. A Cloudflare pede um meio de
   pagamento cadastrado mesmo na camada gratuita (sem cobrança dentro dos limites: 10 GB-mês, 1 milhão de operações de
   escrita e 10 milhões de leitura por mês; sem taxa de saída). Nosso uso previsto: ~250 MB e ~5 operações por dia.
2. **Criar o bucket** `mc360-backup`: local **automático**; classe de armazenamento **Standard** (a "Infrequent
   Access" cobra por leitura e fica fora da camada gratuita).
3. **Criar o token:** R2 → **Manage API tokens** → **Create API token** → permissão **Object Read & Write**, aplicado
   **só ao bucket** `mc360-backup`, sem validade. A tela mostra uma única vez o **Access Key ID**, a **Secret Access
   Key** e o endereço com o **Account ID** (`https://<account-id>.r2.cloudflarestorage.com`).
4. **Na VPS, por SSH, você mesmo** (a chave não passa por conversa nem vai para o Git):
   `sh /root/minhacidade360/infra/backup/configurar-r2.sh` — cole o Account ID, a Access Key ID e a Secret. O script
   grava a configuração (0600), testa o acesso, envia o backup mais recente, baixa de volta e restaura num banco
   temporário. No fim, oferece mostrar a **chave de criptografia** do backup.
5. **Guardar a chave de criptografia no seu gerenciador de senhas** (`cat /root/minhacidade360-segredos/backup.key`):
   sem ela, a cópia do R2 não abre se a VPS se perder. Nunca guardar a chave junto dos backups.

Depois disso: o backup das 04:15 envia sozinho (log `/var/log/mc360-backup.log`, linha `r2: enviado …`). Teste
mensal da cópia externa: `sh /root/minhacidade360/infra/backup/testar-r2.sh`. Trocar o token: rodar o
`configurar-r2.sh` de novo. Desligar: apagar `/root/minhacidade360-segredos/rclone-r2.conf`.

Regra: cópia criptografada **antes** de sair; a chave (`BACKUP_KEY_FILE`) **não** fica junto dos backups nem no Git.

## Rotina (após staging autorizado)

Diário `backup.sh` (fora do pico) → monitorar retorno ≠ 0 → mensal `restore-test.sh` com o backup mais recente.
Rodar o teste de restauração contra a **cópia**, nunca apontando `PGURL_ADMIN` para o banco em produção sem ler o
cabeçalho do script.
