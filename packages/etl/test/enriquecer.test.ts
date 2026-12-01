/* eslint-disable @typescript-eslint/no-explicit-any -- linhas de consulta de teste sem esquema */
/**
 * Enriquecimento (Etapa 2): sugestões determinísticas, resumo só com contagens, gravação pelo worker (0023) e
 * leitura só pela moderação, na ordem da prioridade. Nada disso publica ou muda o cadastro.
 */
import { runInSession, seedAll, type SqlExecutor } from '@mc360/db';
import { createTestDb, type TestDb } from '@mc360/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bufferSource,
  enriquecerCandidatos,
  generateSynthetic,
  IndiceGeo,
  lerCnes,
  persistirEnriquecimento,
  persistPipelineResult,
  resumirEnriquecimento,
  resumoEmMarkdown,
  runPipeline,
  type Enriquecimento,
  type PipelineResult,
} from '../src';

const MUNICIPIO = '4321';
const IBGE_TESTE = '9999996';
const LISTA = { total: 40, minimoPorCategoria: 3, maximoPorCategoria: 8, notaMinima: 20 };

let t: TestDb;
let cityId: string;
let mod: string;
let estranho: string;
let result: PipelineResult;
let indice: IndiceGeo;
let itens: Enriquecimento[];
let verificado: string;
let desabilitado: string;
let padrao: string;

const owner = async (sql: string, params: unknown[] = []) =>
  (await t.db.query<Record<string, any>>(sql, params)).rows;
const as = <T>(userId: string, fn: (tx: SqlExecutor) => Promise<T>) =>
  runInSession(t.db, { userId, mfa: false }, fn);
const fila = (userId: string, extra: Partial<Record<string, unknown>> = {}) =>
  as(userId, async (tx) => {
    const p = {
      category: null,
      service: null,
      shortlist: false,
      q: null,
      limit: 100,
      afterKey: null,
      afterId: null,
      ...extra,
    };
    return (
      await tx.query<Record<string, any>>(
        `SELECT * FROM mc.candidate_queue($1, $2, $3, $4, $5, $6, $7, $8::uuid)`,
        [cityId, p.category, p.service, p.shortlist, p.q, p.limit, p.afterKey, p.afterId],
      )
    ).rows;
  });

beforeAll(async () => {
  t = await createTestDb();
  await seedAll(t.db, { env: 'test', includeTestCity: true });
  cityId = (await owner(`SELECT id FROM mc.cities WHERE ibge_code = $1`, [IBGE_TESTE]))[0]!.id;
  const set = generateSynthetic({ seed: 21, count: 600, rfbMunicipalityCode: MUNICIPIO, uf: 'BA' });
  result = await runPipeline(
    {
      estabelecimentos: set.estabelecimentos.map(bufferSource),
      empresas: set.empresas.map(bufferSource),
      simples: set.simples.map(bufferSource),
    },
    {
      rfbMunicipalityCode: MUNICIPIO,
      uf: 'BA',
      sourceVersion: 'sintetico-2026-12',
      collectedAt: '2026-12-01T00:00:00.000Z',
      license: 'sintético',
      suppressedCnpjs: set.suppressed,
    },
  );
  await persistPipelineResult(t.db, result, { cityId, source: 'sintetico' });
  // Recorte de mentira com a rua e o bairro do primeiro candidato que tem endereço.
  indice = new IndiceGeo();
  const comEndereco = result.candidates.find((c) => c.address?.street && c.address.neighborhood)!;
  indice.adicionarRua(comEndereco.address!.street!, [
    { lat: -17.5, lng: -39.74 },
    { lat: -17.5, lng: -39.739 },
  ]);
  indice.adicionarBairro(comEndereco.address!.neighborhood!, { lat: -17.501, lng: -39.7395 });
  // CNES de mentira: um ativo com coordenada, um desabilitado e três com a MESMA coordenada (padrão).
  const comEnd = result.candidates.filter((c) => c.address !== null);
  verificado = comEnd[1]!.cnpj;
  desabilitado = comEnd[2]!.cnpj;
  padrao = comEnd[3]!.cnpj;
  const oficiais = lerCnes({
    estabelecimentos: [
      { cnes: 111, cnpj: verificado, desabilitado: null, lat: -17.52, lng: -39.73 },
      { cnes: 222, cnpj: desabilitado, desabilitado: 1, lat: -17.52, lng: -39.73 },
      ...[padrao, comEnd[4]!.cnpj, comEnd[5]!.cnpj].map((cnpj, n) => ({
        cnes: 300 + n,
        cnpj,
        desabilitado: null,
        lat: -17.5,
        lng: -39.7,
      })),
    ],
  });
  itens = enriquecerCandidatos(result.candidates, {
    indice,
    oficiais,
    hoje: '2026-12-01',
    lista: LISTA,
  });
  mod = (
    await owner(
      `INSERT INTO mc.users (email, display_name) VALUES ('mod-enr@exemplo.test', 'Mod') RETURNING id`,
    )
  )[0]!.id;
  estranho = (
    await owner(
      `INSERT INTO mc.users (email, display_name) VALUES ('outro-enr@exemplo.test', 'Outro') RETURNING id`,
    )
  )[0]!.id;
  await owner(`INSERT INTO mc.memberships (user_id, role, city_id) VALUES ($1, 'moderador', $2)`, [
    mod,
    cityId,
  ]);
}, 180_000);
afterAll(async () => t.close());

