-- 0002 — Geografia: cidades (tenant territorial) e categorias.

CREATE TYPE mc.city_status AS ENUM ('preparacao', 'publica', 'suspensa', 'arquivada', 'teste');

CREATE TABLE mc.cities (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ibge_code   text NOT NULL UNIQUE CHECK (ibge_code ~ '^[0-9]{7}$'),
  uf          char(2) NOT NULL CHECK (uf ~ '^[A-Z]{2}$'),
  slug        text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name        text NOT NULL CHECK (length(btrim(name)) > 0),
  timezone    text NOT NULL DEFAULT 'America/Sao_Paulo',
  boundary    geometry(MultiPolygon, 4326),
  status      mc.city_status NOT NULL DEFAULT 'preparacao',
  is_test     boolean NOT NULL DEFAULT false,
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (uf, slug),
  -- Cidade de teste: status "teste", código IBGE com prefixo 99 (não existe UF 99) e NUNCA pública.
  CONSTRAINT cities_test_consistency CHECK (
    is_test = (status = 'teste') AND is_test = (left(ibge_code, 2) = '99')
  )
);

CREATE INDEX cities_boundary_gix ON mc.cities USING gist (boundary);
CREATE TRIGGER cities_updated_at BEFORE UPDATE ON mc.cities
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

CREATE TABLE mc.categories (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id     uuid REFERENCES mc.categories (id) ON DELETE RESTRICT,
  slug          text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name          text NOT NULL CHECK (length(btrim(name)) > 0),
  search_terms  text[] NOT NULL DEFAULT '{}',
  sort_order    integer NOT NULL DEFAULT 0,
  status        text NOT NULL DEFAULT 'ativa' CHECK (status IN ('ativa', 'inativa')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (parent_id IS DISTINCT FROM id)
);

CREATE TRIGGER categories_updated_at BEFORE UPDATE ON mc.categories
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

-- Mapeamento CNAE → categoria. CNAE é INDÍCIO, não confirmação de que o serviço existe.
CREATE TABLE mc.category_cnae (
  category_id  uuid NOT NULL REFERENCES mc.categories (id) ON DELETE CASCADE,
  cnae_prefix  text NOT NULL CHECK (cnae_prefix ~ '^[0-9]{2,7}$'),
  PRIMARY KEY (category_id, cnae_prefix)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON mc.cities, mc.categories, mc.category_cnae TO mc_app;
GRANT SELECT ON mc.cities, mc.categories, mc.category_cnae TO mc_worker;
