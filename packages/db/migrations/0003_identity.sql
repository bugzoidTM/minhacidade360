-- 0003 — Identidade e RBAC: usuários e vínculos (memberships). Espelha packages/domain/src/rbac.ts.

CREATE TYPE mc.membership_role AS ENUM (
  'proprietario', 'colaborador_empresa', 'moderador', 'financeiro',
  'administrador', 'agente', 'operador_regional'
);
CREATE TYPE mc.membership_status AS ENUM ('ativo', 'suspenso', 'revogado');
CREATE TYPE mc.user_kind AS ENUM ('humano', 'servico');

CREATE TABLE mc.users (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Identificador do provedor de autenticação (ADR 0004): o domínio não depende do provedor.
  external_subject  text UNIQUE,
  email             text NOT NULL,
  display_name      text,
  kind              mc.user_kind NOT NULL DEFAULT 'humano',
  status            text NOT NULL DEFAULT 'ativo' CHECK (status IN ('ativo', 'suspenso', 'excluido')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_email_lowercase CHECK (email = lower(email)),
  CONSTRAINT users_email_format CHECK (email ~ '^[^@[:space:]]+@[^@[:space:]]+$')
);
CREATE UNIQUE INDEX users_email_key ON mc.users (email);
CREATE TRIGGER users_updated_at BEFORE UPDATE ON mc.users
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

CREATE TABLE mc.memberships (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  role         mc.membership_role NOT NULL,
  -- NULL = todas as cidades (somente equipe NUTEF: moderador, financeiro, administrador, agente).
  city_id      uuid REFERENCES mc.cities (id) ON DELETE RESTRICT,
  -- Preenchido somente nos papéis empresariais. A FK composta é criada em 0005.
  business_id  uuid,
  permissions  text[] NOT NULL DEFAULT '{}',
  status       mc.membership_status NOT NULL DEFAULT 'ativo',
  granted_by   uuid REFERENCES mc.users (id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT memberships_business_scope CHECK (
    (role IN ('proprietario', 'colaborador_empresa')) = (business_id IS NOT NULL)
  ),
  CONSTRAINT memberships_city_required CHECK (
    city_id IS NOT NULL OR role IN ('moderador', 'financeiro', 'administrador', 'agente')
  ),
  CONSTRAINT memberships_admin_global CHECK (role <> 'administrador' OR city_id IS NULL),
  CONSTRAINT memberships_permissions_known CHECK (permissions <@ ARRAY[
    'directory.read_public', 'correction.request', 'claim.request', 'business.read_private',
    'business.edit_profile', 'business.moderate', 'claim.decide', 'correction.decide',
    'import.run', 'billing.read', 'billing.manage', 'metrics.read_own',
    'city.manage', 'role.manage', 'audit.read'
  ]::text[]),
  -- Só colaborador e agente têm permissões explícitas (e obrigatoriamente); os demais usam o papel.
  CONSTRAINT memberships_permissions_shape CHECK (
    (role IN ('colaborador_empresa', 'agente')) = (cardinality(permissions) > 0)
  ),
  CONSTRAINT memberships_colaborador_ceiling CHECK (
    role <> 'colaborador_empresa'
    OR permissions <@ ARRAY['business.read_private', 'business.edit_profile', 'metrics.read_own']::text[]
  ),
  CONSTRAINT memberships_agente_ceiling CHECK (
    role <> 'agente' OR permissions <@ ARRAY['import.run', 'business.read_private']::text[]
  )
);

CREATE UNIQUE INDEX memberships_unique ON mc.memberships (user_id, role, city_id, business_id)
  NULLS NOT DISTINCT;
CREATE INDEX memberships_user_idx ON mc.memberships (user_id) WHERE status = 'ativo';
CREATE TRIGGER memberships_updated_at BEFORE UPDATE ON mc.memberships
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

-- Identidades de serviço (agentes) são exclusivas do papel "agente", e só ele as usa.
CREATE FUNCTION mc.memberships_agent_kind_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_kind mc.user_kind;
BEGIN
  SELECT kind INTO v_kind FROM mc.users WHERE id = NEW.user_id;
  IF (NEW.role = 'agente') AND v_kind IS DISTINCT FROM 'servico' THEN
    RAISE EXCEPTION 'papel agente exige identidade de serviço' USING ERRCODE = 'check_violation';
  END IF;
  IF (NEW.role <> 'agente') AND v_kind = 'servico' THEN
    RAISE EXCEPTION 'identidade de serviço só pode ter o papel agente' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER memberships_agent_kind BEFORE INSERT OR UPDATE ON mc.memberships
  FOR EACH ROW EXECUTE FUNCTION mc.memberships_agent_kind_guard();

GRANT SELECT, INSERT, UPDATE, DELETE ON mc.users, mc.memberships TO mc_app;
