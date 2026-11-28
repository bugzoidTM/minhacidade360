-- 0007 — Autorização no banco: funções de decisão + RLS em TODAS as tabelas do schema mc.
--
-- Modelo: a API autentica e então, dentro da transação, executa
--     SET LOCAL ROLE mc_app;
--     SELECT set_config('mc.user_id', '<uuid>', true), set_config('mc.mfa', 'on', true);
-- O banco NÃO confia em papéis informados pelo cliente: lê os vínculos (memberships) por conta
-- própria. Sem mc.user_id a sessão é anônima e só enxerga o que é público.
-- Esta lógica espelha packages/domain/src/rbac.ts (há teste de paridade).

CREATE FUNCTION mc.role_permissions(p_role mc.membership_role, p_granted text[])
RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_role
    WHEN 'proprietario' THEN
      ARRAY['business.read_private', 'business.edit_profile', 'billing.read', 'metrics.read_own']
    WHEN 'colaborador_empresa' THEN p_granted
    WHEN 'moderador' THEN
      ARRAY['business.read_private', 'business.moderate', 'claim.decide', 'correction.decide']
    WHEN 'financeiro' THEN ARRAY['billing.read', 'billing.manage']
    WHEN 'administrador' THEN
      ARRAY['business.read_private', 'business.moderate', 'claim.decide', 'correction.decide',
            'import.run', 'city.manage', 'role.manage', 'audit.read']
    WHEN 'agente' THEN p_granted
    WHEN 'operador_regional' THEN
      ARRAY['business.read_private', 'business.moderate', 'claim.decide', 'correction.decide',
            'metrics.read_own']
  END
$$;

-- Decisão central: o usuário da sessão tem a permissão nesta cidade (e empresa)?
CREATE FUNCTION mc.can(p_perm text, p_city uuid, p_business uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM mc.memberships m
    JOIN mc.users u ON u.id = m.user_id
    WHERE m.user_id = mc.current_user_id()
      AND m.status = 'ativo'
      AND u.status = 'ativo'
      AND p_perm = ANY (mc.role_permissions(m.role, m.permissions))
      AND CASE
            WHEN m.business_id IS NOT NULL THEN m.business_id = p_business AND m.city_id = p_city
            ELSE m.city_id IS NULL OR m.city_id = p_city
          END
      AND (m.role NOT IN ('administrador', 'financeiro') OR mc.mfa_ok())
  )
$$;

-- Tem a permissão em ALGUMA cidade (ex.: registrar supressão por CNPJ, que não tem cidade).
CREATE FUNCTION mc.can_anywhere(p_perm text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM mc.memberships m
    JOIN mc.users u ON u.id = m.user_id
    WHERE m.user_id = mc.current_user_id()
      AND m.status = 'ativo'
      AND u.status = 'ativo'
      AND m.business_id IS NULL
      AND p_perm = ANY (mc.role_permissions(m.role, m.permissions))
      AND (m.role NOT IN ('administrador', 'financeiro') OR mc.mfa_ok())
  )
$$;

CREATE FUNCTION mc.is_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT mc.can('role.manage', NULL)
$$;

CREATE FUNCTION mc.city_is_public(p_city uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM mc.cities c WHERE c.id = p_city AND c.status = 'publica' AND NOT c.is_test)
$$;

CREATE FUNCTION mc.business_is_public(p_business uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id
    WHERE b.id = p_business AND b.status = 'publicado' AND c.status = 'publica' AND NOT c.is_test
  )
$$;

