import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  bufferSource,
  generateSynthetic,
  runPipeline,
  type PipelineConfig,
  type PipelineResult,
} from '../src';

const MUNICIPIO = '4321'; // código FICTÍCIO da tabela da Receita (o real é conferido na 1ª carga)
const config: PipelineConfig = {
  rfbMunicipalityCode: MUNICIPIO,
  uf: 'BA',
  sourceVersion: 'sintetico-2026-11',
  collectedAt: '2026-11-28T00:00:00.000Z',
  license: 'sintético (sem licença de terceiros)',
};

async function run(seed: number, count: number, extra: Partial<PipelineConfig> = {}) {
  const set = generateSynthetic({ seed, count, rfbMunicipalityCode: MUNICIPIO, uf: 'BA' });
  const result = await runPipeline(
    {
      estabelecimentos: set.estabelecimentos.map(bufferSource),
      empresas: set.empresas.map(bufferSource),
      simples: set.simples.map(bufferSource),
    },
    { ...config, suppressedCnpjs: set.suppressed, ...extra },
  );
  return { set, result };
}

const outcomeOf = (result: PipelineResult, cnpj: string) =>
  result.candidates.some((c) => c.cnpj === cnpj)
    ? 'candidato'
    : result.quarantine.some((q) => q.cnpj === cnpj)
      ? 'quarentena'
      : 'excluido';

