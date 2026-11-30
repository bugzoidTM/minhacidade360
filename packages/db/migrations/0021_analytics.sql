-- 0021 — Analytics SEM dado pessoal (F1-07c, ADR 0015). PRD: "eventos sem dados pessoais desnecessários"; métrica norte
-- = interações comerciais qualificadas (contato iniciado), deduplicadas e sem tráfego automatizado; "analytics
-- agregados 12 meses"; mapa de dados: "agregados, sem ID pessoal".
--
--  * O banco guarda SÓ CONTADORES por dia (fuso da cidade), cidade, empresa (quando há), métrica e detalhe. Nenhuma
--    linha por evento, nenhum IP, navegador, identificador de pessoa, texto de busca ou horário mais fino que o dia.
--  * Deduplicação e filtro de robôs acontecem ANTES, na API, em memória (sal que muda todo dia; nada persiste).
--  * Não conta: cidade de teste ou fechada, perfil que não está no ar, canal de contato que o perfil não publica, e
--    quem é da equipe ou responsável pela própria empresa ("sem misturar ações de teste").
--  * Leitura só pela moderação da cidade (`mc.analytics_summary`); a tabela não tem acesso direto do runtime.
--  * Retenção: o expurgo diário (`mc.records_purge`, 04:30) passa a apagar também os dias com mais de 12 meses.

CREATE TABLE mc.analytics_daily (
  day          date NOT NULL,
  city_id      uuid NOT NULL REFERENCES mc.cities (id) ON DELETE CASCADE,
  business_id  uuid REFERENCES mc.businesses (id) ON DELETE CASCADE,
  metric       text NOT NULL CHECK (metric IN ('visita', 'perfil', 'contato', 'busca')),
  detail       text NOT NULL DEFAULT '' CHECK (length(detail) <= 20),
  count        integer NOT NULL DEFAULT 0 CHECK (count >= 0),
  CONSTRAINT analytics_daily_key UNIQUE NULLS NOT DISTINCT (day, city_id, business_id, metric, detail)
);
CREATE INDEX analytics_daily_city_day_idx ON mc.analytics_daily (city_id, day);
ALTER TABLE mc.analytics_daily ENABLE ROW LEVEL SECURITY; -- sem política: o runtime não lê nem grava direto
REVOKE ALL ON mc.analytics_daily FROM PUBLIC;

-- ---------------------------------------------------------------------------------------------------
-- Registrar (a API chama depois de filtrar robôs e deduplicar). Devolve se contou.
-- p_metric/p_detail: visita (cidade|mapa) · perfil ('') · contato (canal) · busca (com_resultado|sem_resultado).
-- p_viewer: a pessoa da sessão, quando há (equipe e responsáveis pela empresa não contam).
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.analytics_record(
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

-- ---------------------------------------------------------------------------------------------------
-- Resumo para a moderação da cidade: dia a dia, contatos por canal e os perfis mais procurados.
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.analytics_summary(p_city uuid, p_days integer) RETURNS jsonb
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
               'buscas_com', t.buscas_com, 'buscas_sem', t.buscas_sem) ORDER BY t.day), '[]'::jsonb)
        FROM (SELECT d.day,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'visita'), 0)::integer AS visitas,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'perfil'), 0)::integer AS perfis,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'contato'), 0)::integer AS contatos,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'busca' AND a.detail = 'com_resultado'), 0)::integer
                       AS buscas_com,
                     coalesce(sum(a.count) FILTER (WHERE a.metric = 'busca' AND a.detail = 'sem_resultado'), 0)::integer
                       AS buscas_sem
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

-- ---------------------------------------------------------------------------------------------------
-- Retenção: o expurgo diário também apaga os agregados de uso com mais de p_months (12 por padrão).
-- (Mesmo corpo da 0018 + o passo das métricas.)
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mc.records_purge(p_months integer DEFAULT 12) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_cut timestamptz;
  v_c   integer;
  v_r   integer;
  v_h   integer;
  v_a   integer;
BEGIN
  IF p_months IS NULL OR p_months < 1 OR p_months > 120 THEN RAISE EXCEPTION 'retencao:prazo_invalido'; END IF;
  v_cut := now() - make_interval(months => p_months);

  DELETE FROM mc.corrections WHERE status IN ('aceita', 'rejeitada', 'cancelada') AND decided_at < v_cut;
  GET DIAGNOSTICS v_c = ROW_COUNT;
  DELETE FROM mc.reports WHERE status IN ('procedente', 'improcedente') AND decided_at < v_cut;
  GET DIAGNOSTICS v_r = ROW_COUNT;

  PERFORM set_config('mc.expurgo', 'on', true);
  PERFORM set_config('mc.expurgo_meses', p_months::text, true);
  DELETE FROM mc.business_history WHERE at < v_cut;
  GET DIAGNOSTICS v_h = ROW_COUNT;
  PERFORM set_config('mc.expurgo', 'off', true);

  DELETE FROM mc.analytics_daily WHERE day < v_cut::date;
  GET DIAGNOSTICS v_a = ROW_COUNT;

  INSERT INTO mc.audit_logs (actor_kind, action, object_type, metadata)
  VALUES ('sistema', 'expurgo_retencao', 'retencao',
          jsonb_build_object('meses', p_months, 'correcoes', v_c, 'denuncias', v_r, 'historico', v_h, 'metricas', v_a));
  RETURN jsonb_build_object('meses', p_months, 'correcoes', v_c, 'denuncias', v_r, 'historico', v_h, 'metricas', v_a);
END
$$;

REVOKE ALL ON FUNCTION mc.analytics_record(text, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.analytics_summary(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.analytics_record(text, text, text, text, uuid) TO mc_app;
GRANT EXECUTE ON FUNCTION mc.analytics_summary(uuid, integer) TO mc_app;
