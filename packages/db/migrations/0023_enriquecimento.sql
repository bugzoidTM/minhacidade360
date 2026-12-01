-- 0023 — Enriquecimento dos candidatos importados (missão de lançamento, Etapa 2; ADR 0017).
--
--  * `mc.business_enrichment`: UMA linha de SUGESTÕES por candidato (nome com acentos, categoria que o nome indica,
--    atendimento ao público pelo CNAE, local aproximado pelo recorte próprio do OSM, sinais, nota de prioridade e
--    posição na lista curta). Nada aqui é público nem muda o cadastro: quem aplica é a moderação, campo a campo,
--    pela mesma `mc.business_core_update` (com motivo e histórico).
--  * Escrita só pelo `mc_worker` (ETL `enriquecer --gravar`), só para candidato ainda fora do ar.
--  * Leitura só pela moderação da cidade, por funções: `mc.candidate_queue` (fila na ordem da prioridade) e
--    `mc.business_enrichment_get` (sugestões de um candidato).

CREATE TABLE mc.business_enrichment (
  business_id              uuid PRIMARY KEY REFERENCES mc.businesses (id) ON DELETE CASCADE,
  city_id                  uuid NOT NULL REFERENCES mc.cities (id),
  source_version           text NOT NULL CHECK (length(source_version) BETWEEN 1 AND 40),
  cnae                     text NOT NULL CHECK (cnae ~ '^[0-9]{7}$'),
  public_service           text NOT NULL
                           CHECK (public_service IN ('loja', 'consultorio', 'no_cliente', 'sem_atendimento', 'incerto')),
  public_service_reason    text NOT NULL CHECK (length(public_service_reason) <= 80),
  priority                 smallint NOT NULL CHECK (priority BETWEEN 0 AND 100),
  priority_reasons         text[] NOT NULL DEFAULT '{}',
  signals                  text[] NOT NULL DEFAULT '{}',
  shortlist_rank           integer CHECK (shortlist_rank > 0),
  name_suggestion          text CHECK (length(name_suggestion) BETWEEN 1 AND 200),
  category_suggestion      text CHECK (category_suggestion ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  street_suggestion        text CHECK (length(street_suggestion) BETWEEN 1 AND 200),
  neighborhood_suggestion  text CHECK (length(neighborhood_suggestion) BETWEEN 1 AND 120),
  geo                      geography(Point, 4326),
  geo_level                text CHECK (geo_level IN ('oficial', 'poi', 'rua_bairro', 'rua', 'bairro')),
  geo_confidence           text CHECK (geo_confidence IN ('alta', 'media', 'baixa')),
  geo_radius_m             integer CHECK (geo_radius_m BETWEEN 1 AND 5000),
  geo_method               text CHECK (length(geo_method) <= 80),
  geo_source               text CHECK (length(geo_source) <= 80),
  -- Verificação por fonte oficial (mesmo CNPJ, cadastro ativo). Ex.: official_source = 'cnes', official_ref = código.
  official_source          text CHECK (official_source IN ('cnes')),
  official_ref             text CHECK (length(official_ref) BETWEEN 1 AND 40),
  computed_at              timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT business_enrichment_geo_completo CHECK (
    (geo IS NULL) = (geo_level IS NULL) AND (geo IS NULL) = (geo_confidence IS NULL)
    AND (geo IS NULL) = (geo_radius_m IS NULL) AND (geo IS NULL) = (geo_source IS NULL)
  ),
  CONSTRAINT business_enrichment_oficial_completo CHECK ((official_source IS NULL) = (official_ref IS NULL))
);
CREATE UNIQUE INDEX business_enrichment_rank ON mc.business_enrichment (city_id, shortlist_rank)
  WHERE shortlist_rank IS NOT NULL;
CREATE INDEX business_enrichment_city ON mc.business_enrichment (city_id, priority DESC);

ALTER TABLE mc.business_enrichment ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON mc.business_enrichment TO mc_worker;
CREATE POLICY business_enrichment_worker_read ON mc.business_enrichment FOR SELECT TO mc_worker USING (true);
-- Só candidato da MESMA cidade e ainda fora do ar (importado ou em revisão).
CREATE POLICY business_enrichment_worker_write ON mc.business_enrichment FOR INSERT TO mc_worker
  WITH CHECK (EXISTS (SELECT 1 FROM mc.businesses b
                       WHERE b.id = business_id AND b.city_id = business_enrichment.city_id
                         AND b.status IN ('importado', 'em_revisao')));
CREATE POLICY business_enrichment_worker_update ON mc.business_enrichment FOR UPDATE TO mc_worker
  USING (true)
  WITH CHECK (EXISTS (SELECT 1 FROM mc.businesses b
                       WHERE b.id = business_id AND b.city_id = business_enrichment.city_id
                         AND b.status IN ('importado', 'em_revisao')));
CREATE POLICY business_enrichment_worker_delete ON mc.business_enrichment FOR DELETE TO mc_worker USING (true);

-- ---------------------------------------------------------------------------------------------------
-- Fila priorizada (moderação): lista curta primeiro, depois a nota; candidato sem sugestão vai para o fim.
-- Mesmo recorte e mesmas colunas do filtro "revisar" de `mc.candidate_list` (o cartão do candidato é o mesmo), mais
-- as do enriquecimento. Cursor = (sort_key, id).
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.candidate_queue(
  p_city uuid, p_category text, p_service text, p_shortlist boolean, p_q text, p_limit integer,
  p_after_key text, p_after_id uuid
)
RETURNS TABLE (
  id uuid, slug text, name text, status text, cnpj text, source text, import_flags text[], approved_at timestamptz,
  category_slug text, category_name text,
  street text, number text, complement text, neighborhood text, postal_code text, address_visibility text,
  has_pin boolean, public_contacts integer, private_contacts integer, open_duplicates integer, suppressed boolean,
  created_at timestamptz,
  priority smallint, shortlist_rank integer, public_service text, signals text[],
  name_suggestion boolean, category_suggestion boolean, geo_level text, geo_confidence text,
  official_source text, sort_key text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_q text := NULLIF(btrim(p_q), '');
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'revisao:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'revisao:sem_permissao'; END IF;
  IF length(coalesce(v_q, '')) > 80
     OR (p_service IS NOT NULL AND p_service NOT IN ('loja', 'consultorio', 'no_cliente', 'sem_atendimento', 'incerto'))
     OR (p_after_key IS NOT NULL AND p_after_key !~ '^[0-9]{9}$') THEN
    RAISE EXCEPTION 'revisao:consulta_invalida';
  END IF;
  RETURN QUERY
  SELECT * FROM (
    SELECT b.id, b.slug, b.name, b.status::text, b.cnpj, b.source, b.import_flags, b.approved_at,
           cat.slug, cat.name,
           l.street, l.number, l.complement, l.neighborhood, l.postal_code, l.visibility::text,
           coalesce(l.geog IS NOT NULL, false),
           (SELECT count(*)::integer FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'publica'),
           (SELECT count(*)::integer FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'privada'),
           (SELECT count(*)::integer FROM mc.duplicate_suspects d
             WHERE d.status = 'aberta' AND (d.business_a = b.id OR d.business_b = b.id)),
           EXISTS (SELECT 1 FROM mc.suppressions s WHERE s.business_id = b.id OR (b.cnpj IS NOT NULL AND s.cnpj = b.cnpj)),
           b.created_at,
           e.priority, e.shortlist_rank, e.public_service, coalesce(e.signals, '{}'::text[]),
           e.name_suggestion IS NOT NULL, e.category_suggestion IS NOT NULL, e.geo_level, e.geo_confidence,
           e.official_source,
           lpad(coalesce(e.shortlist_rank, 999999)::text, 6, '0') || lpad((100 - coalesce(e.priority, 0))::text, 3, '0')
             AS k
      FROM mc.businesses b
      LEFT JOIN mc.business_enrichment e ON e.business_id = b.id
      LEFT JOIN mc.business_categories bc ON bc.business_id = b.id AND bc.is_primary
      LEFT JOIN mc.categories cat ON cat.id = bc.category_id
      LEFT JOIN mc.business_locations l ON l.business_id = b.id
     WHERE b.city_id = p_city
       AND b.status IN ('importado', 'em_revisao')
       AND (b.status = 'importado' OR b.approved_at IS NULL)
       AND (p_category IS NULL OR cat.slug = p_category)
       AND (p_service IS NULL OR e.public_service = p_service)
       AND (NOT coalesce(p_shortlist, false) OR e.shortlist_rank IS NOT NULL)
       AND (v_q IS NULL OR b.name_fold LIKE '%' || replace(replace(replace(mc.fold(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
  ) q
   WHERE p_after_key IS NULL OR (q.k, q.id) > (p_after_key, p_after_id)
   ORDER BY q.k, q.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

-- Sugestões de um candidato para a moderação; NULL quando não há (ou a pessoa não modera a cidade).
CREATE FUNCTION mc.business_enrichment_get(p_business uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, public, pg_temp AS $$
DECLARE
  e mc.business_enrichment%ROWTYPE;
  v_city uuid;
BEGIN
  IF mc.current_user_id() IS NULL THEN RETURN NULL; END IF;
  SELECT b.city_id INTO v_city FROM mc.businesses b WHERE b.id = p_business;
  IF v_city IS NULL OR NOT mc.can('business.moderate', v_city, p_business) THEN RETURN NULL; END IF;
  SELECT * INTO e FROM mc.business_enrichment WHERE business_id = p_business;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'sourceVersion', e.source_version,
    'computedAt', to_char(e.computed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
    'cnae', e.cnae,
    'publicService', e.public_service,
    'publicServiceReason', e.public_service_reason,
    'priority', e.priority,
    'priorityReasons', to_jsonb(e.priority_reasons),
    'signals', to_jsonb(e.signals),
    'shortlistRank', e.shortlist_rank,
    'verification', CASE WHEN e.official_source IS NULL THEN NULL
                         ELSE jsonb_build_object('source', e.official_source, 'ref', e.official_ref) END,
    'name', e.name_suggestion,
    'category', CASE WHEN e.category_suggestion IS NULL THEN NULL ELSE jsonb_build_object(
      'slug', e.category_suggestion,
      'name', (SELECT c.name FROM mc.categories c WHERE c.slug = e.category_suggestion)) END,
    'street', e.street_suggestion,
    'neighborhood', e.neighborhood_suggestion,
    'location', CASE WHEN e.geo IS NULL THEN NULL ELSE jsonb_build_object(
      'lat', round(ST_Y(e.geo::geometry)::numeric, 6),
      'lng', round(ST_X(e.geo::geometry)::numeric, 6),
      'level', e.geo_level,
      'confidence', e.geo_confidence,
      'radiusM', e.geo_radius_m,
      'method', e.geo_method,
      'source', e.geo_source) END
  );
END
$$;

REVOKE ALL ON FUNCTION mc.candidate_queue(uuid, text, text, boolean, text, integer, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.business_enrichment_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.candidate_queue(uuid, text, text, boolean, text, integer, text, uuid) TO mc_app;
GRANT EXECUTE ON FUNCTION mc.business_enrichment_get(uuid) TO mc_app;