describe('ETL do CNPJ (dados sintéticos no layout da Receita)', () => {
  it('acerta o destino de CADA registro com cnpj conhecido (candidato / quarentena / excluído)', async () => {
    const { set, result } = await run(7, 3000);
    const wrong: string[] = [];
    let checked = 0;
    for (const row of set.truth) {
      if (row.cnpj === null) continue;
      checked += 1;
      const actual = outcomeOf(result, row.cnpj);
      if (actual !== row.expect)
        wrong.push(`${row.kind} ${row.cnpj}: esperado ${row.expect}, obtido ${actual}`);
    }
    expect(checked).toBeGreaterThan(2500);
    expect(wrong).toEqual([]);
  });

  it('cobre todos os tipos de caso difícil', async () => {
    const { set } = await run(7, 3000);
    const kinds = new Set(set.truth.map((t) => t.kind));
    for (const kind of [
      'pj_normal',
      'pj_sem_cep',
      'mei_com_fantasia',
      'mei_cpf_sem_fantasia',
      'baixada',
      'outro_municipio',
      'cnae_fora',
      'filial',
      'duplicata_cnpj',
      'suprimido',
      'possivel_duplicidade',
      'linha_malformada',
      'falida_ou_em_liquidacao',
      'liquidacao_promocao',
    ]) {
      expect(kinds.has(kind as never), kind).toBe(true);
    }
  });

  it('falida ou em liquidação (pelo nome) fica fora e é retirada; baixada também; "Tudo em Liquidação" entra', async () => {
    const { set, result } = await run(7, 3000);
    const of = (kind: string) => set.truth.filter((t) => t.kind === kind).map((t) => t.cnpj!);
    const falidas = of('falida_ou_em_liquidacao');
    const baixadas = of('baixada');
    expect(falidas.length).toBeGreaterThanOrEqual(9);
    const out = new Map(result.withdrawn.map((x) => [x.cnpj, x.reason]));
    for (const c of falidas) expect(out.get(c), c).toBe('nome_indica_encerramento');
    for (const c of baixadas) expect(out.get(c), c).toBe('situacao_nao_ativa');
    expect(result.report.counters.nome_indica_encerramento).toBe(falidas.length);
    // nenhum candidato é retirado e o falso positivo (promoção) segue candidato
    const cand = new Set(result.candidates.map((c) => c.cnpj));
    for (const w of result.withdrawn) expect(cand.has(w.cnpj)).toBe(false);
    for (const c of of('liquidacao_promocao')) expect(cand.has(c), c).toBe(true);
    // a lista de retirados nunca vai para o relatório gravado (só a contagem)
    expect(JSON.stringify(result.report)).not.toContain(falidas[0]!);
  });

  it('PRIVACIDADE: nenhum CPF, e-mail ou telefone chega à saída', async () => {
    const { result } = await run(11, 4000);
    const out = JSON.stringify({
      c: result.candidates,
      q: result.quarantine,
      w: result.withdrawn,
      r: result.report,
    })
      // SHA-256 dos arquivos de entrada (hexadecimal) pode conter 11 dígitos seguidos por acaso: não é dado de ninguém.
      .replace(/"sha256":"[0-9a-f]{64}"/g, '"sha256":"-"');
    expect(out).not.toMatch(/(?<!\d)\d{11}(?!\d)/); // 11 dígitos = CPF
    expect(out).not.toMatch(/\d{3}\.\d{3}\.\d{3}-\d{2}/);
    expect(out).not.toContain('@');
    expect(out).not.toContain('contabilidade');
    expect(out).not.toMatch(/"phone|"telefone|"email/i);
    expect(result.candidates.length).toBeGreaterThan(1000);
  });

  it('MEI: razão social com CPF nunca é nome publicável; endereço de MEI nunca é publicado', async () => {
    const { set, result } = await run(5, 3000);
    const meiCnpjs = new Set(set.truth.filter((t) => t.kind.startsWith('mei')).map((t) => t.cnpj));
    expect(meiCnpjs.size).toBeGreaterThan(100);
    for (const c of result.candidates) expect(meiCnpjs.has(c.cnpj)).toBe(false);
    const sem = result.quarantine.filter((q) =>
      q.reasons.includes('nome_pessoal_sem_nome_fantasia'),
    );
    expect(sem.length).toBeGreaterThan(50);
    for (const q of sem) expect(q.displayName).toBeNull();
  });

  it('preserva acentos do arquivo ISO-8859-1', async () => {
    const { result } = await run(3, 2000);
    const names = result.candidates.map((c) => c.name);
    expect(names.some((n) => /São João|Açaí|Vovó|Pão Quente|Açougue/.test(n))).toBe(true);
    expect(names.join('')).not.toMatch(/�|Ã£|Ã§/); // sem caractere de substituição nem mojibake
    const bairros = new Set(result.candidates.map((c) => c.address?.neighborhood));
    expect(bairros.has('Sao Lourenço')).toBe(true); // Ç e Ê vieram em ISO-8859-1 e foram decodificados
    expect(bairros.has('Ipê')).toBe(true);
  });

  it('município: usa o código da Receita; outro código não entra', async () => {
    const { result } = await run(2, 1500);
    expect(result.report.counters.fora_do_municipio).toBeGreaterThan(50);
    const other = await run(2, 1500, { rfbMunicipalityCode: '7777' });
    expect(other.result.candidates).toHaveLength(0); // código errado → nada passa (nunca assume IBGE)
  });

  it('é idempotente e determinístico: mesma entrada, mesma saída e mesmo jobId', async () => {
    const a = await run(9, 1500);
    const b = await run(9, 1500);
    const digest = (r: PipelineResult) =>
      createHash('sha256')
        .update(JSON.stringify({ c: r.candidates, q: r.quarantine }))
        .digest('hex');
    expect(digest(a.result)).toBe(digest(b.result));
    expect(a.result.report.jobId).toBe(b.result.report.jobId);
    const c = await run(10, 1500);
    expect(c.result.report.jobId).not.toBe(a.result.report.jobId);
  });

  it('filial é outra empresa; duplicidade provável é sinalizada, nunca mesclada', async () => {
    const { set, result } = await run(13, 4000);
    const filiais = result.candidates.filter((c) => !c.isMatriz);
    expect(filiais.length).toBeGreaterThan(30);
    expect(filiais.every((f) => f.flags.includes('filial'))).toBe(true);
    const dupKinds = set.truth.filter((t) => t.kind === 'possivel_duplicidade').length;
    expect(dupKinds).toBeGreaterThan(30);
    const flagged = result.candidates.filter((c) => c.possibleDuplicateOf !== null);
    expect(flagged.length).toBeGreaterThan(20);
    // nada some: o candidato original e o suspeito permanecem
    for (const f of flagged) {
      expect(result.candidates.some((c) => c.cnpj === f.possibleDuplicateOf)).toBe(true);
      expect(f.cnpj).not.toBe(f.possibleDuplicateOf);
    }
  });

  it('CNPJ repetido em outra parte do arquivo vira um só registro', async () => {
    const { result } = await run(21, 3000);
    expect(result.report.counters.duplicado_cnpj).toBeGreaterThan(10);
    const cnpjs = result.candidates.map((c) => c.cnpj);
    expect(new Set(cnpjs).size).toBe(cnpjs.length);
    const slugs = result.candidates.map((c) => c.slug);
    expect(new Set(slugs).size).toBe(slugs.length); // slug único
  });

  it('supressão é respeitada e a linha suprimida não é guardada', async () => {
    const { set, result } = await run(8, 3000);
    expect(set.suppressed.size).toBeGreaterThan(5);
    const all = JSON.stringify([result.candidates, result.quarantine]);
    for (const cnpj of set.suppressed) expect(all).not.toContain(cnpj);
    expect(result.report.counters.suprimido).toBe(set.suppressed.size);
  });

  it('linha malformada vai para quarentena apontando arquivo:linha, sem copiar o conteúdo', async () => {
    const { result } = await run(4, 2000);
    const bad = result.quarantine.filter((q) => q.reason === 'linha_malformada');
    expect(bad.length).toBeGreaterThan(5);
    for (const q of bad) {
      expect(q.where).toMatch(/^Estabelecimentos[01]:\d+$/);
      expect(JSON.stringify(q)).not.toContain('quebrada');
    }
  });

  it('só publica endereço de pessoa jurídica; candidato sem endereço publicável é explícito', async () => {
    const { result } = await run(6, 3000);
    const comEndereco = result.candidates.filter((c) => c.address !== null);
    expect(comEndereco.length).toBeGreaterThan(result.candidates.length * 0.8);
    for (const c of comEndereco) {
      expect(c.address!.postalCode === null || /^\d{8}$/.test(c.address!.postalCode)).toBe(true);
      expect(c.address!.street).toMatch(/^[A-ZÀ-Ú]/); // tipo+logradouro em caixa de título
    }
    // tudo em candidato é categoria do piloto
    expect(result.candidates.every((c) => c.categorySlug.length > 0)).toBe(true);
  });

  it('relatório: contadores consistentes, checksums das entradas e amostra de 100', async () => {
    const { set, result } = await run(17, 3000);
    const r = result.report;
    expect(r.sample).toHaveLength(100);
    expect(r.inputs.every((i) => /^[0-9a-f]{64}$/.test(i.sha256) && i.bytes > 0)).toBe(true);
    expect(r.inputs.map((i) => i.name)).toEqual([
      'Estabelecimentos0',
      'Estabelecimentos1',
      'Empresas0',
      'Simples0',
    ]);
    expect(r.inputs[0]!.rows + r.inputs[1]!.rows).toBe(r.counters.estabelecimentos_lidos);
    const linhas = set.estabelecimentos.reduce(
      (n, b) => n + b.toString('latin1').split('\n').filter(Boolean).length,
      0,
    );
    expect(r.counters.estabelecimentos_lidos).toBe(linhas);
    expect(r.totals.candidates).toBe(result.candidates.length);
    // a amostra expõe CNPJ MASCARADO
    expect(r.sample.every((s) => s.cnpjMasked.startsWith('**.***.***/'))).toBe(true);
  });

  it('streaming: 60 mil linhas em lotes pequenos sem carregar tudo (vazão registrada)', async () => {
    const set = generateSynthetic({
      seed: 99,
      count: 60_000,
      rfbMunicipalityCode: MUNICIPIO,
      uf: 'BA',
    });
    const chunked = (buffer: Buffer) => () =>
      (async function* () {
        for (let i = 0; i < buffer.length; i += 16 * 1024) yield buffer.subarray(i, i + 16 * 1024);
      })();
    const t0 = performance.now();
    const result = await runPipeline(
      {
        estabelecimentos: set.estabelecimentos.map(chunked),
        empresas: set.empresas.map(chunked),
        simples: set.simples.map(chunked),
      },
      { ...config, suppressedCnpjs: set.suppressed },
    );
    const seconds = (performance.now() - t0) / 1000;
    const rate = result.report.counters.estabelecimentos_lidos! / seconds;
    console.log(
      `[etl] ${result.report.counters.estabelecimentos_lidos} linhas em ${seconds.toFixed(1)} s (${Math.round(rate)} linhas/s)`,
    );
    expect(result.report.counters.estabelecimentos_lidos).toBeGreaterThan(59_000);
    expect(rate).toBeGreaterThan(2000);
  }, 120_000);
});
