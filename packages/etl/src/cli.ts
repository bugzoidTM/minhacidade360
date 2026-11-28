/**
 * CLI do ETL (somente local; NÃO importa para o banco — a persistência é a F1-01).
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

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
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

  if (command === 'run') {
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

  throw new Error('Uso: cli.ts <sintetico|run> [opções] (veja o cabeçalho do arquivo)');
}

main().catch((error: unknown) => {
  console.error(`[etl] erro: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
