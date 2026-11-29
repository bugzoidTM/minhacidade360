/**
 * Persistência IDEMPOTENTE do resultado do pipeline (F1-01a). Roda como `mc_worker`: o RLS e os
 * gatilhos do banco já impedem o worker de publicar, de tocar em empresa fora de `importado/em_revisao`
 * e de gravar contato público. Este módulo acrescenta a disciplina de importação:
 *
 *  - reexecutar a mesma carga NÃO duplica nem altera nada (hash do conteúdo por CNPJ + versão);
 *  - empresa em moderação adiantada, publicada, reivindicada ou editada por humano NUNCA é sobrescrita;
 *  - o `slug` (URL) é estável: só é escolhido na criação;
 *  - supressões vencem qualquer importação (defesa em profundidade além do filtro do pipeline);
 *  - o que a fonte diz não pertencer mais ao guia (fechou, falida/em liquidação) sai da fila: o candidato só
 *    importado é ARQUIVADO por `mc.import_withdraw` (com histórico); o que uma pessoa já tocou fica como está;
 *  - a carga é feita em lotes (uma transação por lote): interrompida, a próxima execução retoma;
 *  - nada de telefone/e-mail do cadastro (o pipeline já não os entrega) e nenhum payload bruto é guardado.
 */
import { createHash } from 'node:crypto';
import { runInSession, type SqlExecutor } from '@mc360/db';
import { uniqueSlug } from '@mc360/domain';
import type { Candidate, PipelineResult } from './pipeline';

export type PersistSource = 'receita_federal' | 'sintetico';

export interface PersistOptions {
  cityId: string;
  /** Origem gravada em empresas e proveniência. Dados sintéticos NUNCA se misturam aos reais. */
  source?: PersistSource;
  /** Candidatos por transação (padrão 200). */
  batchSize?: number;
  /** Progresso para o operador (nunca com dados de empresas). */
  onProgress?: (done: number, total: number) => void;
}

export interface PersistReport {
  jobId: string;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** Empresa que um humano já assumiu (moderação, publicação, reivindicação): não mexemos. */
  protectedSkipped: number;
  suppressedSkipped: number;
  /** CNPJ já cadastrado em OUTRA cidade (não deveria ocorrer): não mexemos. */
  otherCitySkipped: number;
  slugCollisions: number;
  categoryMissing: number;
  quarantined: number;
  /** Suspeitas de duplicidade NOVAS na cidade depois da carga (só sinaliza; quem decide é a moderação). */
  duplicateSuspects: number;
  /** Candidatos só importados que esta carga ARQUIVOU (fecharam ou o nome indica falência/liquidação). */
  withdrawn: number;
}

const PROVENANCE_CONFIDENCE = {
  cnpj: 1,
  name: 0.9,
  address: 0.8,
  categories: 0.6, // CNAE é indício do serviço, não confirmação
} as const;

export function candidateHash(c: Candidate): string {
  const stable = {
    cnpj: c.cnpj,
    matriz: c.isMatriz,
    name: c.name,
    category: c.categorySlug,
    cnae: c.cnae,
    address: c.address,
    flags: [...c.flags].sort(),
  };
  return createHash('sha256').update(JSON.stringify(stable)).digest('hex');
}

interface ExistingBusiness {
  id: string;
  city_id: string;
  status: string;
  claim_status: string;
  source: string;
  name: string;
  last_hash: string | null;
}

