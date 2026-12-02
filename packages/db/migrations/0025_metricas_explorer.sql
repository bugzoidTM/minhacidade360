-- 0025 — Métricas do Explorer 3D (missão de lançamento, Etapa 4; F1C-03). Mesmas regras da 0021 (ADR 0015): só
-- contadores por dia e cidade, nenhum IP, navegador, identificador ou horário; não conta cidade de teste ou fechada,
-- nem a equipe. Nova métrica `explorer` com o detalhe: aberto · camada (mudou alguma camada) · voo (voou até uma
-- empresa) · perfil (foi do Explorer ao perfil no guia). O resumo da moderação ganha as quatro colunas por dia, para
-- comparar o uso do guia e do Explorer na aba "Números".

ALTER TABLE mc.analytics_daily DROP CONSTRAINT analytics_daily_metric_check;
ALTER TABLE mc.analytics_daily ADD CONSTRAINT analytics_daily_metric_check
  CHECK (metric IN ('visita', 'perfil', 'contato', 'busca', 'explorer'));

CREATE OR REPLACE FUNCTION mc.analytics_record(
  p_city text, p_business text, p_metric text, p_detail text, p_viewer uuid
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  c        mc.cities%ROWTYPE;
  v_detail text := coalesce(p_detail, '');
  v_biz    uuid;
BEGIN
  IF p_metric IS NULL
     OR NOT (
          (p_metric = 'visita' AND v_detail IN ('cidade', 'mapa') AND p_business IS NULL)
       OR (p_metric = 'perfil' AND v_detail = '' AND p_business IS NOT NULL)
       OR (p_metric = 'contato' AND v_detail IN ('telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook', 'rota')
           AND p_business IS NOT NULL)
       OR (p_metric = 'busca' AND v_detail IN ('com_resultado', 'sem_resultado') AND p_business IS NULL)
       -- Explorer 3D (0025): abriu, mudou camada, voou até uma empresa, foi do Explorer ao perfil no guia.
       OR (p_metric = 'explorer' AND v_detail IN ('aberto', 'camada', 'voo', 'perfil') AND p_business IS NULL)
     ) THEN
    RAISE EXCEPTION 'analytics:evento_invalido';
  END IF;

  SELECT * INTO c FROM mc.cities WHERE slug = p_city;
  IF NOT FOUND OR c.is_test OR c.status <> 'publica' THEN RETURN false; END IF;

  IF p_business IS NOT NULL THEN
    SELECT b.id INTO v_biz FROM mc.businesses b
     WHERE b.city_id = c.id AND b.slug = p_business AND b.status = 'publicado';
    IF v_biz IS NULL THEN RETURN false; END IF;
    -- Contato só por um canal que o perfil publica; "rota" só se o endereço com pin está público.
    IF p_metric = 'contato' AND v_detail = 'rota' AND NOT EXISTS (
         SELECT 1 FROM mc.business_locations l
          WHERE l.business_id = v_biz AND l.visibility = 'publica' AND l.geog IS NOT NULL) THEN
      RETURN false;
    END IF;
    IF p_metric = 'contato' AND v_detail <> 'rota' AND NOT EXISTS (
         SELECT 1 FROM mc.business_contacts k
          WHERE k.business_id = v_biz AND k.visibility = 'publica' AND k.channel::text = v_detail) THEN
      RETURN false;
    END IF;
  END IF;

  -- Equipe (vínculo sem empresa) e responsáveis pela própria empresa não entram na conta.
  IF p_viewer IS NOT NULL AND EXISTS (
       SELECT 1 FROM mc.memberships m
        WHERE m.user_id = p_viewer AND m.status = 'ativo'
          AND (m.business_id IS NULL OR m.business_id = v_biz)) THEN
    RETURN false;
  END IF;

  INSERT INTO mc.analytics_daily AS a (day, city_id, business_id, metric, detail, count)
  VALUES ((now() AT TIME ZONE c.timezone)::date, c.id, v_biz, p_metric, v_detail, 1)
  ON CONFLICT ON CONSTRAINT analytics_daily_key DO UPDATE SET count = a.count + 1;
  RETURN true;
END
$$;

CREATE OR REPLACE FUNCTION mc.analytics_summary(p_city uuid, p_days integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  c       mc.cities%ROWTYPE;
  v_today date;
  v_from  date;
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'numeros:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'numeros:sem_permissao'; END IF;
  IF p_days IS NULL OR p_days < 1 OR p_days > 366 THEN RAISE EXCEPTION 'numeros:periodo_invalido'; END IF;
  SELECT * INTO c FROM mc.cities WHERE id = p_city;
  v_today := (now() AT TIME ZONE c.timezone)::date;
  v_from := v_today - (p_days - 1);

  RETURN jsonb_build_object(
    'de', v_from,
    'ate', v_today,
    'dias', (
      SELECT coalesce(jsonb_agg(jsonb_build_object(
               'dia', t.day, 'visitas', t.visitas, 'perfis', t.perfis, 'contatos', t.contatos,
               'buscas_com', t.buscas_com, 'buscas_sem', t.buscas_sem,
               'explorer_aberto', t.explorer_aberto, 'explorer_camadas', t.explorer_camadas,
               'explorer_voos', t.explorer_voos, 'explorer_perfis', t.explorer_perfis) ORDER BY t.day), '[]'::jsonb)
        FROM (SELECT d.day,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'visita'), 0)::integer AS visitas,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'perfil'), 0)::integer AS perfis,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'contato'), 0)::integer AS contatos,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'busca' AND a.detail = 'com_resultado'), 0)::integer
                       AS buscas_com,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'busca' AND a.detail = 'sem_resultado'), 0)::integer
                       AS buscas_sem,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'explorer' AND a.detail = 'aberto'), 0)::integer
                       AS explorer_aberto,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'explorer' AND a.detail = 'camada'), 0)::integer
                       AS explorer_camadas,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'explorer' AND a.detail = 'voo'), 0)::integer
                       AS explorer_voos,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'explorer' AND a.detail = 'perfil'), 0)::integer
                       AS explorer_perfis
                FROM (SELECT generate_series(v_from, v_today, interval '1 day')::date AS day) d
                LEFT JOIN mc.analytics_daily a ON a.city_id = p_city AND a.day = d.day
               GROUP BY d.day) t
    ),
    'canais', (
      SELECT coalesce(jsonb_object_agg(x.detail, x.n), '{}'::jsonb)
        FROM (SELECT a.detail, sum(a.count)::integer AS n FROM mc.analytics_daily a
               WHERE a.city_id = p_city AND a.metric = 'contato' AND a.day BETWEEN v_from AND v_today
               GROUP BY a.detail) x
    ),
    'empresas', (
      SELECT coalesce(jsonb_agg(jsonb_build_object('slug', y.slug, 'nome', y.name, 'perfis', y.perfis,
                                                   'contatos', y.contatos)
                                ORDER BY y.contatos DESC, y.perfis DESC, y.name), '[]'::jsonb)
        FROM (SELECT b.slug, b.name,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'perfil'), 0)::integer AS perfis,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'contato'), 0)::integer AS contatos
                FROM mc.analytics_daily a JOIN mc.businesses b ON b.id = a.business_id
               WHERE a.city_id = p_city AND a.day BETWEEN v_from AND v_today
               GROUP BY b.slug, b.name
               ORDER BY 4 DESC, 3 DESC, b.name
               LIMIT 10) y
    )
  );
END
$$;
