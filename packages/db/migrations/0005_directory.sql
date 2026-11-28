-- 0005 — Diretório comercial: empresas, localização, contatos, horários e categorias.
-- Toda tabela filha carrega city_id e uma FK composta (business_id, city_id): o banco garante que
-- empresa e filhos pertencem à MESMA cidade, e o RLS filtra por city_id sem junções caras.

CREATE TYPE mc.business_status AS ENUM ('importado', 'em_revisao', 'publicado', 'suspenso', 'arquivado');
CREATE TYPE mc.claim_status AS ENUM (
  'nao_reivindicado', 'reivindicacao_pendente', 'reivindicado', 'verificado', 'rejeitado'
);
CREATE TYPE mc.location_precision AS ENUM ('exata', 'aproximada', 'bairro', 'cidade', 'desconhecida');
CREATE TYPE mc.visibility AS ENUM ('publica', 'privada');
CREATE TYPE mc.contact_channel AS ENUM ('telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook');

CREATE TABLE mc.businesses (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id            uuid NOT NULL REFERENCES mc.cities (id) ON DELETE RESTRICT,
  -- CNPJ completo (14 posições; suporta o formato alfanumérico). Filial é outra empresa.
  cnpj               text CHECK (cnpj ~ '^[0-9A-Z]{14}$'),
  name               text NOT NULL CHECK (length(btrim(name)) >= 2),
  slug               text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description        text,
  status             mc.business_status NOT NULL DEFAULT 'importado',
  claim_status       mc.claim_status NOT NULL DEFAULT 'nao_reivindicado',
  source             text NOT NULL CHECK (
    source IN ('receita_federal', 'openstreetmap', 'comerciante', 'manual', 'sintetico')
  ),
  source_updated_at  timestamptz,
  published_at       timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (city_id, slug),
  UNIQUE (id, city_id),
  CONSTRAINT businesses_cnpj_key UNIQUE (cnpj),
  CONSTRAINT businesses_published_has_date CHECK (status <> 'publicado' OR published_at IS NOT NULL)
);
CREATE INDEX businesses_city_status_idx ON mc.businesses (city_id, status);

-- Vínculos empresariais agora podem referenciar a empresa (e a cidade bate com a da empresa).
ALTER TABLE mc.memberships
  ADD CONSTRAINT memberships_business_fk
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE;

CREATE TABLE mc.business_categories (
  business_id  uuid NOT NULL,
  city_id      uuid NOT NULL,
  category_id  uuid NOT NULL REFERENCES mc.categories (id) ON DELETE RESTRICT,
  is_primary   boolean NOT NULL DEFAULT false,
  PRIMARY KEY (business_id, category_id),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX business_categories_one_primary ON mc.business_categories (business_id) WHERE is_primary;

CREATE TABLE mc.business_locations (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL UNIQUE,
  city_id      uuid NOT NULL,
  street       text,
  number       text,
  complement   text,
  neighborhood text,
  postal_code  text CHECK (postal_code ~ '^[0-9]{8}$'),
  geog         geography(Point, 4326),
  precision    mc.location_precision NOT NULL DEFAULT 'desconhecida',
  source       text NOT NULL,
  visibility   mc.visibility NOT NULL DEFAULT 'privada',
  verified_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  -- Sem coordenada <=> precisão desconhecida (a empresa continua na lista, sem pin).
  CONSTRAINT business_locations_geog_precision CHECK ((geog IS NULL) = (precision = 'desconhecida'))
);
CREATE INDEX business_locations_geog_gix ON mc.business_locations USING gist (geog);

CREATE TABLE mc.business_contacts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL,
  city_id      uuid NOT NULL,
  channel      mc.contact_channel NOT NULL,
  value        text NOT NULL CHECK (length(btrim(value)) > 0),
  visibility   mc.visibility NOT NULL DEFAULT 'privada',
  source       text NOT NULL,
  verified_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  UNIQUE (business_id, channel, value)
);