describe('enriquecimento: sugestões e lista curta', () => {
  it('uma sugestão por candidato, determinística, com nota e motivos', () => {
    expect(itens).toHaveLength(result.candidates.length);
    const de_novo = enriquecerCandidatos(result.candidates, {
      indice,
      oficiais: lerCnes({ estabelecimentos: [] }),
      hoje: '2026-12-01',
      lista: LISTA,
    });
    expect(de_novo.map((i) => i.nome)).toEqual(itens.map((i) => i.nome));
    for (const i of itens) {
      expect(i.prioridade).toBeGreaterThanOrEqual(0);
      expect(i.prioridade).toBeLessThanOrEqual(100);
      expect(i.motivos[0]).toMatch(/^atendimento:/);
    }
    expect(itens.some((i) => i.local?.nivel === 'rua_bairro')).toBe(true);
  });

  it('lista curta: no máximo o total, posições 1..N, ordem da nota, sem quem não atende', () => {
    const lista = itens.filter((i) => i.lista !== null).sort((a, b) => a.lista! - b.lista!);
    expect(lista.length).toBeGreaterThan(0);
    expect(lista.length).toBeLessThanOrEqual(LISTA.total);
    expect(lista.map((i) => i.lista)).toEqual(lista.map((_, n) => n + 1));
    expect(lista.every((i) => i.atendimento !== 'sem_atendimento')).toBe(true);
    expect(lista.every((i) => i.prioridade >= LISTA.notaMinima)).toBe(true);
  });

  it('fonte oficial (CNES): mesmo CNPJ ativo verifica e dá o pin oficial; desabilitado e coordenada padrão, não', () => {
    const v = itens.find((i) => i.cnpj === verificado)!;
    expect(v.verificacao).toEqual({ fonte: 'cnes', ref: '111' });
    expect(v.local).toMatchObject({
      nivel: 'oficial',
      confianca: 'alta',
      fonte: 'cnes',
      lat: -17.52,
    });
    expect(v.motivos).toContain('verificado_fonte_oficial+6');
    expect(itens.find((i) => i.cnpj === desabilitado)!.verificacao).toBeNull();
    const p = itens.find((i) => i.cnpj === padrao)!;
    expect(p.verificacao).toEqual({ fonte: 'cnes', ref: '300' });
    expect(p.local?.nivel).not.toBe('oficial');
    expect(resumirEnriquecimento(itens).verificados).toEqual({ cnes: 4 });
  });

  it('o resumo só tem contagens (nenhum nome, CNPJ ou endereço)', () => {
    const resumo = resumirEnriquecimento(itens);
    const texto = JSON.stringify(resumo) + resumoEmMarkdown(resumo, 'teste');
    expect(resumo.total).toBe(itens.length);
    for (const i of itens) {
      expect(texto).not.toContain(i.cnpj);
      expect(texto).not.toContain(i.nome);
    }
  });
});

