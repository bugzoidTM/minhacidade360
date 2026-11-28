# Contas e acesso — operação (F1-05a)

Sem e-mail transacional (decisão de orçamento pendente), **a recuperação de conta é feita pelo operador**, depois de confirmar a identidade do titular por outro canal.
O CLI está na imagem da API (`dist/auth.js`). A senha **nunca** vai na linha de comando: vem de um arquivo de uma linha (`MC_NEW_PASSWORD_FILE`).

| Situação | Comando (serviço Swarm de execução única, como o de migração) |
|---|---|
| Criar o **1º administrador** (ou moderador/financeiro) | `node dist/auth.js criar-usuario --email x --nome "Fulano" [--papel administrador\|moderador\|financeiro] [--cidade slug]` |
| Esqueceu a senha | `node dist/auth.js redefinir-senha --email x` (revoga todas as sessões) |
| Perdeu o aparelho **e** os códigos de recuperação | `node dist/auth.js desativar-mfa --email x` (apaga o 2º fator; cadastra outro no próximo acesso) |
| Suspeita de conta invadida | `node dist/auth.js revogar-sessoes --email x` e, se preciso, `redefinir-senha` |

Exemplo (stack interno): criar o arquivo de senha com `umask 077`, montá-lo no serviço com `--mount type=bind,source=<arquivo>,target=/run/senha,readonly`, definir `-e MC_NEW_PASSWORD_FILE=/run/senha`
e o login do dono do esquema (`MC_DB_MIGRATOR_PASSWORD_FILE`, como no job de migração). **Apague o arquivo depois.**

**Chave mestra (`MC_AUTH_KEY`, Docker secret `mc360_auth_key`, 32 bytes em base64):** cifra os segredos TOTP e deriva o CSRF. **Trocar a chave invalida os 2º fatores já cadastrados** (e os tokens de CSRF em uso) —
nesse caso, rodar `desativar-mfa` para cada usuário afetado. Guardar cópia no cofre da NUTEF; sem ela não há como ler os segredos TOTP.

**Variáveis da API:** `MC_AUTH_KEY_FILE` (obrigatória em staging/produção), `MC_COOKIE_SECURE` (padrão `true` fora de local/test; `false` só em teste interno sem TLS), `MC_ALLOWED_ORIGINS`
(obrigatória em produção), `MC_SESSION_TTL_HOURS` (168), `MC_SESSION_IDLE_HOURS` (24; equipe ≤ 4), `MC_REGISTRATION_OPEN` (`true`), `MC_AUTH_RATE_MAX` (10 por IP por minuto nas rotas de entrada).
Verificar: `infra/monitoring/verifica-auth.mjs` (cria uma conta `verifica-*@exemplo.test`; apagar depois).
