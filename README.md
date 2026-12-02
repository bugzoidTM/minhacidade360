# MinhaCidade360

> Tudo o que você procura, na sua cidade. — produto **NUTEF**

Plataforma de descoberta e intermediação comercial local: nasce em **Teixeira de Freitas/BA** (IBGE 2931350) e é
multicidade desde o dia zero. **Estado (02/12/2026):** Fases 1A (guia) e 1B (Explorer 3D, com componentes do God's
Eye View) prontas e a 1C (lançamento integrado) com a engenharia concluída no **staging público**
`minhacidade360.nutef.com` (noindex, cadastro fechado, empresas da cidade de teste fictícias). Teixeira de Freitas tem
1.542 candidatos reais **em preparação, nenhum publicado** — abre só com pedido expresso do dono. Prontidão e decisões
pendentes: [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md). Detalhe em [`STATUS.md`](STATUS.md).

| Documento | Para quê |
|---|---|
| [`docs/prd/MinhaCidade360_PRD_v1.1.md`](docs/prd/MinhaCidade360_PRD_v1.1.md) | Requisitos oficiais (o "quê"); a v1.0 fica como histórico |
| [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | O "como": arquitetura, riscos, reaproveitamento, fases |
| [`STATUS.md`](STATUS.md) | Onde estamos e o que depende do dono |
| [`docs/backlog/BACKLOG.md`](docs/backlog/BACKLOG.md) | Tickets por fase e prioridade |
| [`docs/qa/matriz-de-aceite.md`](docs/qa/matriz-de-aceite.md) | Critérios de aceite × evidências × lacunas |
| [`docs/qa/F1C_RELEASE_READINESS.md`](docs/qa/F1C_RELEASE_READINESS.md) | Prontidão para o lançamento: GO/NO-GO e decisões do dono |
| [`docs/runbooks/beta-e-lancamento.md`](docs/runbooks/beta-e-lancamento.md) | Promover a produção, beta fechado, abrir/fechar cidade, lançamento |
| [`docs/adr/`](docs/adr/) | Decisões de arquitetura (algumas aguardam o dono) |
| [`docs/runbooks/`](docs/runbooks/) | Ambiente, migrações, staging, backup, orçamento, incidentes |

## Rodar

```powershell
pnpm install --frozen-lockfile
pnpm verify        # lint, formato, tipos, testes, build, smoke, segredos, licenças
```

Sem Docker e sem PostgreSQL local: os testes de banco usam PostgreSQL+PostGIS embutido (PGlite).
Protótipo (dados **fictícios**): `MC_PROTOTYPE=1 pnpm --filter @mc360/web run dev`.
API local com cidades fictícias: `pnpm --filter @mc360/api run dev:local`; Explorer 3D:
`pnpm --filter @mc360/explorer run dev` → `http://127.0.0.1:5360/explorar/explorer-demo`.

## Estrutura

```
apps/api  apps/web  apps/explorer  apps/e2e
packages/{domain,contracts,db,etl,ui}
infra/{compose,docker,explorer,tiles,backup,monitoring}   scripts/   tests/   data/ibge/   docs/
```

## Regras que valem sempre

Sem funcionalidade fictícia operando como real · sem serviço pago, implantação, publicação ou carga de dados
reais sem **autorização expressa** · segredos nunca no Git · privacidade por padrão (ver
[`docs/privacy/politica-de-publicacao.md`](docs/privacy/politica-de-publicacao.md)).