CREATE TABLE mc.business_hours (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id  uuid NOT NULL,
  city_id      uuid NOT NULL,
  weekday      smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = domingo
  opens        time NOT NULL,
  closes       time NOT NULL,
  source       text NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  CHECK (opens <> closes),
  UNIQUE (business_id, weekday, opens)
);

-- Transições válidas (espelham packages/domain/src/status.ts).
CREATE FUNCTION mc.business_transition_allowed(p_from mc.business_status, p_to mc.business_status)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_from = p_to OR (p_from::text, p_to::text) IN (VALUES
    ('importado', 'em_revisao'), ('importado', 'arquivado'),
    ('em_revisao', 'publicado'), ('em_revisao', 'arquivado'),
    ('publicado', 'suspenso'), ('publicado', 'arquivado'), ('publicado', 'em_revisao'),
    ('suspenso', 'em_revisao'), ('suspenso', 'publicado'), ('suspenso', 'arquivado'),
    ('arquivado', 'em_revisao')
  )
$$;

CREATE FUNCTION mc.claim_transition_allowed(p_from mc.claim_status, p_to mc.claim_status)
RETURNS boolean LANGUAGE sql IMMUTABLE AS $$
  SELECT p_from = p_to OR (p_from::text, p_to::text) IN (VALUES
    ('nao_reivindicado', 'reivindicacao_pendente'),
    ('reivindicacao_pendente', 'reivindicado'), ('reivindicacao_pendente', 'verificado'),
    ('reivindicacao_pendente', 'rejeitado'), ('reivindicacao_pendente', 'nao_reivindicado'),
    ('reivindicado', 'verificado'), ('reivindicado', 'nao_reivindicado'),
    ('verificado', 'nao_reivindicado'),
    ('rejeitado', 'reivindicacao_pendente')
  )
$$;

CREATE FUNCTION mc.businesses_transition_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT mc.business_transition_allowed(OLD.status, NEW.status) THEN
    RAISE EXCEPTION 'transição de status inválida: % -> %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT mc.claim_transition_allowed(OLD.claim_status, NEW.claim_status) THEN
    RAISE EXCEPTION 'transição de reivindicação inválida: % -> %', OLD.claim_status, NEW.claim_status
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER businesses_transition BEFORE UPDATE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.businesses_transition_guard();
CREATE TRIGGER businesses_updated_at BEFORE UPDATE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();
CREATE TRIGGER business_locations_updated_at BEFORE UPDATE ON mc.business_locations
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();
CREATE TRIGGER business_contacts_updated_at BEFORE UPDATE ON mc.business_contacts
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();
CREATE TRIGGER business_hours_updated_at BEFORE UPDATE ON mc.business_hours
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

-- Coordenada tem que cair dentro do limite oficial do município (PRD, pipeline passo 5).
CREATE FUNCTION mc.locations_in_city_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_boundary geometry;
BEGIN
  IF NEW.geog IS NULL THEN RETURN NEW; END IF;
  SELECT boundary INTO v_boundary FROM mc.cities WHERE id = NEW.city_id;
  IF v_boundary IS NOT NULL AND NOT ST_Covers(v_boundary, NEW.geog::geometry) THEN
    RAISE EXCEPTION 'coordenada fora do limite do município' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER business_locations_in_city BEFORE INSERT OR UPDATE OF geog, city_id ON mc.business_locations
  FOR EACH ROW EXECUTE FUNCTION mc.locations_in_city_guard();

CREATE TRIGGER businesses_audit AFTER INSERT OR UPDATE OR DELETE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('slug', 'status', 'claim_status');

GRANT SELECT, INSERT, UPDATE, DELETE ON
  mc.businesses, mc.business_categories, mc.business_locations, mc.business_contacts, mc.business_hours
  TO mc_app;
GRANT SELECT, INSERT, UPDATE ON
  mc.businesses, mc.business_categories, mc.business_locations, mc.business_contacts, mc.business_hours
  TO mc_worker;
