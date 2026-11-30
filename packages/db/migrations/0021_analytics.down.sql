-- Desfaz 0021: tira as métricas de uso e devolve o expurgo da 0018 (sem o passo das métricas).
DROP FUNCTION mc.analytics_summary(uuid, integer);
DROP FUNCTION mc.analytics_record(text, text, text, text, uuid);
DROP TABLE mc.analytics_daily;

CREATE OR REPLACE FUNCTION mc.records_purge(p_months integer DEFAULT 12) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_cut timestamptz;
  v_c   integer;
  v_r   integer;
  v_h   integer;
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

  INSERT INTO mc.audit_logs (actor_kind, action, object_type, metadata)
  VALUES ('sistema', 'expurgo_retencao', 'retencao',
          jsonb_build_object('meses', p_months, 'correcoes', v_c, 'denuncias', v_r, 'historico', v_h));
  RETURN jsonb_build_object('meses', p_months, 'correcoes', v_c, 'denuncias', v_r, 'historico', v_h);
END
$$;
