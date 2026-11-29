# Contas e acesso — operação (F1-05a/c)

**Telas (F1-05c):** `/entrar`, `/cadastrar`, `/conta` (atalhos: empresas, pedidos, moderação, segurança), `/conta/seguranca` (ativar o 2º fator, ver os 10 códigos de recuperação **uma única vez**, trocar a senha — encerra os outros acessos) e `/conta/verificacao` (código do aplicativo ou código de recuperação). Todas são `noindex` e ficam fora do `robots.txt` liberado.
Limites conhecidos da tela do 2º fator: **sem QR code** (a pessoa digita a chave de 32 caracteres no aplicativo ou abre o link `otpauth://` no celular) e **sem tela para desativar** o 2º fator (é `desativar-mfa` pelo operador).
**E-mail do sistema (migração 0019, desde 29/11/2026):** `/esqueci-a-senha` → link de 30 min em `/redefinir-senha`; `/confirmar-email` (link de 48 h mandado no cadastro e pelo botão "Reenviar o link" da `/conta`). Detalhes em "E-mail do sistema", abaixo.
Quem tem papel que exige o 2º fator (administrador, financeiro) e ainda não o cadastrou é levado a `/conta/seguranca` e só então chega à tela pedida.

Com o e-mail ligado, a pessoa recupera a senha sozinha. O operador continua sendo o caminho para quem **perdeu o acesso ao próprio e-mail** ou o 2º fator — sempre depois de confirmar a identidade do titular por outro canal.
O CLI está na imagem da API (`dist/auth.js`). A senha **nunca** vai na linha de comando: vem de um arquivo de uma linha (`MC_NEW_PASSWORD_FILE`).

| Situação | Comando (serviço Swarm de execução única, como o de migração) |
|---|---|
| Criar o **1º administrador** (ou moderador/financeiro) | `node dist/auth.js criar-usuario --email x --nome "Fulano" [--papel administrador\|moderador\|financeiro] [--cidade slug]` |
| Esqueceu a senha | `node dist/auth.js redefinir-senha --email x` (revoga todas as sessões) |
| Perdeu o aparelho **e** os códigos de recuperação | `node dist/auth.js desativar-mfa --email x` (apaga o 2º fator; cadastra outro no próximo acesso) |
| Suspeita de conta invadida | `node dist/auth.js revogar-sessoes --email x` e, se preciso, `redefinir-senha` |

Exemplo (stack interno): crie um **Docker secret temporário** com a senha (`printf %s "$SENHA" | docker secret create mc360_novo_usuario -`), anexe ao serviço de execução única (`--secret mc360_novo_usuario`),
defina `-e MC_NEW_PASSWORD_FILE=/run/secrets/mc360_novo_usuario` e o login do dono do esquema (`MC_DB_MIGRATOR_PASSWORD_FILE`, como no job de migração). **Remova o secret depois** (`docker secret rm mc360_novo_usuario`).
(Não use arquivo montado do host: o usuário `node` da imagem não lê arquivo `0600` do root, e afrouxar a permissão deixa a senha exposta.)

Outros comandos: `limpar-evidencias --dias 90` e `limpar-registros --meses 12` (retenção; agendados todo dia às 04:30 por `infra/cron/limpeza-diaria.sh`), `testar-email --para x` (mensagem de teste pelo SMTP — **só para endereço do dono**) e `enviar-confirmacao --email x` (manda o link de confirmar e-mail à pessoa).

## E-mail do sistema (decisão do dono, 29/11/2026: "ligar agora", custo R$ 0)

- **Remetente:** `MinhaCidade360 <nao-responda@nutef.com>`, conta própria no servidor de e-mail da Nutef (Stalwart, `05-projetos/email-nutef/`, conta `u`), criada em 29/11/2026 com a cópia ao Yahoo do dono ligada (`copia-dono.py ligar`, regra da casa). Devoluções e respostas caem nessa caixa e chegam ao dono pela cópia.
- **Senha:** gerada na VPS e guardada **só** no Docker secret `mc360_smtp_pass` (nunca impressa, nunca no Git). Trocar = nova senha na conta (painel do Stalwart) + `docker secret` novo + atualizar o serviço.
- **Caminho:** a API fala com `email-stalwart:587` pela rede `Nutef`, STARTTLS obrigatório e certificado conferido como `mx.nutef.com` (`MC_SMTP_*`, `MC_SITE_URL` no `stack.staging.yml`).
- **O que sai:** link de confirmar e-mail (cadastro), link de nova senha, e o aviso de **decisão** de posse, correção e denúncia (fila `mc.mail_outbox` gravada pelo banco na mesma transação da decisão; a API tenta a cada 30 s, espera 2→64 min a cada falha e desiste depois de 8 tentativas). Denúncia nunca leva a nota interna da moderação. Texto puro, sem rastreador.
- **Segurança:** o token vai no fragmento do link (`#t=`), não chega ao servidor nem a log; o banco guarda só o SHA-256; uso único; só o último link vale; até 3 links por hora por conta e finalidade; "esqueci a senha" responde igual exista a conta ou não; redefinir encerra **todas** as sessões.
- ⚠️ **Microsoft (Hotmail/Outlook/Live) recusa o IP da VPS** desde 04/11/2026; a ponte `hostgator-ms` do Stalwart leva esses destinos até 22/01/2027 (README do e-mail). Depois disso, quem usa e-mail da Microsoft deixa de receber — rever antes.
- **Testar:** serviço de execução única com a imagem da API, o secret `mc360_smtp_pass` e as variáveis `MC_SMTP_*`/`MC_SITE_URL`: `node dist/auth.js testar-email --para <endereço do dono>`.
- **Sintoma "não chegou":** `docker service logs mc360_api | grep -i "e-mail"` (nunca mostra o link) e `SELECT kind, attempts, last_error FROM mc.mail_outbox WHERE sent_at IS NULL`; no Stalwart, `docker service logs --since 10m email_stalwart`.

**Chave mestra (`MC_AUTH_KEY`, Docker secret `mc360_auth_key`, 32 bytes em base64):** cifra os segredos TOTP e deriva o CSRF. **Trocar a chave invalida os 2º fatores já cadastrados** (e os tokens de CSRF em uso) —
nesse caso, rodar `desativar-mfa` para cada usuário afetado. Guardar cópia no cofre da NUTEF; sem ela não há como ler os segredos TOTP.

**Variáveis da API:** `MC_AUTH_KEY_FILE` (obrigatória em staging/produção), `MC_COOKIE_SECURE` (padrão `true` fora de local/test; `false` só em teste interno sem TLS), `MC_ALLOWED_ORIGINS`
(obrigatória em produção), `MC_SESSION_TTL_HOURS` (168), `MC_SESSION_IDLE_HOURS` (24; equipe ≤ 4), `MC_REGISTRATION_OPEN` (`true`; `false` no staging público), `MC_AUTH_RATE_MAX` (10 por IP por minuto nas rotas de entrada),
`MC_SITE_URL` (base dos links; https fora do local), `MC_SMTP_HOST` (sem ele o e-mail fica desligado — no ambiente local a mensagem aparece no terminal), `MC_SMTP_PORT` (587), `MC_SMTP_USER`, `MC_SMTP_PASSWORD_FILE`, `MC_SMTP_TLS_SERVERNAME`, `MC_MAIL_FROM`.
Verificar: `infra/monitoring/verifica-auth.mjs` (cria uma conta `verifica-*@exemplo.test`; apagar depois).