describe('gravação (0023) e fila da moderação', () => {
  it('o worker grava uma linha por candidato fora do ar; regravar troca o conjunto', async () => {
    const r1 = await persistirEnriquecimento(t.db, {
      ibge: IBGE_TESTE,
      versao: 'sintetico-2026-12',
      itens,
    });
    expect(r1).toMatchObject({ recebidos: itens.length, gravados: itens.length, semCandidato: 0 });
    expect(r1.naLista).toBe(itens.filter((i) => i.lista !== null).length);
    expect(r1.verificados).toBe(4);
    const [oficial] = await owner(
      `SELECT e.official_source, e.official_ref, e.geo_level FROM mc.business_enrichment e
         JOIN mc.businesses b ON b.id = e.business_id WHERE b.cnpj = $1`,
      [verificado],
    );
    expect(oficial).toEqual({ official_source: 'cnes', official_ref: '111', geo_level: 'oficial' });
    // Termos de atividade (0024): o índice da busca de cada candidato com CNAE conhecido.
    const comTermos = itens.filter((i) => i.termos !== null).length;
    expect(comTermos).toBeGreaterThan(0);
    const [termos] = await owner(
      `SELECT count(*)::int AS n FROM mc.businesses WHERE city_id = $1 AND activity_terms IS NOT NULL`,
      [cityId],
    );
    expect(termos!.n).toBe(comTermos);
    // Um candidato sai da fila (arquivado): a próxima gravação não o inclui e não deixa sobra.
    const alvo = itens[0]!;
    await owner(`UPDATE mc.businesses SET status = 'arquivado' WHERE city_id = $1 AND cnpj = $2`, [
      cityId,
      alvo.cnpj,
    ]);
    const r2 = await persistirEnriquecimento(t.db, {
      ibge: IBGE_TESTE,
      versao: 'sintetico-2026-12',
      itens,
    });
    expect(r2).toMatchObject({ gravados: itens.length - 1, semCandidato: 1 });
    const n = await owner(
      `SELECT count(*)::int AS n FROM mc.business_enrichment WHERE city_id = $1`,
      [cityId],
    );
    expect(n[0]!.n).toBe(itens.length - 1);
  });

  it('mc_app não lê a tabela direto; o worker não grava candidato já fora da fila', async () => {
    await expect(
      runInSession(t.db, { userId: mod }, (tx) =>
        tx.query(`SELECT count(*) FROM mc.business_enrichment`),
      ),
    ).rejects.toThrow(/permission denied/);
    const arquivado = (
      await owner(`SELECT id FROM mc.businesses WHERE city_id = $1 AND cnpj = $2`, [
        cityId,
        itens[0]!.cnpj,
      ])
    )[0]!.id;
    await expect(
      runInSession(t.db, { role: 'mc_worker' }, (tx) =>
        tx.query(
          `INSERT INTO mc.business_enrichment (business_id, city_id, source_version, cnae, public_service,
             public_service_reason, priority) VALUES ($1, $2, 'x', '4781400', 'loja', 'x', 50)`,
          [arquivado, cityId],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('a moderação vê a fila na ordem: lista curta primeiro, depois a nota; com cursor', async () => {
    const todos = await fila(mod);
    expect(todos.length).toBe(100);
    // Posições em ordem crescente (o candidato arquivado no teste anterior deixa um buraco na lista).
    const ranks = todos.filter((r) => r.shortlist_rank !== null).map((r) => r.shortlist_rank);
    expect(ranks.length).toBeGreaterThan(10);
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks);
    expect(todos.findIndex((r) => r.shortlist_rank === null)).toBe(ranks.length);
    const chaves = todos.map((r) => r.sort_key as string);
    expect([...chaves].sort()).toEqual(chaves);
    const ultimo = todos.at(-1)!;
    const seguinte = await fila(mod, { afterKey: ultimo.sort_key, afterId: ultimo.id });
    expect(seguinte.length).toBeGreaterThan(0);
    expect(seguinte.some((r) => todos.some((x) => x.id === r.id))).toBe(false);
    const soLista = await fila(mod, { shortlist: true });
    expect(soLista.every((r) => r.shortlist_rank !== null)).toBe(true);
    const lojas = await fila(mod, { service: 'loja' });
    expect(lojas.every((r) => r.public_service === 'loja')).toBe(true);
  });

  it('sugestões de um candidato: só para quem modera a cidade', async () => {
    const [primeiro] = await fila(mod, { limit: 1 });
    const rank = primeiro!.shortlist_rank;
    const s = await as(
      mod,
      async (tx) =>
        (await tx.query<{ s: any }>(`SELECT mc.business_enrichment_get($1) AS s`, [primeiro!.id]))
          .rows[0]!.s,
    );
    expect(s).toMatchObject({ shortlistRank: rank, sourceVersion: 'sintetico-2026-12' });
    expect(s.priority).toBeGreaterThan(0);
    expect(Array.isArray(s.priorityReasons)).toBe(true);
    const nada = await as(
      estranho,
      async (tx) =>
        (await tx.query<{ s: any }>(`SELECT mc.business_enrichment_get($1) AS s`, [primeiro!.id]))
          .rows[0]!.s,
    );
    expect(nada).toBeNull();
    await expect(fila(estranho)).rejects.toThrow(/revisao:sem_permissao/);
  });

  it('consulta inválida é recusada', async () => {
    await expect(fila(mod, { service: 'qualquer' })).rejects.toThrow(/consulta_invalida/);
    await expect(fila(mod, { afterKey: "1' OR 1=1", afterId: mod })).rejects.toThrow(
      /consulta_invalida/,
    );
  });
});
