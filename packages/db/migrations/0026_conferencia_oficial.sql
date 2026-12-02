-- 0026 — Conferência em fonte oficial com STATUS DISTINTO no perfil público (gate de qualidade da Fase 1A: "100
-- verificados por fonte confiável ou comerciante com status distinto"; missão de lançamento F1C).
--
-- O enriquecimento (0023) só SUGERE "mesmo CNPJ, cadastro ativo no CNES" para a moderação. Quando uma PESSOA aprova o
-- candidato, a API chama mc.business_official_apply na mesma transação: o fato é gravado na empresa com a data da
-- conferência e o perfil público mostra "Conferido no CNES (Ministério da Saúde)", com o crédito da fonte. É diferente
-- de "Perfil verificado" (reivindicado pelo dono, F1-05). Nada do CNES além do fato da conferência vai ao público.

ALTER TABLE mc.businesses
  ADD COLUMN official_source text CHECK (official_source IN ('cnes')),
  ADD COLUMN official_checked_at timestamptz,
  ADD CONSTRAINT businesses_oficial_completo CHECK ((official_source IS NULL) = (official_checked_at IS NULL));

-- Dono da empresa não escreve a conferência (só a moderação, pela função abaixo).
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
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
       OR NEW.official_source IS DISTINCT FROM OLD.official_source
       OR NEW.official_checked_at IS DISTINCT FROM OLD.official_checked_at THEN
      RAISE EXCEPTION 'campo restrito à moderação' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- A view pública ganha as colunas no FIM (CREATE OR REPLACE VIEW só acrescenta colunas no fim).
CREATE OR REPLACE VIEW mc.v_public_businesses WITH (security_invoker = false) AS
SELECT b.id, b.city_id, b.slug, b.name, b.name_fold, b.description, b.claim_status, b.source,
       b.source_updated_at, b.updated_at, b.published_at, b.activity_terms_fold,
       b.official_source, b.official_checked_at
  FROM mc.businesses b
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE b.status = 'publicado';

-- Grava a conferência oficial de uma empresa JÁ APROVADA a partir da sugestão do enriquecimento. Sem sugestão
-- oficial, não faz nada (devolve NULL). Uma linha na trilha de auditoria por empresa.
CREATE FUNCTION mc.business_official_apply(p_business uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor uuid := mc.current_user_id();
  b       mc.businesses%ROWTYPE;
  e       mc.business_enrichment%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'revisao:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'revisao:nao_encontrado'; END IF;
  IF NOT mc.can('business.moderate', b.city_id, b.id) THEN RAISE EXCEPTION 'revisao:sem_permissao'; END IF;
  IF b.approved_at IS NULL THEN RAISE EXCEPTION 'revisao:nao_aprovado'; END IF;
  SELECT * INTO e FROM mc.business_enrichment WHERE business_id = b.id;
  IF NOT FOUND OR e.official_source IS NULL THEN RETURN NULL; END IF;
  IF b.official_source IS NOT DISTINCT FROM e.official_source
     AND b.official_checked_at IS NOT DISTINCT FROM e.computed_at THEN
    RETURN e.official_source;
  END IF;
  UPDATE mc.businesses SET official_source = e.official_source, official_checked_at = e.computed_at WHERE id = b.id;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (v_actor, 'usuario', b.city_id, 'conferencia_oficial', 'businesses', b.id::text,
          jsonb_build_object('fonte', e.official_source, 'referencia', e.official_ref, 'conferido_em', e.computed_at));
  RETURN e.official_source;
END
$$;

REVOKE ALL ON FUNCTION mc.business_official_apply(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.business_official_apply(uuid) TO mc_app;
