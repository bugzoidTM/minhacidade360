DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace
       AND p.proname IN ('candidate_list', 'candidate_counts', 'candidate_decide', 'duplicates_detect', 'duplicates_scan',
                         'duplicate_side', 'duplicate_list', 'duplicate_decide', 'business_core_update')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn);
  END LOOP;
END
$$;
DROP TABLE IF EXISTS mc.duplicate_suspects;
DROP VIEW IF EXISTS mc.v_public_redirects;
DROP TABLE IF EXISTS mc.business_redirects;

-- Histórico é append-only: as linhas com os tipos novos ficam; a regra antiga volta sem revalidar o passado.
ALTER TABLE mc.business_history
  DROP CONSTRAINT business_history_kind_check,
  ADD CONSTRAINT business_history_kind_check CHECK (kind IN ('edicao', 'suspensao', 'reabertura')) NOT VALID,
  DROP CONSTRAINT business_history_field_check,
  ADD CONSTRAINT business_history_field_check
    CHECK (field IS NULL OR field IN ('descricao', 'contatos', 'horarios')) NOT VALID;

DROP POLICY business_locations_write ON mc.business_locations;
CREATE POLICY business_locations_write ON mc.business_locations FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));
DROP POLICY business_categories_write ON mc.business_categories;
CREATE POLICY business_categories_write ON mc.business_categories FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));

CREATE OR REPLACE FUNCTION mc.businesses_restricted_columns_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  -- Só vale para o papel de runtime. Superusuário (que seria "membro" de todo papel) e o dono do
  -- esquema (migrações, seeds) não passam por aqui; o RLS também não os alcança.
  IF NOT (SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = current_user)
     AND pg_has_role(current_user, 'mc_app', 'USAGE')
     AND NOT mc.can('business.moderate', OLD.city_id, OLD.id) THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.claim_status IS DISTINCT FROM OLD.claim_status
       OR NEW.cnpj IS DISTINCT FROM OLD.cnpj
       OR NEW.city_id IS DISTINCT FROM OLD.city_id
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.published_at IS DISTINCT FROM OLD.published_at THEN
      RAISE EXCEPTION 'campo restrito à moderação' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

DROP INDEX IF EXISTS mc.businesses_review_queue_idx;
ALTER TABLE mc.businesses
  DROP COLUMN IF EXISTS approved_by,
  DROP COLUMN IF EXISTS approved_at,
  DROP COLUMN IF EXISTS import_flags;
