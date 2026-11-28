# MinhaCidade360

> Tudo o que você procura, na sua cidade. — produto **NUTEF**

Plataforma de descoberta e intermediação comercial local: nasce em **Teixeira de Freitas/BA** (IBGE 2931350) e é
multicidade desde o dia zero. **Estado:** Fase 0 (fundação) implementada; **nada público, nada implantado**.

| Documento | Para quê |
|---|---|
| [`docs/prd/MinhaCidade360_PRD_v1.0.md`](docs/prd/MinhaCidade360_PRD_v1.0.md) | Requisitos oficiais (o "quê") |
| [`IMPLEMENTATION_PLAN.md`](IMPLEMENTATION_PLAN.md) | O "como": arquitetura, riscos, reaproveitamento, fases |
| [`STATUS.md`](STATUS.md) | Onde estamos e o que depende do dono |
| [`docs/backlog/BACKLOG.md`](docs/backlog/BACKLOG.md) | Tickets por fase e prioridade |
| [`docs/qa/matriz-de-aceite.md`](docs/qa/matriz-de-aceite.md) | Critérios de aceite × evidências × lacunas |
| [`docs/adr/`](docs/adr/) | Decisões de arquitetura (algumas aguardam o dono) |
| [`docs/runbooks/`](docs/runbooks/) | Ambiente, migrações, staging, backup, orçamento, incidentes |

## Rodar

```powershell
pnpm install --frozen-lockfile
pnpm verify        # lint, formato, tipos, testes, build, smoke, segredos, licenças
```

Sem Docker e sem PostgreSQL local: os testes de banco usam PostgreSQL+PostGIS embutido (PGlite).
Protótipo (dados **fictícios**): `MC_PROTOTYPE=1 pnpm --filter @mc360/web run dev`.

## Estrutura

```
apps/api  apps/web
packages/{domain,contracts,db,etl,ui}
infra/{compose,docker,backup,monitoring}   scripts/   tests/   data/ibge/   docs/
```

## Regras que valem sempre

Sem funcionalidade fictícia operando como real · sem serviço pago, implantação, publicação ou carga de dados
reais sem **autorização expressa** · segredos nunca no Git · privacidade por padrão (ver
[`docs/privacy/politica-de-publicacao.md`](docs/privacy/politica-de-publicacao.md)).
