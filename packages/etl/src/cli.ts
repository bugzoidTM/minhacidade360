/**
 * CLI do ETL. `sintetico` e `run` só escrevem arquivos locais; `importar` grava no banco (F1-01).
 *
 *   importar --cidade 2931350 --sintetico --count 2000 --seed 1       (dados SINTÉTICOS; nunca em produção)
 *   importar --cidade 2931350 --municipio <codigo-RFB> --versao 2026-11 --est ... --emp ... --simples ...
 *            (carga REAL do CNPJ: bloqueada até MC_CNPJ_CARGA_REAL=autorizada — parecer jurídico + dono)
 *   Conexão: DATABASE_URL_WORKER (login de `mc_etl`, membro de `mc_worker`). Nunca imprime a URL.
 *
 *   tsx src/cli.ts sintetico --out .data/etl-sintetico --count 20000 --seed 1
 *   tsx src/cli.ts run --municipio <codigo-RFB> --versao 2026-11 --out .data/etl \
 *        --est Estabelecimentos0.zip ... --emp Empresas0.zip ... --simples Simples.zip
 *
 * Entradas: arquivo CSV ou .zip (lido em streaming por `tar -xOf`/`unzip -p`; nunca descompacta em disco).
 * Saída em --out: candidates.ndjson, quarantine.ndjson, report.json (+ amostra para auditoria).
 * A saída contém dados de empresas: mantenha em .data/ (ignorado pelo Git) e NUNCA publique em massa.
 */
import { spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createPgExecutor, runInSession } from '@mc360/db';
import pg from 'pg';
import {
  enriquecerCandidatos,
  LISTA_PADRAO,
  resumirEnriquecimento,
  resumoEmMarkdown,
} from './enriquecer';
import { carregarCnes } from './fonte-oficial';
import { carregarIndiceDoRecorte } from './geocodificador';
import { persistPipelineResult, type PersistSource } from './persist';
import { persistirEnriquecimento } from './persistir-enriquecimento';
import { runPipeline, type PipelineConfig } from './pipeline';
import { type ByteSource } from './rfb-parse';
import { bufferSource } from './rfb-parse';
import { generateSynthetic } from './synthetic';

function flagValues(args: string[], name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name) {
      for (let j = i + 1; j < args.length && !args[j]!.startsWith('--'); j++) values.push(args[j]!);
    }
  }
  return values;
}
const one = (args: string[], name: string, fallback?: string): string => {
  const v = flagValues(args, name)[0] ?? fallback;
  if (v === undefined) throw new Error(`Faltou ${name}`);
  return v;
};

/** Fonte de bytes para um arquivo; .zip é lido pelo extrator do sistema, sem shell e sem gravar em disco. */
export function fileSource(path: string): ByteSource {
  const absolute = resolve(path);
  if (!existsSync(absolute)) throw new Error(`Arquivo não encontrado: ${path}`);
  if (!/\.zip$/i.test(absolute)) return () => createReadStream(absolute);
  return () => {
    const [command, args] =
      process.platform === 'linux'
        ? (['unzip', ['-p', absolute]] as const)
        : (['tar', ['-xOf', absolute]] as const);
    const child = spawn(command, args, { stdio: ['ignore', 'pipe', 'inherit'], shell: false });
    child.on('error', (error) => child.stdout.destroy(error));
    return child.stdout;
  };
}

const ndjson = (rows: readonly unknown[]) =>
  rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');

