-- Desfaz 0026. Nenhuma outra view depende de v_public_businesses, então ela é recriada no formato da 0024 (sem as
-- colunas novas) — assim a volta da 0024 continua possível. A conferência sai da tabela; para refazer, reaplicar a 0026
-- e chamar mc.business_official_apply nas empresas aprovadas (a sugestão oficial continua em mc.business_enrichment).
DROP FUNCTION mc.business_official_apply(uuid);

DROP VIEW mc.v_public_businesses;
CREATE VIEW mc.v_public_businesses WITH (security_invoker = false) AS
SELECT b.id, b.city_id, b.slug, b.name, b.name_fold, b.description, b.claim_status, b.source,
       b.source_updated_at, b.updated_at, b.published_at, b.activity_terms_fold
  FROM mc.businesses b
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE b.status = 'publicado';
REVOKE ALL ON mc.v_public_businesses FROM PUBLIC;
GRANT SELECT ON mc.v_public_businesses TO mc_app;

CREATE OR REPLACE FUNCTION mc.businesses_restricted_columns_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = current_user)
     AND pg_has_role(current_user, 'mc_app', 'USAGE')
     AND NOT mc.can('business.moderate', OLD.city_id, OLD.id) THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.claim_status IS DISTINCT FROM OLD.claim_status
       OR NEW.cnpj IS DISTINCT FROM OLD.cnpj
       OR NEW.city_id IS DISTINCT FROM OLD.city_id
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.published_at IS DISTINCT FROM OLD.published_at
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.import_flags IS DISTINCT FROM OLD.import_flags
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
      RAISE EXCEPTION 'campo restrito à moderação' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE mc.businesses DROP CONSTRAINT businesses_oficial_completo;
ALTER TABLE mc.businesses DROP COLUMN official_checked_at;
ALTER TABLE mc.businesses DROP COLUMN official_source;
