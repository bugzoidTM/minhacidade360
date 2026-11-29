-- 0017 — Abertura da cidade publica os aprovados (F1-06d). Decidido pelo dono em 29/11/2026 (opção "a"):
-- uma ação ÚNICA do administrador (com 2º fator) abre a cidade e, na mesma transação, publica todos os perfis
-- aprovados pela moderação, devolvendo um relatório (quantos foram ao ar e quais foram recusados, e por quê).
--
--  * Só `city.manage` (administrador, que já exige 2º fator em `mc.can`). Motivo obrigatório; trilha em audit_logs
--    (o motivo é texto do próprio administrador sobre a cidade — sem dado de terceiros — e a trilha só é lida por
--    quem tem `audit.read`).
--  * Cada perfil passa de novo pelas regras de publicação (guarda da 0006 + conteúdo útil da 0016): o que falhar fica
--    aprovado-aguardando e entra no relatório — a abertura não é desfeita por um perfil.
--  * Prévia sem efeito (`city_open_preview`) para o administrador ver o resultado antes de confirmar.
--  * Volta atrás imediata: `city_suspend` tira a cidade inteira do ar (as visões públicas exigem cidade `publica`);
--    `city_open` reabre a partir de `suspensa`.
--  * Abrir a cidade continua sendo decisão EXPRESSA do dono; esta migração só cria o mecanismo.

-- Motivo de recusa de um perfil aprovado ao abrir a cidade (NULL = pode ir ao ar).
CREATE FUNCTION mc.business_open_problem(p_business uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM mc.suppressions s
                  WHERE s.business_id = b.id OR (b.cnpj IS NOT NULL AND s.cnpj = b.cnpj)) THEN 'suprimido'
    WHEN NOT EXISTS (SELECT 1 FROM mc.business_categories bc WHERE bc.business_id = b.id) THEN 'sem_categoria'
    WHEN NOT EXISTS (SELECT 1 FROM mc.business_locations l
                      WHERE l.business_id = b.id AND l.visibility = 'publica'
                        AND (l.street IS NOT NULL OR l.neighborhood IS NOT NULL OR l.postal_code IS NOT NULL))
     AND NOT EXISTS (SELECT 1 FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'publica')
      THEN 'sem_conteudo'
  END
    FROM mc.businesses b WHERE b.id = p_business
$$;

