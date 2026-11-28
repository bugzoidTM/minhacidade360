# Migrações do banco

Arquivos em `packages/db/migrations/`: `NNNN_nome.sql` (+ `NNNN_nome.down.sql`). Sequência sem lacunas.

## Regras

1. **Nunca edite uma migração já aplicada** (o runner compara o checksum e recusa). Crie a próxima.
2. Toda tabela nova: `ENABLE ROW LEVEL SECURITY`, políticas explícitas, `GRANT` mínimo e `city_id` + FK composta
   quando for dado de cidade. O teste "RLS em todas as tabelas" acusa o esquecimento.
3. **Produção:** expandir → migrar dados → contrair. Nada de `DROP COLUMN` na mesma versão que deixa de usá-la.
   Um release que roda com o esquema anterior **e** o novo permite *rollback* sem `down`.
4. `down` existe para dev/CI/staging e é **recusado** com `MC_ENV=production`.
5. Mudou a regra de autorização? Atualize **juntos** `packages/domain/src/rbac.ts` e `mc.role_permissions`/`mc.can`
   (o teste de paridade quebra se divergirem).

## Aplicar

```powershell
$env:DATABASE_URL_MIGRATOR = "<url do papel mc_migrator>"   # nunca versionar
pnpm db:status      # aplicadas × pendentes (acusa migração editada)
pnpm db:migrate     # aplica as pendentes (trava de aconselhamento: 1 por vez)
```

Na VPS (staging, após autorização): job único com a imagem da API —
`node dist/migrate.js migrate` (variáveis `MC_DB_MIGRATOR_PASSWORD_FILE`, `MC_MIGRATIONS_DIR`).

## Antes de migrar em staging/produção

Backup recente (`docs/runbooks/backup-restauracao.md`) e restauração testada; leitura da migração por uma
segunda pessoa/sessão; janela fora do horário de pico (a VPS é compartilhada).
