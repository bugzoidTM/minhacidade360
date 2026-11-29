-- 0018 — Retenção (decisão do dono, 29/11/2026): correções e denúncias JÁ DECIDIDAS e o histórico de mudanças dos perfis
-- ficam 12 meses depois da decisão/do fato e então são apagados (LGPD: guardar só o necessário).
--
--  * Só o operador/agendador (dono do esquema, `auth.js limpar-registros`) roda o expurgo. O runtime (`mc_app`) não tem
--    DELETE nessas tabelas nem EXECUTE na função.
--  * Correção ou denúncia EM ANÁLISE nunca é apagada, por mais antiga que seja: o prazo conta da decisão.
--  * O histórico continua somente-acréscimo para todo o resto: a única exceção é o expurgo, que liga `mc.expurgo` na
--    própria transação e só alcança linhas mais velhas que o prazo.
--  * A trilha geral (`audit_logs`) NÃO é expurgada aqui (não tem texto livre; prazo próprio é outra decisão) e registra
--    cada expurgo com as contagens.

CREATE FUNCTION mc.business_history_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE'
     AND current_setting('mc.expurgo', true) = 'on'
     AND OLD.at < now() - make_interval(months => coalesce(nullif(current_setting('mc.expurgo_meses', true), '')::int, 12)) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'business_history é append-only (só o expurgo de retenção apaga linhas vencidas)'
    USING ERRCODE = 'insufficient_privilege';
END
$$;

DROP TRIGGER business_history_no_update_delete ON mc.business_history;
CREATE TRIGGER business_history_no_update_delete BEFORE UPDATE OR DELETE ON mc.business_history
  FOR EACH ROW EXECUTE FUNCTION mc.business_history_guard();

CREATE FUNCTION mc.records_purge(p_months integer DEFAULT 12) RETURNS jsonb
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

REVOKE ALL ON FUNCTION mc.records_purge(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.business_history_guard() FROM PUBLIC;
