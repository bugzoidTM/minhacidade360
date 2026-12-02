# Beta fechado, lançamento e abrir/fechar cidade (missão F1C, 02/12/2026)

> Nada aqui foi executado. Cada passo com 🔑 é **decisão do dono** e só acontece com pedido expresso
> (restrições da missão: não abrir Teixeira de Freitas sem autorização, não remover o `noindex` antes do lançamento,
> R$ 0, nenhum dado fictício como real).

## 1. Onde estamos

- **Promovido a produção em 02/12/2026** (§3 executada, autorização do dono): `MC_ENV=production`, cidade sintética
  fora do ar, nenhuma cidade aberta. Antes disso o endereço era **staging** e toda página avisava que **as empresas são
  fictícias** — por isso a promoção vinha antes de qualquer cidade real (dado real nunca rotulado como fictício).
  Voltar a staging só junto com a reabertura da sintética (§3, "Volta").
- Teixeira de Freitas: **1.542 candidatos reais em preparação, nenhum aprovado, nada público**; lista de lançamento de
  500 com os verificados no CNES primeiro (ver `docs/qa/F1C_RELEASE_READINESS.md`).
- `noindex` em todas as páginas e na API; cadastro de contas **fechado** (`MC_REGISTRATION_OPEN=false`).

## 2. Kit do comerciante (o que já existe e funciona)

| Para quê | Onde | Observação |
|---|---|---|
| Achar o próprio perfil e pedir a posse | Perfil → **"Sou o dono"** | Prova cifrada; quem decide é a moderação (F1-05) |
| Empresa que não está no guia | **"Cadastrar minha empresa"** | Único caminho do MEI (decisão do dono, 29/11) |
| Entender o que é o guia | **`/para-empresas`** | Tutorial e perguntas frequentes |
| Divulgar | Painel do perfil → **"Divulgue seu perfil"** | Link + QR do perfil e, com o Explorer ligado na cidade, link + QR da empresa no **Explorer 3D** (SVG para imprimir) |
| Corrigir dados | Perfil → "Sugerir uma correção" (qualquer pessoa) ou o editor (dono) | Tudo com histórico |
| Divulgar a cidade (cartaz, convite do beta) | Moderação → aba **"Divulgar"** | Link + QR do guia e do Explorer 3D da cidade |

Faltam do dono: o **e-mail de suporte** (`MC_SUPPORT_EMAIL`) e **abrir o cadastro de contas** quando a divulgação começar
(sem conta, ninguém reivindica nem cadastra empresa).

## 3. 🔑 Promover o staging a produção (pré-requisito de qualquer cidade real)

Mesmo endereço, mesma VPS, R$ 0. Passos (em `/root/minhacidade360`, com o stack já no ar):

1. **Tirar a cidade sintética do ar** pela interface: Moderação → `cidade-sintetica` → "Tirar a cidade do ar" (motivo:
   "promoção a produção"). Ela some do público na hora; os dados ficam no banco, fora do ar.
2. `MC_ENV=production` no guia e na API (o resto do stack igual):
   `docker service update --env-add MC_ENV=production mc360_web` e idem `mc360_api` (troca sem queda, `start-first`).
   **Não** definir `MC_ALLOW_INDEXING` — sem ela, o `noindex` continua.
3. `MC_EXPLORER_CIDADES` sem a cidade sintética (vazio até a cidade real abrir).
4. Verificar: `EXPECT_ENV=production` no `infra/monitoring/verifica-publico.mjs` (cobra: sem aviso de "fictícias",
   nenhuma cidade de teste listada, `noindex`, cabeçalhos de segurança).
5. Contas de teste criadas no staging (moderadores de teste): revisar em `mc.users`/`mc.memberships` e remover as que não
   forem do dono.

Volta: `docker service update --env-add MC_ENV=staging` nos dois serviços e reabrir a sintética.

## 4. 🔑 Beta fechado (proposta)

| Item | Proposta |
|---|---|
| Quando | Depois de: (a) promoção a produção (§3); (b) **≥ 100 perfis aprovados** da lista de lançamento, com o pin conferido onde der; (c) auditoria de qualidade e de busca refeita sobre os aprovados (`infra/qa/amostra-auditoria.mjs … aprovados.txt` e `busca-consumidor.mjs`, universo "aprovados") |
| Como | Abrir Teixeira de Freitas (§5) **com `noindex`** e **sem divulgação pública**: o link vai só para 20–30 convidados (comerciantes da lista, pessoas próximas), pela aba "Divulgar" |
| Cadastro | Abrir o cadastro de contas só para o beta (os convidados reivindicam o próprio perfil) |
| Duração | 2 semanas |
| O que medir | Aba **Números** (contatos iniciados = métrica norte; guia × Explorer 3D), buscas sem resultado, pedidos de posse, correções e denúncias recebidas, monitor de disponibilidade |
| Critério para lançar | Nenhum dado errado grave denunciado sem resolução; ≥ 10 posses decididas; busca sem resultado < 30%; disponibilidade ≥ 99,5% |
| Volta | "Tirar a cidade do ar" (imediato; nada é apagado) |

## 5. 🔑 Abrir e fechar uma cidade (procedimento)

**Abrir** (administrador com 2º fator):

1. Moderação → cidade → **Abertura da cidade** → **Prévia** (sem efeito): quantos aprovados vão ao ar, quantos ficam
   de fora e por quê (sem categoria, sem endereço nem contato, suprimido, recusado pelas regras).
2. Corrigir o que der; o resto fica de fora (não bloqueia).
3. **Abrir** com motivo → relatório do que foi ao ar. Tudo fica na trilha de auditoria.
4. Conferir: verificador público com `CITY=<slug>` e, se for o caso, `MC_EXPLORER_CIDADES=<slug>` no guia.

**Fechar** (mesma tela): **"Tirar a cidade do ar"** com motivo — a cidade e todos os perfis somem do público **na hora**
(página 404; o Explorer mostra "cidade fechada"), sem apagar nada. Cache: páginas `no-store`; API pública
`max-age=10, stale-while-revalidate=20` ⇒ no pior caso **30 s** num navegador que já tinha a resposta; os service
workers do guia e do Explorer **não guardam dado de empresa** (provado no E2E 10 e 03).

## 6. 🔑 Lançamento público

1. Critérios do beta (§4) atendidos.
2. Domínio definitivo (hoje `minhacidade360.nutef.com`) e marca (INPI) decididos.
3. Rascunhos jurídicos aprovados (termos, privacidade, suporte — `docs/legal/`).
4. `MC_ALLOW_INDEXING=true` **só então** (remove o `noindex`); verificador com `EXPECT_INDEXABLE=true`.
5. Divulgação: cartaz com o QR da aba "Divulgar", kit do comerciante (§2).
