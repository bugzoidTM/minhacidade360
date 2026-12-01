#!/bin/sh
# Liga o backup externo no Cloudflare R2 (camada gratuita). RODE NA VPS, VOCÊ MESMO, por SSH — assim o token não passa
# por conversa nenhuma nem vai para o Git:
#     sh /root/minhacidade360/infra/backup/configurar-r2.sh [bucket]      (padrão: mc360-backup)
# Antes, no painel da Cloudflare (docs/runbooks/backup-restauracao.md): ativar o R2, criar o bucket e um token de API do
# R2 com "Object Read & Write" SÓ nesse bucket. O painel mostra o Account ID, a Access Key ID e a Secret Access Key.
# O que este script faz: grava /root/minhacidade360-segredos/rclone-r2.conf (0600), testa o acesso, envia o backup local
# mais recente, baixa de volta e restaura num banco temporário. A partir daí o backup das 04:15 envia sozinho.
set -eu
CONF=/root/minhacidade360-segredos/rclone-r2.conf
BUCKET="${1:-mc360-backup}"
AQUI=$(cd "$(dirname "$0")" && pwd)
IMG="${MC360_RCLONE_IMAGE:-rclone/rclone:1.69.1}"

printf 'Account ID da Cloudflare (32 caracteres, aparece na página do R2): '
read -r CONTA
printf 'Access Key ID do token do R2: '
read -r CHAVE
printf 'Secret Access Key do token do R2 (não aparece enquanto digita): '
stty -echo 2> /dev/null || true
read -r SEGREDO
stty echo 2> /dev/null || true
echo

echo "$CONTA" | grep -Eq '^[0-9a-f]{32}$' || { echo "Account ID inválido (esperado: 32 caracteres hexadecimais)." >&2; exit 2; }
echo "$CHAVE" | grep -Eq '^[0-9a-f]{32}$' || { echo "Access Key ID inválida (esperado: 32 caracteres hexadecimais)." >&2; exit 2; }
echo "$SEGREDO" | grep -Eq '^[0-9a-f]{64}$' || { echo "Secret Access Key inválida (esperado: 64 caracteres hexadecimais)." >&2; exit 2; }
echo "$BUCKET" | grep -Eq '^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$' || { echo "Nome de bucket inválido: $BUCKET" >&2; exit 2; }

umask 077
mkdir -p "$(dirname "$CONF")"
cat > "$CONF" << EOF
[r2]
type = s3
provider = Cloudflare
access_key_id = $CHAVE
secret_access_key = $SEGREDO
endpoint = https://$CONTA.r2.cloudflarestorage.com
acl = private
no_check_bucket = true
EOF
chmod 600 "$CONF"
unset SEGREDO
echo "Configuração gravada em $CONF (só o root lê)."

echo "Testando o acesso ao bucket $BUCKET…"
if ! docker run --rm -v "$CONF:/config/rclone/rclone.conf:ro" "$IMG" lsf "r2:$BUCKET" > /dev/null; then
  echo "O R2 recusou o acesso. Confira o Account ID, a chave e se o token vale para o bucket $BUCKET." >&2
  echo "Para tentar de novo, rode este script outra vez (ele sobrescreve a configuração)." >&2
  exit 3
fi
echo "Acesso ok."

ULTIMO=$(ls -1t /root/backups/mc360/*.dump.enc | head -1)
echo "Enviando o backup mais recente ($(basename "$ULTIMO"))…"
MC360_R2_DESTINO="r2:$BUCKET/mc360" sh "$AQUI/enviar-r2.sh" "$ULTIMO"
echo "Baixando de volta do R2 e restaurando num banco temporário (prova de que a cópia serve)…"
MC360_R2_DESTINO="r2:$BUCKET/mc360" sh "$AQUI/testar-r2.sh"

if [ "$BUCKET" != "mc360-backup" ]; then
  echo "ATENÇÃO: bucket diferente do padrão. Acrescente MC360_R2_DESTINO=r2:$BUCKET/mc360 ao backup-diario.sh." >&2
fi
echo
echo "Pronto: o backup das 04:15 passa a enviar a cópia cifrada ao R2 (log: /var/log/mc360-backup.log)."
echo
echo "ÚLTIMO PASSO (só você): sem a chave de criptografia, a cópia do R2 NÃO abre se a VPS se perder."
printf 'Mostrar agora a chave de criptografia do backup para você guardar no seu gerenciador de senhas? [s/N] '
read -r VER
case "$VER" in
  s | S) echo; cat /root/minhacidade360-segredos/backup.key; echo; echo "(guarde e limpe a tela: clear)" ;;
  *) echo "Quando quiser: cat /root/minhacidade360-segredos/backup.key" ;;
esac
