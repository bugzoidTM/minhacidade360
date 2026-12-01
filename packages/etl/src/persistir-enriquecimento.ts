/**
 * Grava as SUGESTÕES do enriquecimento (0023 `mc.business_enrichment`) como `mc_worker`. Troca o conjunto inteiro da
 * cidade numa transação só (as sugestões são recalculáveis: valem as da carga mais recente). Nunca muda o cadastro
 * nem publica: candidato que já foi ao ar, foi arquivado ou não existe na cidade fica de fora (o RLS também barra).
 */
import { runInSession, type SqlExecutor } from '@mc360/db';
import type { Enriquecimento } from './enriquecer';

export interface RelatorioDeGravacao {
  recebidos: number;
  gravados: number;
  /** CNPJ sem candidato fora do ar nesta cidade (publicado, arquivado ou nunca gravado). */
  semCandidato: number;
  naLista: number;
  comLocal: number;
  verificados: number;
}

const LOTE = 200;

export async function persistirEnriquecimento(
  db: SqlExecutor,
  o: { ibge: string; versao: string; itens: readonly Enriquecimento[] },
): Promise<RelatorioDeGravacao> {
  return runInSession(
    db,
    { role: 'mc_worker' },
    async (tx) => {
      const cidade = await tx.query<{ id: string }>(
        `SELECT id FROM mc.cities WHERE ibge_code = $1`,
        [o.ibge],
      );
      const cityId = cidade.rows[0]?.id;
      if (!cityId) throw new Error('Cidade não encontrada (confira --cidade, código IBGE).');
      const ids = new Map<string, string>();
      for (let i = 0; i < o.itens.length; i += 1000) {
        const r = await tx.query<{ id: string; cnpj: string }>(
          `SELECT id, cnpj FROM mc.businesses
            WHERE city_id = $1 AND cnpj = ANY($2::text[]) AND status IN ('importado', 'em_revisao')`,
          [cityId, o.itens.slice(i, i + 1000).map((x) => x.cnpj)],
        );
        for (const row of r.rows) ids.set(row.cnpj, row.id);
      }
      await tx.query(`DELETE FROM mc.business_enrichment WHERE city_id = $1`, [cityId]);
      const rel: RelatorioDeGravacao = {
        recebidos: o.itens.length,
        gravados: 0,
        semCandidato: 0,
        naLista: 0,
        comLocal: 0,
        verificados: 0,
      };
      const linhas = o.itens.filter((x) => {
        if (ids.has(x.cnpj)) return true;
        rel.semCandidato += 1;
        return false;
      });
      for (let i = 0; i < linhas.length; i += LOTE) {
        for (const x of linhas.slice(i, i + LOTE)) {
          const g = x.local;
          await tx.query(
            `INSERT INTO mc.business_enrichment (
               business_id, city_id, source_version, cnae, public_service, public_service_reason, priority,
               priority_reasons, signals, shortlist_rank, name_suggestion, category_suggestion, street_suggestion,
               neighborhood_suggestion, geo, geo_level, geo_confidence, geo_radius_m, geo_method, geo_source,
               official_source, official_ref)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                     CASE WHEN $15::float8 IS NULL THEN NULL
                          ELSE ST_SetSRID(ST_MakePoint($16::float8, $15::float8), 4326)::geography END,
                     $17, $18, $19, $20, $21, $22, $23)`,
            [
              ids.get(x.cnpj),
              cityId,
              o.versao,
              x.cnae.replace(/\D/g, ''),
              x.atendimento,
              x.atendimentoMotivo,
              x.prioridade,
              x.motivos,
              x.sinais,
              x.lista,
              x.nomeSugerido,
              x.categoriaSugerida,
              x.logradouroSugerido,
              x.bairroSugerido,
              g?.lat ?? null,
              g?.lng ?? null,
              g?.nivel ?? null,
              g?.confianca ?? null,
              g ? g.raioM : null,
              g?.metodo ?? null,
              g?.fonte ?? null,
              x.verificacao?.fonte ?? null,
              x.verificacao?.ref ?? null,
            ],
          );
          // Termos de atividade (0024): índice da busca, derivado do CNAE público. Não aparece ao visitante e
          // não muda nada do que a moderação decide; o RLS só deixa o worker mexer em candidato fora do ar.
          await tx.query(
            `UPDATE mc.businesses SET activity_terms = $2
              WHERE id = $1 AND activity_terms IS DISTINCT FROM $2`,
            [ids.get(x.cnpj), x.termos],
          );
          rel.gravados += 1;
          if (x.lista !== null) rel.naLista += 1;
          if (g) rel.comLocal += 1;
          if (x.verificacao) rel.verificados += 1;
        }
      }
      return rel;
    },
    { commit: true },
  );
}