async function persistCandidate(
  tx: SqlExecutor,
  c: Candidate,
  cityId: string,
  source: PersistSource,
  report: PersistReport,
): Promise<void> {
  const hash = candidateHash(c);
  // Sinais do pipeline para a fila de revisão (nunca públicos).
  const flags = [...new Set(c.flags)].sort();

  const suppressed = await tx.query(`SELECT 1 FROM mc.suppressions WHERE cnpj = $1`, [c.cnpj]);
  if (suppressed.rows.length > 0) {
    report.suppressedSkipped += 1;
    return;
  }

  const found = await tx.query<ExistingBusiness>(
    `SELECT b.id, b.city_id, b.status::text, b.claim_status::text, b.source, b.name,
            (SELECT sr.content_hash FROM mc.source_records sr
              WHERE sr.source = $2 AND sr.external_id = b.cnpj
              ORDER BY sr.collected_at DESC, sr.created_at DESC LIMIT 1) AS last_hash
       FROM mc.businesses b WHERE b.cnpj = $1`,
    [c.cnpj, source],
  );
  const existing = found.rows[0];

  if (existing && existing.city_id !== cityId) {
    report.otherCitySkipped += 1;
    return;
  }
  const handEdited =
    existing !== undefined &&
    (existing.status !== 'importado' ||
      existing.claim_status !== 'nao_reivindicado' ||
      existing.source !== source);
  if (handEdited) {
    report.protectedSkipped += 1;
    return;
  }
  const sameVersion = c.provenance.version;
  if (existing && existing.last_hash === hash) {
    // Mesmo conteúdo. Só registra a nova edição da fonte (histórico), sem tocar na empresa.
    await tx.query(
      `INSERT INTO mc.source_records (source, external_id, version, city_id, content_hash, payload, license, collected_at)
       VALUES ($7, $1, $2, $3, $4, NULL, $5, $6)
       ON CONFLICT (source, external_id, version) DO NOTHING`,
      [c.cnpj, sameVersion, cityId, hash, c.provenance.license, c.provenance.collectedAt, source],
    );
    report.unchanged += 1;
    return;
  }

  let businessId: string;
  if (existing) {
    businessId = existing.id;
    await tx.query(
      `UPDATE mc.businesses SET name = $2, source_updated_at = $3, import_flags = $4::text[]
        WHERE id = $1 AND (name IS DISTINCT FROM $2 OR import_flags IS DISTINCT FROM $4::text[])`,
      [businessId, c.name, c.provenance.collectedAt, flags],
    );
    report.updated += 1;
  } else {
    const like = `${c.slug}-%`;
    const taken = await tx.query<{ slug: string }>(
      `SELECT slug FROM mc.businesses WHERE city_id = $1 AND (slug = $2 OR slug LIKE $3)`,
      [cityId, c.slug, like],
    );
    const slug = uniqueSlug(c.slug, new Set(taken.rows.map((r) => r.slug)));
    if (slug !== c.slug) report.slugCollisions += 1;
    const created = await tx.query<{ id: string }>(
      `INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, source, source_updated_at, import_flags)
       VALUES ($1, $2, $3, $4, 'importado', $6, $5, $7::text[]) RETURNING id`,
      [cityId, c.cnpj, c.name, slug, c.provenance.collectedAt, source, flags],
    );
    businessId = created.rows[0]!.id;
    report.inserted += 1;
  }

  const record = await tx.query<{ id: string }>(
    `INSERT INTO mc.source_records (source, external_id, version, city_id, content_hash, payload, license, collected_at)
     VALUES ($7, $1, $2, $3, $4, NULL, $5, $6)
     ON CONFLICT (source, external_id, version)
       DO UPDATE SET content_hash = EXCLUDED.content_hash, collected_at = EXCLUDED.collected_at,
                     license = EXCLUDED.license
     RETURNING id`,
    [c.cnpj, sameVersion, cityId, hash, c.provenance.license, c.provenance.collectedAt, source],
  );
  const recordId = record.rows[0]!.id;

  const category = await tx.query<{ id: string }>(`SELECT id FROM mc.categories WHERE slug = $1`, [
    c.categorySlug,
  ]);
  const categoryId = category.rows[0]?.id;
  if (categoryId === undefined) {
    report.categoryMissing += 1;
  } else {
    const primary = await tx.query<{ category_id: string }>(
      `SELECT category_id FROM mc.business_categories WHERE business_id = $1 AND is_primary`,
      [businessId],
    );
    const current = primary.rows[0]?.category_id;
    if (current === undefined) {
      await tx.query(
        `INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary)
         VALUES ($1, $2, $3, true) ON CONFLICT (business_id, category_id) DO NOTHING`,
        [businessId, cityId, categoryId],
      );
    } else if (current !== categoryId) {
      await tx.query(
        `UPDATE mc.business_categories SET category_id = $2 WHERE business_id = $1 AND is_primary`,
        [businessId, categoryId],
      );
    }
  }

  const fields: [keyof typeof PROVENANCE_CONFIDENCE, string][] = [
    ['cnpj', 'cnpj'],
    ['name', 'name'],
    ['categories', 'categories'],
  ];
  if (c.address) {
    fields.push(['address', 'address']);
    await tx.query(
      `INSERT INTO mc.business_locations
         (business_id, city_id, street, number, complement, neighborhood, postal_code, precision, source, visibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'desconhecida', $8, 'privada')
       ON CONFLICT (business_id) DO UPDATE
         SET street = EXCLUDED.street, number = EXCLUDED.number, complement = EXCLUDED.complement,
             neighborhood = EXCLUDED.neighborhood, postal_code = EXCLUDED.postal_code
         WHERE mc.business_locations.source = $8 AND mc.business_locations.geog IS NULL`,
      [
        businessId,
        cityId,
        c.address.street,
        c.address.number,
        c.address.complement,
        c.address.neighborhood,
        c.address.postalCode,
        source,
      ],
    );
  }
  for (const [key, field] of fields) {
    await tx.query(
      `INSERT INTO mc.field_provenance
         (business_id, city_id, field, source_record_id, license, collected_at, confidence)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (business_id, field, source_record_id)
         DO UPDATE SET collected_at = EXCLUDED.collected_at`,
      [
        businessId,
        cityId,
        field,
        recordId,
        c.provenance.license,
        c.provenance.collectedAt,
        PROVENANCE_CONFIDENCE[key],
      ],
    );
  }
}

/**
 * Grava candidatos e quarentena. `db` deve estar conectado com um login que seja membro de `mc_worker`
 * (em produção, `mc_etl`); a sessão assume `SET LOCAL ROLE mc_worker` a cada lote.
 */
