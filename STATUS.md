# STATUS — MinhaCidade360

**Atualizado:** 28/11/2026 · **Branch:** `claude/minhacidade360-planning-4ba7eb` · **Spike 3D:** `poc/f0-06-3d-cesium` (não mesclar)

## Onde estamos

| Fase | Estado |
|---|---|
| **Fase 0 — Fundação** | **Implementação completa e verificada localmente.** **Gate aberto**: faltam decisões/autorizações do dono (abaixo) |
| Fase 1 — Guia piloto | **NÃO iniciada** (só após aprovação expressa da F0) |
| Fases 2–7 | Não iniciadas |

Verificação: `pnpm verify` ✔ — **234 testes**, build, smoke do bundle (10/10), segredos, licenças, `pnpm audit` limpos.
Detalhe e lacunas: [`docs/qa/matriz-de-aceite.md`](docs/qa/matriz-de-aceite.md) · [`docs/qa/f0-evidencias.md`](docs/qa/f0-evidencias.md).

## Requisitos da Fase 0

| ID | Estado | Falta |
|---|---|---|
| F0-01 Monorepo, CI | ✅ local · 🟡 CI nunca executado | Repositório remoto (decisão 7) |
| F0-02 Banco, cidade, RBAC | ✅ (PGlite) | Rodar a suíte em PostgreSQL real (CI/staging) |
| F0-03 Identidade e protótipo | ✅ implementado | **Aprovação visual do dono** |
| F0-04 Fontes e ETL | ✅ docs + pipeline · 🟡 amostra sintética | Amostra **real** (autorização + parecer jurídico) |
| F0-05 Infra, backup, monitoramento | ✅ escritos · ⏳ não implantados | **Autorização do staging**; medir recursos; backup externo |
| F0-06 Mapas 2D/3D | ✅ | Escolher fornecedor de mapa-base (ADR 0003) |

## Decisões e autorizações pendentes do dono (por ordem de impacto)

| # | Pedido | Recomendação da engenharia |
|---|---|---|
| 1 | **Aprovar a arquitetura da F0** (ADRs 0001, 0002, 0006, 0008) e **liberar a Fase 1** | Aprovar após olhar o protótipo (`/prototipo`) |
| 2 | **Parecer jurídico** sobre a licença dos dados do CNPJ (CC BY-ND?), ODbL e a política de MEI | Encomendar antes de qualquer carga real |
| 3 | **Autorizar o download do CNPJ** em streaming (dezenas de GB; sem gravar em disco) para a amostra real | Autorizar **depois** do item 2 |
| 4 | **Mapa-base** (ADR 0003) | A — PMTiles próprio (custo ≈ 0) |
| 5 | **Autenticação** (ADR 0004) | A — biblioteca dentro da API sobre nosso Postgres |
| 6 | **Autorizar staging na VPS** (stack isolada, limites de recursos) | Autorizar, com janela fora do pico |
| 7 | **Domínio, marca/INPI** e **repositório remoto** privado (`bugzoidTM/minhacidade360`) | Verificar marca/domínio antes de investir em identidade |
| 8 | **Orçamento mensal** (backup externo, e-mail transacional) | R$ 0 em serviços novos, exceto backup externo |

## Próximos passos (assim que o gate fechar)

1. F1-T3 e F1-T4: repositório e CI reais; staging medido; restauração em PostgreSQL real.
2. F1-01a/b: persistência idempotente do ETL; F1-01c: amostra real auditada.
3. F1-05a: autenticação; F1-02/03/04: busca, mapa e perfil com dados reais.

## Riscos vigentes (resumo; tabela completa em `IMPLEMENTATION_PLAN.md` §5)

R3 licença do CNPJ **(bloqueia carga real)** · R6 recursos da VPS (não medidos) · R10 PGlite ≠ produção ·
R11 disco do PC (D: ~5 GB) · R12 marca/domínio.

## Como retomar

`pnpm install --frozen-lockfile && pnpm verify` · protótipo: `MC_PROTOTYPE=1 pnpm --filter @mc360/web run dev`
(porta 3360 no `launch.json` do El-OS) · registros do El-OS: `00-core/estado/minhacidade360/` e
`10-inbox/pendencias/minhacidade360--*.md`.

## Registro

| Data | Marco |
|---|---|
| 28/11/2026 | PRD v1.0 recebido; análise, plano e backlog; Fase 0 implementada (commits `c408baec`, `29b4da3f` na PoC); auditoria com 12 correções; matriz de aceite emitida |
