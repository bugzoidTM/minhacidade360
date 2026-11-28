# ADR 0004 — Autenticação e MFA

**Estado:** **Proposta — aguarda decisão do dono** · **Requisitos:** F0-02 (RBAC), F1-05/06, PRD §5.1 e §8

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
