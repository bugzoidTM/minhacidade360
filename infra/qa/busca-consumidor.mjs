#!/usr/bin/env node
/**
 * Relevância da busca sobre os CANDIDATOS de uma cidade (missão de lançamento, Etapa 2 — 50 consultas de consumidor).
 *
 *   node infra/qa/busca-consumidor.mjs sql  <consultas.json> <slug-da-cidade>   > busca.sql
 *   (na VPS) docker exec -i <db> psql -U postgres -d mc360 -A -F '|' -t -q -f - < busca.sql > busca.txt
 *   node infra/qa/busca-consumidor.mjs medir <consultas.json> busca.txt            > metricas.json
 *
 * A consulta repete a pontuação da busca pública (apps/api/src/directory/repository.ts: HITS, limiar 0,45, nota da
 * categoria × 0,85, desempate pelo nome) em TRÊS universos: todos os candidatos fora do ar, só a lista curta (o que
 * iria ao ar primeiro) e os APROVADOS pela moderação (missão F1C: a auditoria final roda sobre o que foi aprovado de
 * fato — antes de abrir, aprovado continua fora do ar; depois, inclui o que está no ar). Roda numa transação SÓ DE
 * LEITURA. A saída das linhas
 * traz nomes de empresas: fica na VPS; as métricas, não.
 */
import { readFileSync } from 'node:fs';

const [, , modo, arquivo, extra] = process.argv;
const { consultas } = JSON.parse(readFileSync(arquivo, 'utf8'));
const MIN_SCORE = 0.45;
const sqlText = (s) => `'${String(s).replace(/'/g, "''")}'`;

