-- 0020 — Empresa falida ou em liquidação fica FORA do guia (decisão do dono, 29/11/2026: "não faz sentido colocar no
-- site 'falida', 'massa falida' ou 'em liquidação'") e o importador retira da fila o que a fonte diz não pertencer
-- mais ao guia.
--
--  * `mc.name_indicates_winding_up(nome)`: regra do NOME DE EXIBIÇÃO, igual a `nameIndicatesWindingUp(nome,
--    'exibicao')` do domínio (paridade testada). "Em liquidação" sozinho não conta aqui (no comércio é promoção); conta
--    colado à forma jurídica ("Ltda em Liquidação") ou com "(extra)judicial". A regra mais larga, da razão social, roda
--    no importador, o único que vê a razão social.
--  * Guarda: perfil com esse nome não é aprovado, não entra no ar e não é renomeado para isso depois de aprovado.
--    Sair do ar (suspender, arquivar) continua sempre possível.
--  * `mc.import_withdraw`: o importador (`mc_worker`) arquiva o candidato SÓ importado (ninguém aprovou, reivindicou
--    ou mexeu) cujo CNPJ a fonte diz não pertencer mais ao guia: fechou (situação não ativa) ou o nome indica
--    falência/liquidação. Com histórico ("importador") e auditoria. O que uma pessoa já tocou fica como está.
--  * Saneamento: os candidatos já gravados cujo nome indica encerramento são arquivados agora, com histórico.

CREATE FUNCTION mc.name_indicates_winding_up(p_name text) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(
    mc.fold(p_name) ~ '(^|[^a-z0-9])(massa\s+falida|falid[ao]s?|falencia|liquidacao\s+(extra)?judicial)(?![a-z0-9])'
    OR mc.fold(p_name) ~ '(^|[^a-z0-9])(ltda|s\s*/\s*a|s\.a\.?|sa|eireli|epp|me)\.?\s*-?\s*em\s+liquidacao(?![a-z0-9])',
    false)
$$;
REVOKE ALL ON FUNCTION mc.name_indicates_winding_up(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.name_indicates_winding_up(text) TO mc_app, mc_worker;

-- ---------------------------------------------------------------------------------------------------
-- Guarda: aprovar, publicar ou renomear um perfil aprovado/no ar com nome de empresa em encerramento
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.businesses_winding_up_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = mc, public, pg_temp AS $$
DECLARE
  v_check boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_check := NEW.status = 'publicado' OR NEW.approved_at IS NOT NULL;
  ELSE
    v_check := (NEW.status = 'publicado' AND OLD.status <> 'publicado')                -- entra no ar
            OR (NEW.approved_at IS NOT NULL AND OLD.approved_at IS NULL)               -- é aprovado
            OR (NEW.name IS DISTINCT FROM OLD.name                                     -- renomeado já aprovado/no ar
                AND (NEW.status = 'publicado' OR (NEW.status = 'em_revisao' AND NEW.approved_at IS NOT NULL)));
  END IF;
  IF v_check AND mc.name_indicates_winding_up(NEW.name) THEN
    RAISE EXCEPTION 'revisao:nome_indica_encerramento' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION mc.businesses_winding_up_guard() FROM PUBLIC;

CREATE TRIGGER businesses_winding_up BEFORE INSERT OR UPDATE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.businesses_winding_up_guard();

-- ---------------------------------------------------------------------------------------------------
-- Histórico: o importador também registra (quando arquiva um candidato que saiu da fonte)
-- ---------------------------------------------------------------------------------------------------
ALTER TABLE mc.business_history
  DROP CONSTRAINT business_history_actor_role_check,
  ADD CONSTRAINT business_history_actor_role_check CHECK (actor_role IN ('proprietario', 'moderacao', 'importador'));

-- ---------------------------------------------------------------------------------------------------
-- Retirada pelo importador
-- ---------------------------------------------------------------------------------------------------
-- p_reason: 'situacao_nao_ativa' | 'nome_indica_encerramento'. Devolve quantos candidatos foram arquivados.
CREATE FUNCTION mc.import_withdraw(p_city uuid, p_source text, p_reason text, p_cnpjs text[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_n    integer;
  v_text text;
BEGIN
  IF p_reason IS NULL OR p_reason NOT IN ('situacao_nao_ativa', 'nome_indica_encerramento') THEN
    RAISE EXCEPTION 'importacao:motivo_invalido';
  END IF;
  IF p_source IS NULL OR p_source NOT IN ('receita_federal', 'sintetico') THEN
    RAISE EXCEPTION 'importacao:origem_invalida';
  END IF;
  IF p_city IS NULL OR coalesce(cardinality(p_cnpjs), 0) > 5000 THEN RAISE EXCEPTION 'importacao:lote_invalido'; END IF;
  IF coalesce(cardinality(p_cnpjs), 0) = 0 THEN RETURN 0; END IF;
  v_text := CASE p_reason
    WHEN 'nome_indica_encerramento' THEN 'A importação retirou o candidato: o nome indica empresa falida ou em liquidação.'
    ELSE 'A importação retirou o candidato: a empresa não está mais ativa na fonte.'
  END;

  WITH gone AS (
    UPDATE mc.businesses b SET status = 'arquivado'
     WHERE b.city_id = p_city AND b.source = p_source AND b.cnpj = ANY (p_cnpjs)
       AND b.status = 'importado' AND b.approved_at IS NULL AND b.claim_status = 'nao_reivindicado'
    RETURNING b.id, b.city_id
  ), hist AS (
    INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
    SELECT g.id, g.city_id, NULL, 'importador', 'arquivamento', v_text, jsonb_build_object('retirado_pela_importacao', p_reason)
      FROM gone g
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM hist;

  IF v_n > 0 THEN
    INSERT INTO mc.audit_logs (actor_kind, city_id, action, object_type, metadata)
    VALUES ('sistema', p_city, 'importacao_retirou_candidatos', 'businesses',
            jsonb_build_object('motivo', p_reason, 'origem', p_source, 'quantidade', v_n));
  END IF;
  RETURN v_n;
END
$$;
REVOKE ALL ON FUNCTION mc.import_withdraw(uuid, text, text, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.import_withdraw(uuid, text, text, text[]) TO mc_worker;

-- ---------------------------------------------------------------------------------------------------
-- Saneamento dos candidatos já gravados (só os que ninguém tocou; com histórico e um registro por cidade)
-- ---------------------------------------------------------------------------------------------------
WITH gone AS (
  UPDATE mc.businesses b SET status = 'arquivado'
   WHERE b.status = 'importado' AND b.approved_at IS NULL AND b.claim_status = 'nao_reivindicado'
     AND b.source IN ('receita_federal', 'sintetico') AND mc.name_indicates_winding_up(b.name)
  RETURNING b.id, b.city_id
), hist AS (
  INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
  SELECT g.id, g.city_id, NULL, 'importador', 'arquivamento',
         'A importação retirou o candidato: o nome indica empresa falida ou em liquidação.',
         jsonb_build_object('retirado_pela_importacao', 'nome_indica_encerramento')
    FROM gone g
  RETURNING city_id
)
INSERT INTO mc.audit_logs (actor_kind, city_id, action, object_type, metadata)
SELECT 'sistema', h.city_id, 'importacao_retirou_candidatos', 'businesses',
       jsonb_build_object('motivo', 'nome_indica_encerramento', 'quantidade', count(*), 'migracao', '0020')
  FROM hist h
 GROUP BY h.city_id;
