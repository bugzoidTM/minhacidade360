# Contas e acesso — operação (F1-05a/c)

**Telas (F1-05c):** `/entrar`, `/cadastrar`, `/conta` (atalhos: empresas, pedidos, moderação, segurança), `/conta/seguranca` (ativar o 2º fator, ver os 10 códigos de recuperação **uma única vez**, trocar a senha — encerra os outros acessos) e `/conta/verificacao` (código do aplicativo ou código de recuperação). Todas são `noindex` e ficam fora do `robots.txt` liberado.
Limites conhecidos da tela do 2º fator: **sem QR code** (a pessoa digita a chave de 32 caracteres no aplicativo ou abre o link `otpauth://` no celular), **sem tela para desativar** o 2º fator (é `desativar-mfa` pelo operador) e **sem "esqueci a senha"** (é `redefinir-senha` pelo operador, abaixo; a tela de login avisa isso).
Quem tem papel que exige o 2º fator (administrador, financeiro) e ainda não o cadastrou é levado a `/conta/seguranca` e só então chega à tela pedida.

Sem e-mail transacional (decisão de orçamento pendente), **a recuperação de conta é feita pelo operador**, depois de confirmar a identidade do titular por outro canal.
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

Outro comando: `limpar-evidencias --dias 90` (apaga documentos de prova de pedidos decididos há mais de 90 dias — **agendar**; ver `reivindicacoes.md`).

**Chave mestra (`MC_AUTH_KEY`, Docker secret `mc360_auth_key`, 32 bytes em base64):** cifra os segredos TOTP e deriva o CSRF. **Trocar a chave invalida os 2º fatores já cadastrados** (e os tokens de CSRF em uso) —
nesse caso, rodar `desativar-mfa` para cada usuário afetado. Guardar cópia no cofre da NUTEF; sem ela não há como ler os segredos TOTP.

**Variáveis da API:** `MC_AUTH_KEY_FILE` (obrigatória em staging/produção), `MC_COOKIE_SECURE` (padrão `true` fora de local/test; `false` só em teste interno sem TLS), `MC_ALLOWED_ORIGINS`
(obrigatória em produção), `MC_SESSION_TTL_HOURS` (168), `MC_SESSION_IDLE_HOURS` (24; equipe ≤ 4), `MC_REGISTRATION_OPEN` (`true`), `MC_AUTH_RATE_MAX` (10 por IP por minuto nas rotas de entrada).
Verificar: `infra/monitoring/verifica-auth.mjs` (cria uma conta `verifica-*@exemplo.test`; apagar depois).
