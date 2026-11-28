-- 0010 — Busca (F1-02): normalização imutável (sem acento, minúscula) e índices de trigramas.
-- A busca tolera erro de digitação (pg_trgm) e ignora acento/caixa (unaccent) sem depender de
-- configuração do cliente. Os índices são PARCIAIS (só o que é público), então o custo cresce só com
-- o que de fato aparece na busca.

-- unaccent() é STABLE; com o dicionário explícito a transformação é determinística para o índice.
CREATE FUNCTION mc.fold(p_text text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT AS $$
  SELECT lower(public.unaccent('public.unaccent'::regdictionary, p_text))
$$;
REVOKE ALL ON FUNCTION mc.fold(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.fold(text) TO mc_app, mc_worker;

CREATE INDEX businesses_name_fold_trgm_idx ON mc.businesses
  USING gin (mc.fold(name) gin_trgm_ops) WHERE status = 'publicado';

CREATE INDEX business_locations_hood_fold_trgm_idx ON mc.business_locations
  USING gin (mc.fold(neighborhood) gin_trgm_ops) WHERE neighborhood IS NOT NULL;

-- Listagem por cidade e categoria (filtros combinados com paginação por cursor).
CREATE INDEX businesses_city_published_idx ON mc.businesses (city_id, published_at DESC, id)
  WHERE status = 'publicado';