-- O worker (importação) só mexe em cadastro ainda não publicado.
CREATE FUNCTION mc.business_is_importable(p_business uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM mc.businesses b WHERE b.id = p_business AND b.status IN ('importado', 'em_revisao')
  )
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOREACH fn IN ARRAY ARRAY[
    'mc.can(text, uuid, uuid)', 'mc.can_anywhere(text)', 'mc.is_admin()', 'mc.city_is_public(uuid)',
    'mc.business_is_public(uuid)', 'mc.business_is_importable(uuid)',
    'mc.current_user_id()', 'mc.mfa_ok()', 'mc.role_permissions(mc.membership_role, text[])'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO mc_app, mc_worker', fn);
  END LOOP;
END
$$;

-- Quem não é moderação não altera status, reivindicação, CNPJ, cidade, origem nem slug (URL estável; mudança
-- sensível). Renomear a empresa (name) é permitido hoje; passará por moderação na F1-06/F2-03.
CREATE FUNCTION mc.businesses_restricted_columns_guard() RETURNS trigger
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

CREATE TRIGGER businesses_restricted_columns BEFORE UPDATE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.businesses_restricted_columns_guard();

-- ---------------------------------------------------------------------------------------------
-- RLS: habilitada em TODAS as tabelas. Sem política que case = negado.
-- ---------------------------------------------------------------------------------------------
ALTER TABLE mc.cities               ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.categories           ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.category_cnae        ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.users                ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.memberships          ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.audit_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.businesses           ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.business_categories  ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.business_locations   ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.business_contacts    ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.business_hours       ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.source_records       ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.field_provenance     ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.suppressions         ENABLE ROW LEVEL SECURITY;

-- cities --------------------------------------------------------------------------------------
CREATE POLICY cities_public_read ON mc.cities FOR SELECT TO mc_app
  USING (status = 'publica' AND NOT is_test);
CREATE POLICY cities_staff_read ON mc.cities FOR SELECT TO mc_app
  USING (mc.can('business.read_private', id) OR mc.can('billing.read', id));
CREATE POLICY cities_admin_write ON mc.cities FOR ALL TO mc_app
  USING (mc.can('city.manage', id)) WITH CHECK (mc.can('city.manage', id));
CREATE POLICY cities_worker_read ON mc.cities FOR SELECT TO mc_worker USING (true);

-- categories / category_cnae ----------------------------------------------------------------
CREATE POLICY categories_read ON mc.categories FOR SELECT TO mc_app, mc_worker USING (true);
CREATE POLICY categories_admin_write ON mc.categories FOR ALL TO mc_app
  USING (mc.is_admin()) WITH CHECK (mc.is_admin());
CREATE POLICY category_cnae_read ON mc.category_cnae FOR SELECT TO mc_app, mc_worker USING (true);
CREATE POLICY category_cnae_admin_write ON mc.category_cnae FOR ALL TO mc_app
  USING (mc.is_admin()) WITH CHECK (mc.is_admin());

-- users / memberships -----------------------------------------------------------------------
CREATE POLICY users_self_or_admin_read ON mc.users FOR SELECT TO mc_app
  USING (id = mc.current_user_id() OR mc.is_admin());
CREATE POLICY users_admin_write ON mc.users FOR ALL TO mc_app
  USING (mc.is_admin()) WITH CHECK (mc.is_admin());
CREATE POLICY memberships_self_or_admin_read ON mc.memberships FOR SELECT TO mc_app
  USING (user_id = mc.current_user_id() OR mc.is_admin());
CREATE POLICY memberships_admin_write ON mc.memberships FOR ALL TO mc_app
  USING (mc.is_admin()) WITH CHECK (mc.is_admin());

-- audit_logs: leitura só de quem tem audit.read; a escrita é feita só por gatilhos definer ------
CREATE POLICY audit_logs_read ON mc.audit_logs FOR SELECT TO mc_app
  USING (mc.can('audit.read', city_id));

-- businesses ----------------------------------------------------------------------------------
CREATE POLICY businesses_public_read ON mc.businesses FOR SELECT TO mc_app
  USING (status = 'publicado' AND mc.city_is_public(city_id));
CREATE POLICY businesses_private_read ON mc.businesses FOR SELECT TO mc_app
  USING (mc.can('business.read_private', city_id, id));
CREATE POLICY businesses_moderation_insert ON mc.businesses FOR INSERT TO mc_app
  WITH CHECK (mc.can('business.moderate', city_id));
CREATE POLICY businesses_update ON mc.businesses FOR UPDATE TO mc_app
  USING (mc.can('business.moderate', city_id, id) OR mc.can('business.edit_profile', city_id, id))
  WITH CHECK (mc.can('business.moderate', city_id, id) OR mc.can('business.edit_profile', city_id, id));
CREATE POLICY businesses_admin_delete ON mc.businesses FOR DELETE TO mc_app USING (mc.is_admin());
CREATE POLICY businesses_worker_read ON mc.businesses FOR SELECT TO mc_worker USING (true);
CREATE POLICY businesses_worker_insert ON mc.businesses FOR INSERT TO mc_worker
  WITH CHECK (status IN ('importado', 'em_revisao'));
CREATE POLICY businesses_worker_update ON mc.businesses FOR UPDATE TO mc_worker
  USING (status IN ('importado', 'em_revisao')) WITH CHECK (status IN ('importado', 'em_revisao'));

-- filhos da empresa -------------------------------------------------------------------------------
CREATE POLICY business_locations_public_read ON mc.business_locations FOR SELECT TO mc_app
  USING (visibility = 'publica' AND mc.business_is_public(business_id));
CREATE POLICY business_locations_private_read ON mc.business_locations FOR SELECT TO mc_app
  USING (mc.can('business.read_private', city_id, business_id));
CREATE POLICY business_locations_write ON mc.business_locations FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));
CREATE POLICY business_locations_worker_read ON mc.business_locations FOR SELECT TO mc_worker USING (true);
CREATE POLICY business_locations_worker_insert ON mc.business_locations FOR INSERT TO mc_worker
  WITH CHECK (mc.business_is_importable(business_id));
