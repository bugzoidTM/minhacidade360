import { runInSession, seedAll } from '@mc360/db';
import { computeCnpjCheckDigits } from '@mc360/domain';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bufferSource,
  generateSynthetic,
  persistPipelineResult,
  runPipeline,
  type Candidate,
  type PipelineConfig,
  type PipelineResult,
} from '../src';

const MUNICIPIO = '4321';
const config: PipelineConfig = {
  rfbMunicipalityCode: MUNICIPIO,
  uf: 'BA',
  sourceVersion: 'sintetico-2026-11',
  collectedAt: '2026-11-28T00:00:00.000Z',
  license: 'sintético (sem licença de terceiros)',
};

async function build(seed: number, count: number): Promise<PipelineResult> {
  const set = generateSynthetic({ seed, count, rfbMunicipalityCode: MUNICIPIO, uf: 'BA' });
  return runPipeline(
    {
      estabelecimentos: set.estabelecimentos.map(bufferSource),
      empresas: set.empresas.map(bufferSource),
      simples: set.simples.map(bufferSource),
    },
    { ...config, suppressedCnpjs: set.suppressed },
  );
}

/** Empresa NOVA (CNPJ que nenhuma carga anterior usou), clonando a forma de um candidato real do pipeline. */
const fake = (n: number, overrides: Partial<Candidate> = {}): Candidate => {
  const base = `YY${String(n).padStart(6, '0')}0001`;
  return {
    ...result.candidates[0]!,
    cnpj: `${base}${computeCnpjCheckDigits(base)}`,
    slug: `empresa-nova-${n}`,
    name: `Empresa Nova ${n}`,
    flags: [],
    possibleDuplicateOf: null,
    ...overrides,
  };
};
const withCandidates = (candidates: Candidate[], jobChar: string): PipelineResult => ({
  ...result,
  candidates,
  quarantine: [],
  withdrawn: [],
  report: { ...result.report, jobId: jobChar.repeat(16) },
});

let t: TestDb;
let cityId: string;
let result: PipelineResult;

const count = async (sql: string, params: unknown[] = []) =>
  Number((await t.db.query<{ n: string }>(sql, params)).rows[0]!.n);
const persist = (r: PipelineResult, extra: { batchSize?: number } = {}) =>
  persistPipelineResult(t.db, r, { cityId, source: 'sintetico', ...extra });

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  cityId = (
    await t.db.query<{ id: string }>(`SELECT id FROM mc.cities WHERE ibge_code = '9999996'`)
  ).rows[0]!.id;
  result = await build(11, 700);
}, 180_000);
afterAll(async () => t.close());

