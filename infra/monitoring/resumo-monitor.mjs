#!/usr/bin/env node
/**
 * Resumo do monitoramento do staging (infra/monitoring/monitor-72h.sh): por coluna, mínimo, média, p95 e máximo; por
 * endereço, disponibilidade (% de respostas 200) e latência. Saída em Markdown, para o relatório de prontidão.
 *
 *   node resumo-monitor.mjs /root/mc360-monitor/AAAAMMDD-HHMM.csv
 */
import { readFileSync } from 'node:fs';

const arquivo = process.argv[2];
if (!arquivo) {
  console.error('uso: resumo-monitor.mjs <arquivo.csv>');
  process.exit(2);
}
const [cab, ...linhas] = readFileSync(arquivo, 'utf8').trim().split('\n');
const colunas = cab.split(',');
const dados = linhas.map((l) => l.split(','));
const col = (nome) => dados.map((d) => d[colunas.indexOf(nome)]);
const num = (nome) =>
  col(nome)
    .map(Number)
    .filter((n) => Number.isFinite(n));
const p = (xs, q) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : NaN;
};
const media = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f = (n) =>
  Number.isFinite(n) ? (Math.round(n * 10) / 10).toString().replace('.', ',') : '—';

const inicio = col('data')[0];
const fim = col('data').at(-1);
const horas = (new Date(fim) - new Date(inicio)) / 3.6e6;
console.log(`Período: ${inicio} → ${fim} (${f(horas)} h, ${dados.length} amostras)\n`);

console.log('| Medida | mín | média | p95 | máx |\n|---|---|---|---|---|');
for (const [nome, rotulo] of [
  ['cpu_ocupada_pct', 'CPU ocupada da VPS (%)'],
  ['steal_pct', 'CPU roubada pelo provedor, %steal'],
  ['carga_1m', 'Carga (1 min)'],
  ['mem_usada_mb', 'Memória usada (MB)'],
  ['mem_disponivel_mb', 'Memória disponível (MB)'],
  ['swap_usada_mb', 'Swap usada (MB)'],
  ['disco_usado_pct', 'Disco usado (%)'],
  ['mc360_mem_mb', 'Serviços mc360: memória (MB)'],
  ['mc360_cpu_pct', 'Serviços mc360: CPU (%)'],
]) {
  const xs = num(nome);
  console.log(
    `| ${rotulo} | ${f(Math.min(...xs))} | ${f(media(xs))} | ${f(p(xs, 0.95))} | ${f(Math.max(...xs))} |`,
  );
}

console.log('\n| Endereço | disponibilidade | latência média | p95 | máx |\n|---|---|---|---|---|');
for (const [ms, st, rotulo] of [
  ['home_ms', 'home_status', 'Página da cidade'],
  ['pins_ms', 'pins_status', 'API: pins do mapa'],
  ['explorar_ms', 'explorar_status', 'Explorer (/explorar)'],
]) {
  const status = col(st);
  const ok = status.filter((s) => s === '200').length;
  const xs = num(ms);
  console.log(
    `| ${rotulo} | ${f((100 * ok) / status.length)}% (${ok}/${status.length}) | ${f(media(xs))} ms | ${f(p(xs, 0.95))} ms | ${f(Math.max(...xs))} ms |`,
  );
}
const api = col('api_ready_status');
console.log(
  `\nAPI (/api/v1/version) respondendo 200: ${api.filter((s) => s === '200').length}/${api.length}`,
);
