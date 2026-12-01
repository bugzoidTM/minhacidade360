-- Desfaz 0024. A view não perde coluna sem DROP (que levaria junto as views que dependem dela): a coluna fica, vazia,
-- e os termos saem da tabela (são recalculáveis pelo `etl enriquecer --gravar`).
CREATE OR REPLACE VIEW mc.v_public_businesses WITH (security_invoker = false) AS
SELECT b.id, b.city_id, b.slug, b.name, b.name_fold, b.description, b.claim_status, b.source,
       b.source_updated_at, b.updated_at, b.published_at, NULL::text AS activity_terms_fold
  FROM mc.businesses b
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE b.status = 'publicado';
DROP INDEX mc.businesses_activity_terms_trgm_idx;
ALTER TABLE mc.businesses DROP COLUMN activity_terms_fold;
ALTER TABLE mc.businesses DROP COLUMN activity_terms;