async function importar(args: string[]): Promise<void> {
  const sintetico = args.includes('--sintetico');
  const env = process.env.MC_ENV ?? 'local';
  if (sintetico && env === 'production') {
    throw new Error('Dados sintéticos nunca entram no banco de produção.');
  }
  if (!sintetico && process.env.MC_CNPJ_CARGA_REAL !== 'autorizada') {
    throw new Error(
      'Carga real do CNPJ BLOQUEADA: depende do parecer jurídico sobre a licença dos dados e da ' +
        'autorização expressa do dono (docs/licenses/fontes-de-dados.md). Para testar, use --sintetico.',
    );
  }
  const url = process.env.DATABASE_URL_WORKER;
  if (!url) throw new Error('Defina DATABASE_URL_WORKER (login de mc_etl, membro de mc_worker).');
  const source: PersistSource = sintetico ? 'sintetico' : 'receita_federal';
  const rfbCode = one(args, '--municipio', '4321');

  const pool = new pg.Pool({ connectionString: url, max: 2 });
  const db = createPgExecutor(pool);
  try {
    const worker = { role: 'mc_worker' as const };
    const city = await runInSession(db, worker, async (tx) => {
      const found = await tx.query<{ id: string; is_test: boolean; status: string }>(
        `SELECT id, is_test, status::text FROM mc.cities WHERE ibge_code = $1`,
        [one(args, '--cidade')],
      );
      return found.rows[0];
    });
    if (!city)
      throw new Error('Cidade não encontrada (rode o seed e confira --cidade, código IBGE).');
    const suppressedRows = await runInSession(db, worker, (tx) =>
      tx.query<{ cnpj: string }>(`SELECT cnpj FROM mc.suppressions WHERE cnpj IS NOT NULL`),
    );
    const suppressed = new Set(suppressedRows.rows.map((r) => r.cnpj));

    let input;
    if (sintetico) {
      const set = generateSynthetic({
        seed: Number(one(args, '--seed', '1')),
        count: Number(one(args, '--count', '2000')),
        rfbMunicipalityCode: rfbCode,
        uf: 'BA',
      });
      for (const cnpj of set.suppressed) suppressed.add(cnpj);
      input = {
        estabelecimentos: set.estabelecimentos.map(bufferSource),
        empresas: set.empresas.map(bufferSource),
        simples: set.simples.map(bufferSource),
      };
    } else {
      input = {
        estabelecimentos: flagValues(args, '--est').map(fileSource),
        empresas: flagValues(args, '--emp').map(fileSource),
        simples: flagValues(args, '--simples').map(fileSource),
      };
    }
    const result = await runPipeline(input, {
      rfbMunicipalityCode: rfbCode,
      uf: one(args, '--uf', 'BA'),
      sourceVersion: sintetico ? 'sintetico' : one(args, '--versao'),
      collectedAt: new Date().toISOString(),
      license: sintetico
        ? 'sintético'
        : one(args, '--licenca', 'Receita Federal — dados abertos do CNPJ (ver docs/licenses)'),
      suppressedCnpjs: suppressed,
      encoding: one(args, '--encoding', 'latin1') === 'utf8' ? 'utf8' : 'latin1',
    });
    console.log(
      `[etl] job ${result.report.jobId}: ${result.candidates.length} candidatos, ${result.quarantine.length} em quarentena; gravando em lotes...`,
    );
    const report = await persistPipelineResult(db, result, {
      cityId: city.id,
      source,
      batchSize: Number(one(args, '--lote', '200')),
      onProgress: (done, total) => {
        if (done === total || done % 2000 === 0) console.log(`[etl] ${done}/${total}`);
      },
    });
    console.log(`[etl] concluído: ${JSON.stringify(report)}`);
  } finally {
    await pool.end();
  }
}

/**
 * Enriquecimento (Etapa 2): sugestões por candidato + lista curta + resumo só com contagens.
 *   enriquecer --municipio <RFB> --versao 2026-11 --est ... --emp ... --simples ... --tiles <recorte.pmtiles>
 *              --out <dir> [--hoje AAAA-MM-DD] [--lista 500] [--oficial-cnes <coleta-cnes.json>]
 *              [--gravar --cidade <IBGE>]   (grava as SUGESTÕES no banco; nada é publicado)
 * Os registros por empresa (enriquecimento.ndjson) contêm dados de empresas: ficam na VPS, fora do Git.
 */
