# ADR 0002 — PostgreSQL + PostGIS, migrações SQL e RLS

**Estado:** Aceita (28/11/2026) · aprovada pelo dono com a Fase 0; suíte validada em PostgreSQL 16.15 + PostGIS 3.5.7 na VPS · **Requisitos:** F0-02, F0-05, §5.3 e §8 do PRD

## Contexto

Multicidade e permissões por empresa são requisitos de produto (PRD §2.3, §5.3): "filtros públicos não
substituem autorização". Dado de uma cidade nunca pode vazar para outra, e a trilha de auditoria precisa ser
confiável. A VPS já roda Postgres 14/16 e um Supabase **compartilhados** com outros produtos.

## Decisão

1. **PostgreSQL 16 + PostGIS 3.5, instância DEDICADA** ao produto (padrão da casa: grupoia, clinic…), em rede
   overlay interna. Imagem-alvo `postgis/postgis:16-3.5` (**confirmar a tag ao primeiro pull**: não foi
   baixada neste PC). Exige PG ≥ 15 (`NULLS NOT DISTINCT`).
2. **Migrações SQL puras** (`packages/db/migrations/NNNN_nome.sql` + `.down.sql`), runner próprio com
   checksum (detecta migração editada depois de aplicada), trava de aconselhamento e uma transação por
   migração. Em produção vale **expandir → migrar → contrair** (migrações compatíveis); `down` serve a
   dev/CI/staging e é **recusado** com `MC_ENV=production`.
3. **RLS em TODAS as tabelas** do schema `mc` (teste falha se alguma ficar sem). Papéis:
   `mc_migrator` (dono; só migração), `mc_app` (API), `mc_worker` (ETL/jobs) — nenhum é superusuário,
   `BYPASSRLS` ou dono de objeto; a API fica *not ready* se a conexão violar isso (`mc.runtime_role_problems()`
   olha o `session_user`).
4. **A decisão de autorização mora no banco, não no cliente:** a API autentica e, dentro da transação,
   executa `SET LOCAL ROLE mc_app` + `set_config('mc.user_id', …, true)` (+ `mc.mfa`). As políticas
   chamam `mc.can(permissão, cidade, empresa)`, que lê os **vínculos** (`memberships`) por conta própria.
   A mesma regra existe em TypeScript (`packages/domain/src/rbac.ts`); **um teste exige paridade** em
   >1.000 combinações.
5. **Defesas no esquema:** FK composta `(business_id, city_id)` (filho nunca muda de cidade), gatilho de
   **guarda de publicação** (cidade pública, não-teste, com categoria, não suprimida), de **transição de
   estado** (espelho do domínio), de **coordenada dentro do município** (`ST_Covers` no limite do IBGE) e de
   **colunas restritas** (dono da empresa não muda status/CNPJ/cidade). Auditoria `audit_logs` é
   *append-only* (nem o dono altera/trunca) e registra **só colunas listadas** (sem PII).
6. **Testes sem Docker:** PGlite 0.6 + `@electric-sql/pglite-postgis` (PostgreSQL real em WASM). A mesma
   suíte roda contra um PostgreSQL de verdade quando `TEST_DATABASE_URL` existe (CI).

## Modelo de ameaça (o que isto protege e o que não)

- Protege contra: bug de filtro na API, API comprometida *sem* acesso ao SQL arbitrário, consulta esquecida,
  operador regional olhando outra cidade, worker publicando perfil, agente aprovando a si mesmo.
- **Limite assumido:** `mc.user_id` e `mc.mfa` são variáveis de sessão que *qualquer* sessão consegue definir.
  Quem executa **SQL arbitrário** com `mc_app` poderia se passar por outro usuário. Mitigação: a API só usa
  consultas parametrizadas, valida `role` e `userId` (UUID) antes de abrir a sessão (testado) e **nunca**
  expõe SQL ao cliente. Endurecimento futuro (F1+): contexto assinado (HMAC) verificado por função
  `SECURITY DEFINER`, se o risco justificar.

## Consequências

- PGlite ≠ produção: nada é "aprovado" só por ele; o CI com `postgis/postgis` e o staging são obrigatórios
  antes do gate F1 (risco R10).
- Toda tabela nova precisa de `ENABLE ROW LEVEL SECURITY` e políticas (o teste de schema acusa).
- `audit_logs` precisará de particionamento/expurgo na F1 (retenção de logs: 90 dias; ver
  `docs/privacy/retencao.md`).

## Alternativas descartadas

Reusar `supabase_db`/`postgres2` (acopla produtos, alias DNS `db` ambíguo na rede `Nutef`); RLS por
`current_setting('app.role')` informado pelo cliente (confia no cliente); isolamento por *schema* por cidade
(complica consultas regionais e a ativação de cidades por configuração); ORM com migrações geradas.