CREATE FUNCTION mc.city_open_preview(p_city uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  c mc.cities%ROWTYPE;
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'cidade:nao_autenticado'; END IF;
  SELECT * INTO c FROM mc.cities WHERE id = p_city;
  IF NOT FOUND OR NOT mc.can('city.manage', p_city) THEN RAISE EXCEPTION 'cidade:sem_permissao'; END IF;
  RETURN (
    WITH aprovados AS (
      SELECT b.id, b.slug, b.name, mc.business_open_problem(b.id) AS problema
        FROM mc.businesses b
       WHERE b.city_id = p_city AND b.status = 'em_revisao' AND b.approved_at IS NOT NULL
    )
    SELECT jsonb_build_object(
      'status', c.status::text,
      'is_test', c.is_test,
      'aprovados', (SELECT count(*) FROM aprovados),
      'prontos', (SELECT count(*) FROM aprovados WHERE problema IS NULL),
      'ja_publicados', (SELECT count(*) FROM mc.businesses WHERE city_id = p_city AND status = 'publicado'),
      'a_revisar', (SELECT count(*) FROM mc.businesses WHERE city_id = p_city
                      AND (status = 'importado' OR (status = 'em_revisao' AND approved_at IS NULL))),
      'problemas', coalesce((SELECT jsonb_agg(jsonb_build_object('slug', a.slug, 'name', a.name, 'motivo', a.problema)
                                              ORDER BY a.name)
                               FROM (SELECT * FROM aprovados WHERE problema IS NOT NULL ORDER BY name LIMIT 200) a),
                            '[]'::jsonb)
    )
  );
END
$$;

-- Abre (de `preparacao` ou `suspensa`) e publica os aprovados. Devolve o relatório.
CREATE FUNCTION mc.city_open(p_city uuid, p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor   uuid := mc.current_user_id();
  c         mc.cities%ROWTYPE;
  v_reason  text := NULLIF(btrim(p_reason), '');
  b         record;
  v_prob    text;
  v_ok      integer := 0;
  v_recusas jsonb := '[]'::jsonb;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'cidade:nao_autenticado'; END IF;
  SELECT * INTO c FROM mc.cities WHERE id = p_city FOR UPDATE;
  IF NOT FOUND OR NOT mc.can('city.manage', p_city) THEN RAISE EXCEPTION 'cidade:sem_permissao'; END IF;
  IF c.is_test OR c.status NOT IN ('preparacao', 'suspensa') THEN RAISE EXCEPTION 'cidade:nao_pode_abrir'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'cidade:motivo_obrigatorio';
  END IF;

  UPDATE mc.cities SET status = 'publica' WHERE id = c.id;

  FOR b IN
    SELECT x.id, x.slug, x.name, x.city_id FROM mc.businesses x
     WHERE x.city_id = c.id AND x.status = 'em_revisao' AND x.approved_at IS NOT NULL
     ORDER BY x.name, x.id
     FOR UPDATE OF x
  LOOP
    v_prob := mc.business_open_problem(b.id);
    IF v_prob IS NULL THEN
      BEGIN
        UPDATE mc.businesses SET status = 'publicado' WHERE id = b.id;
        INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
        VALUES (b.id, b.city_id, v_actor, 'moderacao', 'publicacao', v_reason, jsonb_build_object('abertura_da_cidade', true));
        v_ok := v_ok + 1;
      EXCEPTION WHEN check_violation THEN
        -- A guarda de publicação recusou (regra nova ou estado inesperado): fica aprovado-aguardando e entra no relatório.
        v_prob := 'recusado_pela_guarda';
      END;
    END IF;
    IF v_prob IS NOT NULL THEN
      v_recusas := v_recusas || jsonb_build_array(jsonb_build_object('slug', b.slug, 'name', b.name, 'motivo', v_prob));
    END IF;
  END LOOP;

  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (v_actor, 'usuario', c.id, 'cidade_aberta', 'cities', c.id::text,
          jsonb_build_object('de', c.status::text, 'publicados', v_ok, 'recusados', jsonb_array_length(v_recusas),
                             'motivo', v_reason));
  RETURN jsonb_build_object('status', 'publica', 'publicados', v_ok, 'recusados', v_recusas);
END
$$;

-- Tira a cidade INTEIRA do ar na hora (as visões públicas exigem cidade `publica`). Nada nos perfis muda: reabrir
-- devolve tudo como estava (mais os aprovados no meio tempo).
CREATE FUNCTION mc.city_suspend(p_city uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  c        mc.cities%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'cidade:nao_autenticado'; END IF;
  SELECT * INTO c FROM mc.cities WHERE id = p_city FOR UPDATE;
  IF NOT FOUND OR NOT mc.can('city.manage', p_city) THEN RAISE EXCEPTION 'cidade:sem_permissao'; END IF;
  IF c.status <> 'publica' THEN RAISE EXCEPTION 'cidade:nao_publica'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'cidade:motivo_obrigatorio';
  END IF;
  UPDATE mc.cities SET status = 'suspensa' WHERE id = c.id;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (v_actor, 'usuario', c.id, 'cidade_suspensa', 'cities', c.id::text, jsonb_build_object('motivo', v_reason));
END
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace
       AND p.proname IN ('business_open_problem', 'city_open_preview', 'city_open', 'city_suspend')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  GRANT EXECUTE ON FUNCTION mc.city_open_preview(uuid), mc.city_open(uuid, text), mc.city_suspend(uuid, text) TO mc_app;
END
$$;