async function enriquecer(
  args: string[],
  out: string,
  result: Awaited<ReturnType<typeof runPipeline>>,
  config: PipelineConfig,
): Promise<void> {
  const tiles = flagValues(args, '--tiles')[0];
  const indice = tiles ? await carregarIndiceDoRecorte(tiles) : null;
  if (indice) console.log(`[etl] recorte: ${JSON.stringify(indice.estatisticas())}`);
  const hoje = one(args, '--hoje', new Date().toISOString().slice(0, 10));
  const cnes = flagValues(args, '--oficial-cnes')[0];
  const oficiais = cnes ? carregarCnes(cnes) : undefined;
  if (oficiais) console.log(`[etl] CNES: ${oficiais.size} estabelecimentos ativos com CNPJ`);
  const itens = enriquecerCandidatos(result.candidates, {
    indice,
    oficiais,
    hoje,
    lista: { ...LISTA_PADRAO, total: Number(one(args, '--lista', String(LISTA_PADRAO.total))) },
  });
  const resumo = resumirEnriquecimento(itens);
  const dir = join(out, `enriquecimento-${result.report.jobId}`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'enriquecimento.ndjson'), ndjson(itens));
  writeFileSync(join(dir, 'resumo.json'), JSON.stringify(resumo, null, 2));
  writeFileSync(
    join(dir, 'resumo.md'),
    resumoEmMarkdown(resumo, `carga ${config.sourceVersion}, referência ${hoje}`),
  );
  console.log(
    `[etl] enriquecimento: ${resumo.total} candidatos, lista curta ${resumo.lista.total} em ${resumo.lista.categorias} categorias → ${dir}`,
  );
  if (!args.includes('--gravar')) return;
  const url = process.env.DATABASE_URL_WORKER;
  if (!url) throw new Error('Defina DATABASE_URL_WORKER (login de mc_etl, membro de mc_worker).');
  const pool = new pg.Pool({ connectionString: url, max: 2 });
  try {
    const gravados = await persistirEnriquecimento(createPgExecutor(pool), {
      ibge: one(args, '--cidade'),
      versao: config.sourceVersion,
      itens,
    });
    console.log(`[etl] sugestões gravadas: ${JSON.stringify(gravados)}`);
  } finally {
    await pool.end();
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'importar') return importar(args);
  const out = resolve(one(args, '--out', '.data/etl'));
  mkdirSync(out, { recursive: true });

  if (command === 'sintetico') {
    const municipio = one(args, '--municipio', '4321');
    const set = generateSynthetic({
      seed: Number(one(args, '--seed', '1')),
      count: Number(one(args, '--count', '20000')),
      rfbMunicipalityCode: municipio,
      uf: 'BA',
    });
    const config: PipelineConfig = {
      rfbMunicipalityCode: municipio,
      uf: 'BA',
      sourceVersion: 'sintetico',
      collectedAt: new Date().toISOString(),
      license: 'sintético',
      suppressedCnpjs: set.suppressed,
    };
    const result = await runPipeline(
      {
        estabelecimentos: set.estabelecimentos.map(bufferSource),
        empresas: set.empresas.map(bufferSource),
        simples: set.simples.map(bufferSource),
      },
      config,
    );
    writeFileSync(join(out, 'candidates.ndjson'), ndjson(result.candidates));
    writeFileSync(join(out, 'quarantine.ndjson'), ndjson(result.quarantine));
    writeFileSync(join(out, 'report.json'), JSON.stringify(result.report, null, 2));
    console.log(
      `[etl] sintético: ${result.report.totals.candidates} candidatos, ${result.report.totals.quarantine} em quarentena → ${out}`,
    );
    return;
  }

  if (command === 'run' || command === 'enriquecer') {
    const config: PipelineConfig = {
      rfbMunicipalityCode: one(args, '--municipio'),
      uf: one(args, '--uf', 'BA'),
      sourceVersion: one(args, '--versao'),
      collectedAt: new Date().toISOString(),
      license: one(
        args,
        '--licenca',
        'Receita Federal — dados abertos do CNPJ (termos a confirmar: docs/licenses/fontes-de-dados.md)',
      ),
      encoding: one(args, '--encoding', 'latin1') === 'utf8' ? 'utf8' : 'latin1',
    };
    const result = await runPipeline(
      {
        estabelecimentos: flagValues(args, '--est').map(fileSource),
        empresas: flagValues(args, '--emp').map(fileSource),
        simples: flagValues(args, '--simples').map(fileSource),
      },
      config,
    );
    if (command === 'enriquecer') return enriquecer(args, out, result, config);
    const dir = join(out, result.report.jobId);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'candidates.ndjson'), ndjson(result.candidates));
    writeFileSync(join(dir, 'quarantine.ndjson'), ndjson(result.quarantine));
    writeFileSync(join(dir, 'report.json'), JSON.stringify(result.report, null, 2));
    console.log(
      `[etl] job ${result.report.jobId}: ${result.report.totals.candidates} candidatos, ${result.report.totals.quarantine} em quarentena → ${dir}`,
    );
    return;
  }

  throw new Error('Uso: cli.ts <sintetico|run|importar> [opções] (veja o cabeçalho do arquivo)');
}

main().catch((error: unknown) => {
  console.error(`[etl] erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
