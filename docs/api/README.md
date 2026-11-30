# API do MinhaCidade360 — OpenAPI 3.1

`openapi.json` descreve as 62 rotas da API (leitura pública, conta, posse e cadastro de empresa, perfil, moderação e
métricas sem dado pessoal), com os esquemas de consulta e de corpo **gerados dos mesmos objetos Zod que a API usa para
validar** e as respostas públicas dos contratos compartilhados (`packages/contracts`).

- **Gerar de novo** (depois de mudar rota ou esquema): `pnpm --filter @mc360/api run openapi`.
- **Não deixa ficar velho:** `apps/api/test/openapi.test.ts` reprova rota sem documentação, documentação sem rota e este
  arquivo desatualizado (roda no `pnpm verify` e no CI).
- **Ver:** é OpenAPI 3.1 padrão — qualquer visualizador local de OpenAPI abre (o arquivo não contém segredo, mas não há
  motivo para colar em site de terceiros).
- **Sessão:** cookie HttpOnly `__Host-mc_session`; rotas que alteram estado exigem `x-csrf-token`. Erros:
  `{ error: { code, message, requestId } }`, com `code` no formato `<área>_<motivo>`.
