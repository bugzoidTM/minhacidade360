/**
 * Runner de migrações SQL: arquivos NNNN_nome.sql (+ NNNN_nome.down.sql opcional).
 * - Cada migração roda em UMA transação, junto com o registro em mc_ops.schema_migrations.
 * - Checksum (SHA-256, normalizando CRLF→LF) detecta migração aplicada que foi editada depois.
 * - Trava de aconselhamento (advisory lock) evita duas execuções simultâneas.
 * - Estratégia de rollback em produção: migrações compatíveis (expandir → migrar → contrair);
 *   os .down.sql servem para dev/CI/staging. Ver docs/runbooks/migracoes.md.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SqlExecutor } from './types';

export interface Migration {
  id: string;
  name: string;
  up: string;
  down: string | null;
  checksum: string;
}

export interface AppliedMigration {
  id: string;
  name: string;
  checksum: string;
  applied_at: string;
}

export interface MigrationStatus {
  applied: AppliedMigration[];
  pending: Migration[];
}

export class MigrationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MigrationError';
  }
}

const LOCK_KEY = 727_360;
const FILE_RE = /^(\d{4})_([a-z0-9_]+)(\.down)?\.sql$/;

export function defaultMigrationsDir(): string {
  return process.env.MC_MIGRATIONS_DIR ?? fileURLToPath(new URL('../migrations/', import.meta.url));
}

export function checksumOf(sql: string): string {
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

export function loadMigrations(dir: string = defaultMigrationsDir()): Migration[] {
  const ups = new Map<string, { name: string; up: string }>();
  const downs = new Map<string, string>();
  for (const file of readdirSync(dir)) {
    const match = FILE_RE.exec(file);
    if (!match) continue;
    const [, id, name, isDown] = match as unknown as [string, string, string, string | undefined];
    const content = readFileSync(join(dir, file), 'utf8');
    if (isDown) downs.set(id, content);
    else {
      if (ups.has(id)) throw new MigrationError(`id de migração duplicado: ${id}`);
      ups.set(id, { name, up: content });
    }
  }
  for (const id of downs.keys()) {
    if (!ups.has(id)) throw new MigrationError(`rollback sem migração correspondente: ${id}`);
  }
  const ids = [...ups.keys()].sort();
  ids.forEach((id, index) => {
    if (Number(id) !== index + 1)
      throw new MigrationError(`sequência de migrações com lacuna perto de ${id}`);
  });
  return ids.map((id) => {
    const { name, up } = ups.get(id) as { name: string; up: string };
    return { id, name, up, down: downs.get(id) ?? null, checksum: checksumOf(up) };
  });
}

async function ensureMetaTable(db: SqlExecutor): Promise<void> {
  await db.exec(`
    CREATE SCHEMA IF NOT EXISTS mc_ops;
    CREATE TABLE IF NOT EXISTS mc_ops.schema_migrations (
      id          text PRIMARY KEY,
      name        text NOT NULL,
      checksum    text NOT NULL,
      applied_at  timestamptz NOT NULL DEFAULT now()
    );
  `);
}

async function readApplied(db: SqlExecutor): Promise<AppliedMigration[]> {
  const { rows } = await db.query<AppliedMigration>(
    `SELECT id, name, checksum, applied_at::text AS applied_at FROM mc_ops.schema_migrations ORDER BY id`,
  );
  return rows;
}

function verifyHistory(applied: AppliedMigration[], migrations: Migration[]): void {
  applied.forEach((row, index) => {
    const file = migrations[index];
    if (!file || file.id !== row.id) {
      throw new MigrationError(
        `migração aplicada ${row.id} (${row.name}) não existe mais no repositório`,
      );
    }
    if (file.checksum !== row.checksum) {
      throw new MigrationError(
        `migração ${row.id} (${row.name}) foi alterada depois de aplicada (checksum diferente). Crie uma nova migração.`,
      );
    }
  });
}

export async function migrationStatus(
  db: SqlExecutor,
  migrations: Migration[],
): Promise<MigrationStatus> {
  await ensureMetaTable(db);
  const applied = await readApplied(db);
  verifyHistory(applied, migrations);
  return { applied, pending: migrations.slice(applied.length) };
}

async function withLock<T>(db: SqlExecutor, fn: () => Promise<T>): Promise<T> {
  await db.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    return await fn();
  } finally {
    await db.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
  }
}

export interface MigrateUpOptions {
  /** Aplica até este id (inclusive). */
  to?: string;
  log?: (message: string) => void;
}

/** Aplica as migrações pendentes. Devolve as que foram aplicadas agora. */
export async function migrateUp(
  db: SqlExecutor,
  migrations: Migration[],
  options: MigrateUpOptions = {},
): Promise<Migration[]> {
  return withLock(db, async () => {
    const { pending } = await migrationStatus(db, migrations);
    const todo = options.to ? pending.filter((m) => m.id <= (options.to as string)) : pending;
    for (const migration of todo) {
      options.log?.(`aplicando ${migration.id}_${migration.name}`);
      await db.transaction(async (tx) => {
        await tx.exec(migration.up);
        await tx.query(
          'INSERT INTO mc_ops.schema_migrations (id, name, checksum) VALUES ($1, $2, $3)',
          [migration.id, migration.name, migration.checksum],
        );
      });
    }
    return todo;
  });
}

export interface MigrateDownOptions {
  /** Quantas migrações desfazer, da mais recente para a mais antiga. Padrão 1. */
  steps?: number;
  log?: (message: string) => void;
}

/** Desfaz migrações (DESTRUTIVO: uso em dev/CI/staging). */
export async function migrateDown(
  db: SqlExecutor,
  migrations: Migration[],
  options: MigrateDownOptions = {},
): Promise<Migration[]> {
  const steps = options.steps ?? 1;
  return withLock(db, async () => {
    const { applied } = await migrationStatus(db, migrations);
    const targets = applied.slice(-steps).reverse();
    const undone: Migration[] = [];
    for (const row of targets) {
      const migration = migrations.find((m) => m.id === row.id) as Migration;
      if (migration.down === null) {
        throw new MigrationError(
          `migração ${migration.id}_${migration.name} não tem rollback (.down.sql)`,
        );
      }
      options.log?.(`desfazendo ${migration.id}_${migration.name}`);
      await db.transaction(async (tx) => {
        await tx.exec(migration.down as string);
        await tx.query('DELETE FROM mc_ops.schema_migrations WHERE id = $1', [migration.id]);
      });
      undone.push(migration);
    }
    return undone;
  });
}