export async function persistPipelineResult(
  db: SqlExecutor,
  result: PipelineResult,
  options: PersistOptions,
): Promise<PersistReport> {
  const { cityId } = options;
  const source: PersistSource = options.source ?? 'receita_federal';
  const batchSize = Math.max(1, options.batchSize ?? 200);
  const jobId = result.report.jobId;
  const report: PersistReport = {
    jobId,
    total: result.candidates.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    protectedSkipped: 0,
    suppressedSkipped: 0,
    otherCitySkipped: 0,
    slugCollisions: 0,
    categoryMissing: 0,
    quarantined: result.quarantine.length,
    duplicateSuspects: 0,
    withdrawn: 0,
  };
  const worker = { role: 'mc_worker' as const };

  await runInSession(
    db,
    worker,
    async (tx) => {
      await tx.query(
        `INSERT INTO mc.ingestion_jobs (id, city_id, source, version, status)
         VALUES ($1, $2, $3, $4, 'em_andamento')
         ON CONFLICT (id) DO UPDATE SET status = 'em_andamento', started_at = now(), finished_at = NULL`,
        [jobId, cityId, source, result.report.config.sourceVersion],
      );
    },
    { commit: true },
  );

  try {
    for (let start = 0; start < result.candidates.length; start += batchSize) {
      const slice = result.candidates.slice(start, start + batchSize);
      await runInSession(
        db,
        worker,
        async (tx) => {
          for (const candidate of slice)
            await persistCandidate(tx, candidate, cityId, source, report);
        },
        { commit: true },
      );
      options.onProgress?.(Math.min(start + batchSize, result.candidates.length), report.total);
    }

    // Retiradas: por motivo, em lotes (a cidade pode ter dezenas de milhares de CNPJs baixados; quase todos não
    // correspondem a candidato nenhum e o banco só arquiva o que ainda é `importado` sem pessoa envolvida).
    const byReason = new Map<string, string[]>();
    for (const w of result.withdrawn)
      byReason.set(w.reason, [...(byReason.get(w.reason) ?? []), w.cnpj]);
    for (const [reason, cnpjs] of byReason) {
      for (let start = 0; start < cnpjs.length; start += 1000) {
        const slice = cnpjs.slice(start, start + 1000);
        await runInSession(
          db,
          worker,
          async (tx) => {
            const r = await tx.query<{ n: number }>(
              'SELECT mc.import_withdraw($1, $2, $3, $4::text[]) AS n',
              [cityId, source, reason, slice],
            );
            report.withdrawn += Number(r.rows[0]?.n ?? 0);
          },
          { commit: true },
        );
      }
    }

    await runInSession(
      db,
      worker,
      async (tx) => {
        // Duplicidade: compara a cidade inteira (não só esta carga) e grava SUSPEITAS para a moderação.
        // Par já decidido não reabre; nada é mesclado nem arquivado aqui.
        const dup = await tx.query<{ n: number }>('SELECT mc.duplicates_detect($1) AS n', [cityId]);
        report.duplicateSuspects = Number(dup.rows[0]?.n ?? 0);
        await tx.query(`DELETE FROM mc.ingestion_quarantine WHERE job_id = $1`, [jobId]);
        // A execução mais recente da MESMA versão da fonte substitui a quarentena das anteriores
        // (o id do job muda a cada coleta; sem isto, reexecutar duplicaria a fila de revisão).
        await tx.query(
          `DELETE FROM mc.ingestion_quarantine q
            USING mc.ingestion_jobs j
            WHERE q.job_id = j.id AND j.id <> $1 AND j.city_id = $2 AND j.source = $3 AND j.version = $4`,
          [jobId, cityId, source, result.report.config.sourceVersion],
        );
        for (const q of result.quarantine) {
          await tx.query(
            `INSERT INTO mc.ingestion_quarantine
               (job_id, city_id, stage, reason, cnpj, display_name, category_slug, flags, reasons, where_ref)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8::text[], $9::text[], $10)`,
            [
              jobId,
              cityId,
              q.stage,
              q.reason,
              q.cnpj,
              q.displayName,
              q.categorySlug,
              q.flags,
              q.reasons,
              q.where,
            ],
          );
        }
        await tx.query(
          `UPDATE mc.ingestion_jobs
              SET status = 'concluido', finished_at = now(), counters = $2::jsonb, report = $3::jsonb
            WHERE id = $1`,
          [jobId, JSON.stringify(report), JSON.stringify(result.report)],
        );
      },
      { commit: true },
    );
  } catch (error) {
    await runInSession(
      db,
      worker,
      (tx) =>
        tx
          .query(
            `UPDATE mc.ingestion_jobs SET status = 'falhou', finished_at = now() WHERE id = $1`,
            [jobId],
          )
          .then(() => undefined),
      { commit: true },
    ).catch(() => undefined);
    throw error;
  }
  return report;
}