describe('persistência idempotente do ETL (F1-01a)', () => {
  it('1ª carga: grava candidatos como "importado", com proveniência, e a quarentena do job', async () => {
    const report = await persist(result, { batchSize: 97 });
    const total = result.candidates.length;
    expect(total).toBeGreaterThan(100);
    expect(report).toMatchObject({
      total,
      inserted: total,
      updated: 0,
      unchanged: 0,
      protectedSkipped: 0,
      categoryMissing: 0,
      withdrawn: 0, // baixadas e falidas desta carga nunca foram gravadas: não há o que arquivar
    });
    expect(await count(`SELECT count(*) n FROM mc.businesses WHERE city_id = $1`, [cityId])).toBe(
      total,
    );
    expect(
      await count(
        `SELECT count(*) n FROM mc.businesses WHERE status <> 'importado' OR source <> 'sintetico'`,
      ),
    ).toBe(0);
    // toda empresa tem categoria principal e proveniência de nome/CNPJ/categoria
    expect(await count(`SELECT count(*) n FROM mc.business_categories WHERE is_primary`)).toBe(
      total,
    );
    expect(await count(`SELECT count(*) n FROM mc.field_provenance WHERE field = 'cnpj'`)).toBe(
      total,
    );
    // endereço só quando o pipeline considerou publicável; e SEM coordenada (sem pin)
    const withAddress = result.candidates.filter((c) => c.address !== null).length;
    expect(await count(`SELECT count(*) n FROM mc.business_locations`)).toBe(withAddress);
    expect(
      await count(
        `SELECT count(*) n FROM mc.business_locations WHERE geog IS NOT NULL OR visibility <> 'privada'`,
      ),
    ).toBe(0);
    // privacidade: nenhum payload bruto, nenhum contato do cadastro
    expect(await count(`SELECT count(*) n FROM mc.source_records WHERE payload IS NOT NULL`)).toBe(
      0,
    );
    expect(await count(`SELECT count(*) n FROM mc.business_contacts`)).toBe(0);
    // quarentena e job
    expect(await count(`SELECT count(*) n FROM mc.ingestion_quarantine`)).toBe(
      result.quarantine.length,
    );
    const job = (
      await t.db.query<{ status: string; id: string }>(`SELECT id, status FROM mc.ingestion_jobs`)
    ).rows;
    expect(job).toEqual([{ id: result.report.jobId, status: 'concluido' }]);
  }, 120_000);

  it('reexecutar a MESMA carga não duplica nem altera nada (inclusive auditoria e updated_at)', async () => {
    const before = {
      businesses: await count(`SELECT count(*) n FROM mc.businesses`),
      audit: await count(`SELECT count(*) n FROM mc.audit_logs`),
      provenance: await count(`SELECT count(*) n FROM mc.field_provenance`),
      stamp: (await t.db.query<{ m: string }>(`SELECT max(updated_at)::text m FROM mc.businesses`))
        .rows[0]!.m,
      slugs: (
        await t.db.query<{ s: string }>(
          `SELECT string_agg(slug, ',' ORDER BY id) s FROM mc.businesses`,
        )
      ).rows[0]!.s,
    };
    const report = await persist(result);
    expect(report).toMatchObject({ inserted: 0, updated: 0, unchanged: result.candidates.length });
    expect(await count(`SELECT count(*) n FROM mc.businesses`)).toBe(before.businesses);
    expect(await count(`SELECT count(*) n FROM mc.audit_logs`)).toBe(before.audit);
    expect(await count(`SELECT count(*) n FROM mc.field_provenance`)).toBe(before.provenance);
    expect(
      (await t.db.query<{ m: string }>(`SELECT max(updated_at)::text m FROM mc.businesses`))
        .rows[0]!.m,
    ).toBe(before.stamp);
    expect(
      (
        await t.db.query<{ s: string }>(
          `SELECT string_agg(slug, ',' ORDER BY id) s FROM mc.businesses`,
        )
      ).rows[0]!.s,
    ).toBe(before.slugs);
    expect(await count(`SELECT count(*) n FROM mc.ingestion_jobs`)).toBe(1);
    expect(await count(`SELECT count(*) n FROM mc.ingestion_quarantine`)).toBe(
      result.quarantine.length,
    );
  }, 120_000);

  it('nova execução da mesma versão (id de job diferente) SUBSTITUI a quarentena, não duplica', async () => {
    const again: PipelineResult = {
      ...result,
      report: { ...result.report, jobId: 'a'.repeat(16) },
    };
    await persist(again);
    expect(await count(`SELECT count(*) n FROM mc.ingestion_quarantine`)).toBe(
      result.quarantine.length,
    );
    expect(
      await count(`SELECT count(*) n FROM mc.ingestion_quarantine WHERE job_id = $1`, [
        'a'.repeat(16),
      ]),
    ).toBe(result.quarantine.length);
    // o histórico dos jobs continua (um por execução)
    expect(await count(`SELECT count(*) n FROM mc.ingestion_jobs`)).toBe(2);
  }, 120_000);

  it('dado novo na mesma empresa: atualiza o nome, mantém slug e id; histórico por versão', async () => {
    const target = result.candidates[3]!;
    const before = (
      await t.db.query<{ id: string; slug: string }>(
        `SELECT id, slug FROM mc.businesses WHERE cnpj = $1`,
        [target.cnpj],
      )
    ).rows[0]!;
    const changed: PipelineResult = {
      ...result,
      candidates: result.candidates.map((c) =>
        c.cnpj === target.cnpj
          ? {
              ...c,
              name: `${c.name} Matriz`,
              provenance: { ...c.provenance, version: 'sintetico-2026-12' },
            }
          : c,
      ),
      report: { ...result.report, jobId: 'b'.repeat(64) },
    };
    const report = await persist(changed);
    expect(report.updated).toBe(1);
    const after = (
      await t.db.query<{ id: string; slug: string; name: string }>(
        `SELECT id, slug, name FROM mc.businesses WHERE cnpj = $1`,
        [target.cnpj],
      )
    ).rows[0]!;
    expect(after.id).toBe(before.id);
    expect(after.slug).toBe(before.slug);
    expect(after.name).toBe(`${target.name} Matriz`);
    expect(
      await count(`SELECT count(*) n FROM mc.source_records WHERE external_id = $1`, [target.cnpj]),
    ).toBe(2);
  }, 120_000);

  it('empresa que um humano já assumiu NÃO é sobrescrita pela importação', async () => {
    const target = result.candidates[5]!;
    // moderação assumiu: em revisão (setup como dono do esquema)
    await t.db.query(
      `UPDATE mc.businesses SET status = 'em_revisao', name = 'Nome Revisado' WHERE cnpj = $1`,
      [target.cnpj],
    );
    const changed: PipelineResult = {
      ...result,
      candidates: result.candidates.map((c) =>
        c.cnpj === target.cnpj
          ? { ...c, name: 'Outro Nome Da Fonte', provenance: { ...c.provenance, version: 'v3' } }
          : c,
      ),
      report: { ...result.report, jobId: 'c'.repeat(64) },
    };
    const report = await persist(changed);
    expect(report.protectedSkipped).toBe(1);
    expect(
      (
        await t.db.query<{ name: string }>(`SELECT name FROM mc.businesses WHERE cnpj = $1`, [
          target.cnpj,
        ])
      ).rows[0]!.name,
    ).toBe('Nome Revisado');
  }, 120_000);

  it('supressão vence a importação: CNPJ suprimido não entra', async () => {
    const victim = fake(1, { name: 'Empresa Suprimida' });
    const other = fake(2, { name: 'Empresa Normal' });
    await t.db.query(
      `INSERT INTO mc.suppressions (cnpj, reason_code) VALUES ($1, 'solicitacao_titular')`,
      [victim.cnpj],
    );
    const report = await persist(withCandidates([victim, other], 'e'));
    expect(report.suppressedSkipped).toBe(1);
    expect(report.inserted).toBe(1);
    expect(await count(`SELECT count(*) n FROM mc.businesses WHERE cnpj = $1`, [victim.cnpj])).toBe(
      0,
    );
    expect(await count(`SELECT count(*) n FROM mc.businesses WHERE cnpj = $1`, [other.cnpj])).toBe(
      1,
    );
  }, 120_000);

  it('slug já usado por OUTRA empresa ganha sufixo; o slug existente nunca muda', async () => {
    const first = fake(3, { name: 'Padaria Colisao', slug: 'padaria-colisao' });
    const second = fake(4, { name: 'Padaria Colisao', slug: 'padaria-colisao' });
    expect((await persist(withCandidates([first], 'f'))).slugCollisions).toBe(0);
    const report = await persist(withCandidates([second], '1'));
    expect(report.slugCollisions).toBe(1);
    const slugOf = async (cnpj: string) =>
      (await t.db.query<{ slug: string }>(`SELECT slug FROM mc.businesses WHERE cnpj = $1`, [cnpj]))
        .rows[0]!.slug;
    expect(await slugOf(first.cnpj)).toBe('padaria-colisao');
    expect(await slugOf(second.cnpj)).toBe('padaria-colisao-2');
    // reimportar a segunda NÃO troca o slug dela
    await persist(withCandidates([second], '1'));
    expect(await slugOf(second.cnpj)).toBe('padaria-colisao-2');
  }, 120_000);

  it('grava os sinais do pipeline para a revisão e sinaliza duplicidade ao fim da carga (sem decidir nada)', async () => {
    const address = {
      street: 'Rua Teste Duplicidade',
      number: '77',
      complement: null,
      neighborhood: 'Centro',
      postalCode: '45999077',
    };
    const a = fake(5, {
      name: 'Quitanda Gêmea',
      slug: 'quitanda-gemea',
      address,
      flags: ['sem_cep', 'filial', 'filial'],
    });
    const b = fake(6, { name: 'Quitanda Gemea', slug: 'quitanda-gemea', address });
    const report = await persist(withCandidates([a, b], '2'));
    expect(report.inserted).toBe(2);
    expect(report.duplicateSuspects).toBeGreaterThanOrEqual(1);
    const flags = (
      await t.db.query<{ import_flags: string[] }>(
        `SELECT import_flags FROM mc.businesses WHERE cnpj = $1`,
        [a.cnpj],
      )
    ).rows[0]!.import_flags;
    expect(flags).toEqual(['filial', 'sem_cep']);
    const pair = await count(
      `SELECT count(*) n FROM mc.duplicate_suspects d
         JOIN mc.businesses x ON x.id = d.business_a JOIN mc.businesses y ON y.id = d.business_b
        WHERE ARRAY[x.cnpj, y.cnpj] @> ARRAY[$1, $2]::text[] AND d.status = 'aberta'`,
      [a.cnpj, b.cnpj],
    );
    expect(pair).toBe(1);
    // Nada foi arquivado nem mesclado; reexecutar não cria suspeita nova.
    expect(await count(`SELECT count(*) n FROM mc.businesses WHERE status = 'arquivado'`)).toBe(0);
    expect((await persist(withCandidates([a, b], '2'))).duplicateSuspects).toBe(0);
  }, 120_000);

  it('o worker NÃO consegue publicar nada, nem por engano na importação', async () => {
    await expect(
      runInSession(
        t.db,
        { role: 'mc_worker' },
        (tx) =>
          tx.query(`UPDATE mc.businesses SET status = 'publicado' WHERE city_id = $1`, [cityId]),
        { commit: true },
      ),
    ).rejects.toThrow();
    expect(await count(`SELECT count(*) n FROM mc.businesses WHERE status = 'publicado'`)).toBe(0);
  });

  it('edição seguinte: candidato que fechou ou virou falida é ARQUIVADO; o que uma pessoa tocou fica (0020)', async () => {
    const [fechou, falida, tocada] = result.candidates.slice(-3) as [
      Candidate,
      Candidate,
      Candidate,
    ];
    await t.db.query(`UPDATE mc.businesses SET status = 'em_revisao' WHERE cnpj = $1`, [
      tocada.cnpj,
    ]);
    const next: PipelineResult = {
      ...withCandidates(
        result.candidates.filter((c) => ![fechou, falida, tocada].includes(c)),
        '3',
      ),
      withdrawn: [
        { cnpj: fechou.cnpj, reason: 'situacao_nao_ativa' },
        { cnpj: falida.cnpj, reason: 'nome_indica_encerramento' },
        { cnpj: tocada.cnpj, reason: 'nome_indica_encerramento' },
      ],
    };
    const report = await persist(next);
    expect(report.withdrawn).toBe(2);
    const statusOf = async (cnpj: string) =>
      (
        await t.db.query<{ s: string }>(
          `SELECT status::text s FROM mc.businesses WHERE cnpj = $1`,
          [cnpj],
        )
      ).rows[0]!.s;
    expect(await statusOf(fechou.cnpj)).toBe('arquivado');
    expect(await statusOf(falida.cnpj)).toBe('arquivado');
    expect(await statusOf(tocada.cnpj)).toBe('em_revisao');
    const hist = (
      await t.db.query<{ r: string; m: string }>(
        `SELECT h.actor_role r, h.new_value ->> 'retirado_pela_importacao' m
           FROM mc.business_history h JOIN mc.businesses b ON b.id = h.business_id
          WHERE b.cnpj = ANY ($1::text[]) ORDER BY m`,
        [[fechou.cnpj, falida.cnpj]],
      )
    ).rows;
    expect(hist).toEqual([
      { r: 'importador', m: 'nome_indica_encerramento' },
      { r: 'importador', m: 'situacao_nao_ativa' },
    ]);
    // Arquivado é decisão tomada: reimportar a mesma edição não o traz de volta.
    expect((await persist(next)).withdrawn).toBe(0);
    expect(await statusOf(fechou.cnpj)).toBe('arquivado');
  }, 120_000);
});
