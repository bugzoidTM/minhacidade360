# ADR 0004 — Autenticação e MFA

**Estado:** **Decidida pelo dono em 28/11/2026: opção A (biblioteca dentro da API sobre o nosso Postgres)**. Implementação = F1-05a (ainda NÃO feita) · **Requisitos:** F0-02 (RBAC), F1-05/06, PRD §5.1 e §8

## Contexto

O PRD aceita "Supabase Auth ou serviço equivalente", com validação de tokens no backend, RBAC e **MFA
administrativo**. Visitantes **não** precisam de login. A VPS já tem uma stack Supabase de 13 serviços
**compartilhada** com outros produtos. O banco do produto é dedicado e já espera, por sessão, `mc.user_id`
(UUID de `mc.users`) e `mc.mfa` (`'on'` quando a sessão passou por MFA).

## O que o esquema já garante (independente da escolha)

- `mc.users.external_subject` liga o usuário ao provedor; o domínio **não depende** do provedor.
- Papéis `administrador` e `financeiro` só valem com MFA (no banco e no TypeScript, com paridade testada).
- Identidades de **serviço** (`users.kind = 'servico'`) existem só para o papel `agente`, com permissões
  explícitas e teto (nunca moderam, cobram nem concedem papel).

## Opções

| Opção | Prós | Contras |
|---|---|---|
| **A. Biblioteca de autenticação dentro da API, sobre o nosso Postgres** (senha com argon2id, sessão por cookie `HttpOnly`/`Secure`/`SameSite`, TOTP para admin) — **recomendada** | Sem serviço extra na VPS, sem acoplamento a outro produto, dados no banco dedicado; há implementação de TOTP de referência no Reduto (`lib/auth/totp.ts`) | Código sensível é nosso: exige revisão e testes dedicados; biblioteca ainda **não escolhida nem instalada** |
| B. Supabase Auth da stack existente | Pronto, com MFA | Acopla o produto a uma stack compartilhada; alias `db` ambíguo na rede `Nutef`; mais peças para o piloto |
| C. Keycloak/Authentik | Completo (SSO, MFA) | Pesado para a VPS e para a equipe; exagero para o MVP |

## Requisitos independentes da opção (critérios de aceite da F1)

Limite de tentativas e bloqueio progressivo; sessão renovável e revogável; recuperação de conta sem e-mail
público; MFA obrigatório para administrador/financeiro e **oferecido** a moderador; log de login em
`audit_logs` (sem senha/token); nenhum segredo em log; CSRF; e-mail e senha jamais em URL.

## O que preciso do dono

Escolher A/B/C. Enquanto isso, **a F0 não implementa login** (não há tela de login, nem usuário real).

## Decisão (28/11/2026)

O dono escolheu a **opção A**. Notas de implementação para a F1-05a, antes de começar:

- **Hash de senha:** `crypto.argon2` do próprio Node (disponível no Node 24.7+, o runtime da imagem) em vez de
  dependência nativa — a conferir no Node 24 da imagem antes de adotar; plano B, `@node-rs/argon2` (binários musl).
- **TOTP (RFC 6238)** próprio, testado com os vetores do RFC; referência de implementação no Reduto (`lib/auth/totp.ts`).
- **Sessão** por cookie `HttpOnly; Secure; SameSite=Lax`, id aleatório de 256 bits guardado **só como hash** no
  banco, revogável; CSRF por token duplo-envio nas rotas que alteram dado.
- O papel de runtime continua sendo `mc_app` com `mc.user_id`/`mc.mfa` definidos pela API **depois** de validar a sessão.

## Implementação (F1-05a, 28/11/2026) e modelo de ameaças

Entregue: migração 0013, `apps/api/src/auth/*`, `apps/api/src/cli-auth.ts`, testes (`auth.test.ts`, `auth-crypto.test.ts`) e verificador
(`infra/monitoring/verifica-auth.mjs`). **Verificado:** `crypto.argon2` existe no Node 24.22.3 da imagem; vetores oficiais do RFC 6238 passam.

| Ameaça | Controle | Onde é provado |
|---|---|---|
| Vazamento de hashes/tokens por falha de consulta na API | Tabelas de credenciais/sessões/TOTP com RLS **sem política**; acesso só por funções `SECURITY DEFINER` estreitas (`mc.auth_*`) | `auth.test.ts` ("o papel da API não lê as tabelas…") |
| Roubo do banco | Senha em argon2id (19 MiB, t=2); token de sessão só como SHA-256; segredo TOTP cifrado (AES-256-GCM, chave mestra fora do banco); códigos de recuperação só como HMAC | `auth-crypto.test.ts`, `auth.test.ts` |
| Força bruta / enumeração de contas | Mesma resposta **e tempo** (hash de mentira) para e-mail inexistente, senha errada e conta bloqueada; bloqueio progressivo 1, 2, 4… 60 min; limite por IP por rota | `auth.test.ts` (login) |
| Repetição do código TOTP | Cada intervalo de 30 s vale uma vez (`last_step` atômico no banco) | `auth.test.ts` (anti-replay) |
| CSRF / login forçado | Cookie `SameSite=Lax`, `x-csrf-token` (HMAC do token) em toda rota autenticada que altera estado, conferência de `Origin` em login/cadastro | `auth.test.ts` (sessão) |
| Fixação/roubo de sessão | Token novo a cada login, `HttpOnly`, `__Host-`+`Secure` fora de dev, expiração absoluta (7 d) e ociosa (24 h; equipe 4 h), revogação, máx. 10 sessões, troca de senha derruba as outras | `auth.test.ts` |
| Admin sem 2º fator | Papéis `administrador`/`financeiro` ficam "cadastro obrigatório" até ativar TOTP; o RLS (`mc.mfa_ok`) só reconhece o poder com a sessão verificada | `auth.test.ts` ("administrador…RLS") |

**Limites assumidos (registrados, não escondidos):**
- **Sem verificação de e-mail e sem "esqueci a senha" por e-mail:** não há e-mail transacional (decisão de orçamento pendente). Qualquer pessoa pode se cadastrar com
  qualquer e-mail; por isso o e-mail **não é prova de identidade** — a reivindicação (F1-05b) comprova vínculo com evidência e decisão humana. Recuperação de conta = operador pelo CLI
  (`auth.js redefinir-senha` / `desativar-mfa`), em contato direto com o titular.
- **Se o papel `mc_app` (conexão da API) for comprometido**, o atacante chama as funções `mc.auth_*` e pode ler hashes de **um e-mail que ele informar** (a API precisa do hash para conferir).
  Mitigação: argon2id + bloqueio; não há função que liste usuários.
- `mc.user_id`/`mc.mfa` continuam sendo variáveis de sessão definidas pela API (limite do ADR 0002): a API só as define depois de validar a sessão e o estado do 2º fator.
- Hash com parâmetros antigos é detectado (`needsRehash`) mas **o reprocessamento no login ainda não foi implementado** (só será preciso se os parâmetros subirem).
- Sem lista de sessões/dispositivos na tela, sem alerta de login novo e sem WebAuthn/passkeys (candidatos a F2).
