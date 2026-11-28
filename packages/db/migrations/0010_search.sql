-- 0010 — Busca (F1-02): normalização imutável (sem acento, minúscula) e índices de trigramas.
-- A busca tolera erro de digitação (pg_trgm) e ignora acento/caixa (unaccent) sem depender de
-- configuração do cliente.
--
-- O nome normalizado é GUARDADO (coluna gerada): `unaccent()` é caro e, calculado por linha em cada
-- consulta, dominava o tempo da busca (medido no PostgreSQL real com ~12 mil perfis). Os índices são
-- PARCIAIS (só o que é público), então o custo cresce só com o que de fato aparece na busca.

-- unaccent() é STABLE; com o dicionário explícito a transformação é determinística para a coluna gerada.
CREATE FUNCTION mc.fold(p_text text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, p_text))
$$;
REVOKE ALL ON FUNCTION mc.fold(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.fold(text) TO mc_app, mc_worker;

ALTER TABLE mc.businesses
  ADD COLUMN name_fold text GENERATED ALWAYS AS (mc.fold(name)) STORED;
ALTER TABLE mc.business_locations
  ADD COLUMN neighborhood_fold text GENERATED ALWAYS AS (mc.fold(neighborhood)) STORED;

CREATE INDEX businesses_name_fold_trgm_idx ON mc.businesses
  USING gin (name_fold gin_trgm_ops) WHERE status = 'publicado';

CREATE INDEX business_locations_hood_fold_trgm_idx ON mc.business_locations
  USING gin (neighborhood_fold gin_trgm_ops) WHERE neighborhood IS NOT NULL;

-- Empresas de uma categoria (acerto por categoria na busca) sem varrer a tabela inteira.
CREATE INDEX business_categories_primary_idx ON mc.business_categories (category_id)
  WHERE is_primary;

-- Listagem por cidade com paginação por cursor.
CREATE INDEX businesses_city_published_idx ON mc.businesses (city_id, published_at DESC, id)
  WHERE status = 'publicado';