CREATE POLICY business_locations_worker_update ON mc.business_locations FOR UPDATE TO mc_worker
  USING (mc.business_is_importable(business_id)) WITH CHECK (mc.business_is_importable(business_id));

CREATE POLICY business_contacts_public_read ON mc.business_contacts FOR SELECT TO mc_app
  USING (visibility = 'publica' AND mc.business_is_public(business_id));
CREATE POLICY business_contacts_private_read ON mc.business_contacts FOR SELECT TO mc_app
  USING (mc.can('business.read_private', city_id, business_id));
CREATE POLICY business_contacts_write ON mc.business_contacts FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));
CREATE POLICY business_contacts_worker_read ON mc.business_contacts FOR SELECT TO mc_worker USING (true);
CREATE POLICY business_contacts_worker_insert ON mc.business_contacts FOR INSERT TO mc_worker
  WITH CHECK (mc.business_is_importable(business_id) AND visibility = 'privada');
CREATE POLICY business_contacts_worker_update ON mc.business_contacts FOR UPDATE TO mc_worker
  USING (mc.business_is_importable(business_id))
  WITH CHECK (mc.business_is_importable(business_id) AND visibility = 'privada');

CREATE POLICY business_hours_public_read ON mc.business_hours FOR SELECT TO mc_app
  USING (mc.business_is_public(business_id));
CREATE POLICY business_hours_private_read ON mc.business_hours FOR SELECT TO mc_app
  USING (mc.can('business.read_private', city_id, business_id));
CREATE POLICY business_hours_write ON mc.business_hours FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));
CREATE POLICY business_hours_worker_read ON mc.business_hours FOR SELECT TO mc_worker USING (true);
CREATE POLICY business_hours_worker_insert ON mc.business_hours FOR INSERT TO mc_worker
  WITH CHECK (mc.business_is_importable(business_id));
CREATE POLICY business_hours_worker_update ON mc.business_hours FOR UPDATE TO mc_worker
  USING (mc.business_is_importable(business_id)) WITH CHECK (mc.business_is_importable(business_id));

CREATE POLICY business_categories_public_read ON mc.business_categories FOR SELECT TO mc_app
  USING (mc.business_is_public(business_id));
CREATE POLICY business_categories_private_read ON mc.business_categories FOR SELECT TO mc_app
  USING (mc.can('business.read_private', city_id, business_id));
CREATE POLICY business_categories_write ON mc.business_categories FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id) OR mc.can('business.edit_profile', city_id, business_id));
CREATE POLICY business_categories_worker_read ON mc.business_categories FOR SELECT TO mc_worker USING (true);
CREATE POLICY business_categories_worker_insert ON mc.business_categories FOR INSERT TO mc_worker
  WITH CHECK (mc.business_is_importable(business_id));
CREATE POLICY business_categories_worker_update ON mc.business_categories FOR UPDATE TO mc_worker
  USING (mc.business_is_importable(business_id)) WITH CHECK (mc.business_is_importable(business_id));

-- ingestão ------------------------------------------------------------------------------------
CREATE POLICY source_records_worker_all ON mc.source_records FOR ALL TO mc_worker
  USING (true) WITH CHECK (true);
CREATE POLICY field_provenance_staff_read ON mc.field_provenance FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));
CREATE POLICY field_provenance_worker_read ON mc.field_provenance FOR SELECT TO mc_worker USING (true);
CREATE POLICY field_provenance_worker_write ON mc.field_provenance FOR INSERT TO mc_worker
  WITH CHECK (mc.business_is_importable(business_id));
CREATE POLICY field_provenance_worker_update ON mc.field_provenance FOR UPDATE TO mc_worker
  USING (mc.business_is_importable(business_id)) WITH CHECK (mc.business_is_importable(business_id));
CREATE POLICY suppressions_staff_read ON mc.suppressions FOR SELECT TO mc_app
  USING (mc.can_anywhere('business.moderate'));
CREATE POLICY suppressions_staff_insert ON mc.suppressions FOR INSERT TO mc_app
  WITH CHECK (mc.can_anywhere('business.moderate'));
CREATE POLICY suppressions_worker_read ON mc.suppressions FOR SELECT TO mc_worker USING (true);
