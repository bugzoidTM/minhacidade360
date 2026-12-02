#!/usr/bin/env node
/**
 * Amostra de auditoria do enriquecimento (missão de lançamento, Etapa 2 — "auditar 100 registros").
 *
 *   node infra/qa/amostra-auditoria.mjs <enriquecimento.ndjson> [n=100] [semente=2026-12] [aprovados.txt]
 *
 * Amostra estável: ordena a LISTA CURTA pelo hash (semente + CNPJ) e pega os N primeiros — sem escolher a dedo.
 * Com `aprovados.txt` (um CNPJ por linha, exportado do banco: `SELECT cnpj FROM mc.businesses WHERE approved_at IS
 * NOT NULL AND city_id = ...`), a amostra sai dos APROVADOS pela moderação — a auditoria final da missão F1C.
 * Imprime uma linha por registro para a pessoa auditora conferir nome, categoria, atendimento e local. Contém nomes
 * de empresas: roda na VPS, a saída não vai para o Git (o relatório leva só as contagens da auditoria).
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const [, , arquivo, nArg, semente = '2026-12', aprovadosArq] = process.argv;
const n = Number(nArg ?? 100);
const aprovados = aprovadosArq
  ? new Set(
      readFileSync(aprovadosArq, 'utf8')
        .split('\n')
        .map((l) => l.replace(/[^0-9A-Za-z]/g, ''))
        .filter(Boolean),
    )
  : null;
const itens = readFileSync(arquivo, 'utf8')
  .trim()
  .split('\n')
  .map((l) => JSON.parse(l))
  .filter((i) => (aprovados ? aprovados.has(i.cnpj) : i.lista !== null));
if (aprovados) console.error(`aprovados: ${aprovados.size}; com enriquecimento: ${itens.length}`);
const hash = (s) => createHash('sha256').update(s).digest('hex');
const amostra = itens
  .map((i) => ({ i, h: hash(`${semente}:${i.cnpj}`) }))
  .sort((a, b) => a.h.localeCompare(b.h))
  .slice(0, n)
  .map((x) => x.i);
amostra.forEach((i, k) => {
  const local = i.local
    ? `${i.local.nivel}/${i.local.confianca}/${i.local.raioM}m/${i.local.metodo}`
    : 'sem local';
  console.log(
    [
      String(k + 1).padStart(3, '0'),
      `#${i.lista}`,
      i.prioridade,
      i.categoria,
      i.cnae,
      i.atendimento,
      i.nome + (i.nomeSugerido ? ` => ${i.nomeSugerido}` : ''),
      i.categoriaSugerida ? `cat=>${i.categoriaSugerida}` : '',
      i.sinais.join(','),
      local,
      i.verificacao ? `${i.verificacao.fonte}` : '',
    ].join(' | '),
  );
});