if (modo === 'sql') {
  const cidade = extra;
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(cidade ?? '')) throw new Error('slug da cidade inválido');
  const FORA_DO_AR = `b.status IN ('importado', 'em_revisao')`;
  const APROVADOS = `b.approved_at IS NOT NULL AND b.status IN ('em_revisao', 'publicado')`;
  const valores = consultas.map((c) => `(${c.id}, ${sqlText(c.q)})`).join(',\n  ');
  const bloco = (universo, filtro) => `
SELECT ${sqlText(universo)}, x.id, r.rank, coalesce(r.cnae, ''), r.nome, r.score, coalesce(r.cat, '')
  FROM (VALUES
  ${valores}) AS x(id, q)
  CROSS JOIN LATERAL (
    WITH p AS (SELECT mc.fold(x.q) AS q),
    u AS (SELECT b.id, b.name_fold, b.activity_terms_fold, e.cnae FROM mc.businesses b
            JOIN mc.cities ci ON ci.id = b.city_id AND ci.slug = ${sqlText(cidade)}
            LEFT JOIN mc.business_enrichment e ON e.business_id = b.id
           WHERE ${filtro}),
    cat_hit AS (SELECT id, s FROM (
        SELECT c.id, (GREATEST(word_similarity(p.q, mc.fold(c.name)),
                 COALESCE((SELECT max(word_similarity(p.q, mc.fold(t))) FROM unnest(c.search_terms) t), 0)) * 0.85)::real AS s
          FROM mc.categories c, p WHERE c.status = 'ativa') z WHERE s >= ${MIN_SCORE}),
    name_hit AS (SELECT u.id, GREATEST(word_similarity(p.q, u.name_fold), similarity(p.q, u.name_fold))::real AS s
                   FROM p, u WHERE p.q <% u.name_fold),
    terms_hit AS (SELECT u.id, (word_similarity(p.q, u.activity_terms_fold) * 0.92)::real AS s
                    FROM p, u WHERE u.activity_terms_fold IS NOT NULL AND p.q <% u.activity_terms_fold
                     AND word_similarity(p.q, u.activity_terms_fold) >= 0.6),
    hood_hit AS (SELECT l.business_id AS id, (word_similarity(p.q, l.neighborhood_fold) * 0.5)::real AS s
                   FROM p, mc.business_locations l JOIN u ON u.id = l.business_id
                  WHERE l.neighborhood IS NOT NULL AND p.q <% l.neighborhood_fold),
    hits AS (SELECT id, max(s)::real AS s FROM (
        SELECT id, s FROM name_hit UNION ALL SELECT id, s FROM terms_hit UNION ALL SELECT id, s FROM hood_hit
        UNION ALL SELECT bc.business_id, ch.s FROM mc.business_categories bc
                    JOIN cat_hit ch ON ch.id = bc.category_id JOIN u ON u.id = bc.business_id WHERE bc.is_primary
      ) w GROUP BY id)
    SELECT row_number() OVER (ORDER BY h.s DESC, u.name_fold, u.id) AS rank, u.cnae, u.name_fold AS nome,
           round(h.s::numeric, 3) AS score,
           (SELECT c.slug FROM mc.business_categories bc JOIN mc.categories c ON c.id = bc.category_id
             WHERE bc.business_id = u.id AND bc.is_primary) AS cat
      FROM hits h JOIN u ON u.id = h.id
     ORDER BY h.s DESC, u.name_fold, u.id
     LIMIT 5
  ) r;`;
  // Disponíveis: quantos relevantes existem em cada universo (para saber se o erro é da busca ou do catálogo).
  const universo = (nome, filtro) => `
SELECT 'u_${nome}', 0, 0, coalesce(e.cnae, ''), b.name_fold, 0, ''
  FROM mc.businesses b JOIN mc.cities ci ON ci.id = b.city_id AND ci.slug = ${sqlText(cidade)}
  LEFT JOIN mc.business_enrichment e ON e.business_id = b.id
 WHERE ${filtro};`;
  process.stdout.write(
    [
      'BEGIN TRANSACTION READ ONLY;',
      `SET LOCAL pg_trgm.word_similarity_threshold = ${MIN_SCORE};`,
      bloco('todos', FORA_DO_AR),
      bloco('lista', `${FORA_DO_AR} AND e.shortlist_rank IS NOT NULL`),
      bloco('aprovados', APROVADOS),
      universo('todos', FORA_DO_AR),
      universo('lista', `${FORA_DO_AR} AND e.shortlist_rank IS NOT NULL`),
      universo('aprovados', APROVADOS),
      'ROLLBACK;',
      '',
    ].join('\n'),
  );
} else if (modo === 'medir') {
  const linhas = readFileSync(extra, 'utf8')
    .split('\n')
    .filter((l) => l.includes('|'))
    .map((l) => {
      const [u, id, rank, cnae, nome, score, cat] = l.split('|');
      return { u, id: Number(id), rank: Number(rank), cnae, nome, score: Number(score), cat };
    });
  const relevante = (c, r) =>
    (c.cnae ?? []).some((p) => r.cnae.startsWith(p)) ||
    (c.nome ? new RegExp(c.nome).test(r.nome) : false);
  const resultado = {};
  for (const u of ['lista', 'todos', 'aprovados']) {
    const universo = linhas.filter((l) => l.u === `u_${u}`);
    const porConsulta = [];
    for (const c of consultas) {
      const top = linhas.filter((l) => l.u === u && l.id === c.id).sort((a, b) => a.rank - b.rank);
      if (c.fora) {
        porConsulta.push({ id: c.id, q: c.q, fora: true, devolvidos: top.length });
        continue;
      }
      const rel = top.map((r) => relevante(c, r));
      const primeiro = rel.indexOf(true);
      porConsulta.push({
        id: c.id,
        q: c.q,
        disponiveis: universo.filter((r) => relevante(c, r)).length,
        devolvidos: top.length,
        relevantesNoTop5: rel.filter(Boolean).length,
        p5: rel.filter(Boolean).length / 5,
        rr: primeiro === -1 ? 0 : 1 / (primeiro + 1),
      });
    }
    const dentro = porConsulta.filter((x) => !x.fora);
    const comCatalogo = dentro.filter((x) => x.disponiveis > 0);
    const media = (v) =>
      Math.round((v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)) * 1000) / 1000;
    resultado[u] = {
      universo: universo.length,
      consultas: dentro.length,
      semCatalogo: dentro.filter((x) => x.disponiveis === 0).map((x) => x.q),
      // P@5 justo: o máximo possível quando há menos de 5 relevantes no catálogo.
      p5: media(comCatalogo.map((x) => x.p5)),
      p5Possivel: media(comCatalogo.map((x) => Math.min(5, x.disponiveis) / 5)),
      sucessoNoTop5: comCatalogo.filter((x) => x.relevantesNoTop5 > 0).length,
      mrr: media(comCatalogo.map((x) => x.rr)),
      foraDoEscopo: porConsulta
        .filter((x) => x.fora)
        .map((x) => ({ q: x.q, devolvidos: x.devolvidos })),
      porConsulta,
    };
  }
  process.stdout.write(JSON.stringify(resultado, null, 2) + '\n');
} else {
  throw new Error('uso: busca-consumidor.mjs <sql|medir> <consultas.json> <cidade|busca.txt>');
}
