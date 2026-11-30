-- Desfaz 0022: volta a decisão, o cancelamento e as listagens da 0014. Empresas já cadastradas pelo dono continuam
-- como estão (o histórico e o pedido registram a origem).
DROP FUNCTION mc.onboarding_cities();
DROP FUNCTION mc.business_request(text, text, text, text, text, jsonb, jsonb, text, text, text);

CREATE OR REPLACE FUNCTION mc.claim_decide(p_claim uuid, p_approve boolean, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor uuid := mc.current_user_id();
  c mc.claims%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  SELECT * INTO c FROM mc.claims WHERE id = p_claim FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim:nao_encontrado'; END IF;
  IF v_actor IS NULL OR NOT mc.can('claim.decide', c.city_id) THEN RAISE EXCEPTION 'claim:sem_permissao'; END IF;
  IF c.user_id = v_actor THEN RAISE EXCEPTION 'claim:proprio_pedido'; END IF;
  IF c.status <> 'pendente' THEN RAISE EXCEPTION 'claim:ja_decidido'; END IF;

  IF p_approve THEN
    IF NOT EXISTS (SELECT 1 FROM mc.claim_evidence WHERE claim_id = c.id) THEN
      RAISE EXCEPTION 'claim:sem_evidencia';
    END IF;
    UPDATE mc.claims SET status = 'aprovada', decided_by = v_actor, decided_at = now(), decision_reason = v_reason
     WHERE id = c.id;
    INSERT INTO mc.memberships (user_id, role, city_id, business_id, granted_by)
    VALUES (c.user_id, 'proprietario', c.city_id, c.business_id, v_actor)
    ON CONFLICT (user_id, role, city_id, business_id) DO UPDATE SET status = 'ativo', granted_by = EXCLUDED.granted_by;
    UPDATE mc.businesses SET claim_status = 'verificado' WHERE id = c.business_id;
    UPDATE mc.claims
       SET status = 'rejeitada', decided_by = v_actor, decided_at = now(),
           decision_reason = 'Outro pedido para esta empresa foi aprovado.'
     WHERE business_id = c.business_id AND status = 'pendente';
  ELSE
    IF v_reason IS NULL OR length(v_reason) < 10 THEN RAISE EXCEPTION 'claim:motivo_obrigatorio'; END IF;
    UPDATE mc.claims SET status = 'rejeitada', decided_by = v_actor, decided_at = now(), decision_reason = v_reason
     WHERE id = c.id;
    PERFORM mc.claim_refresh_business(c.business_id, 'rejeitado');
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION mc.claim_cancel(p_claim uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  v_business uuid;
BEGIN
  UPDATE mc.claims SET status = 'cancelada', decided_at = now()
   WHERE id = p_claim AND user_id = v_user AND status = 'pendente'
  RETURNING business_id INTO v_business;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim:nao_encontrado'; END IF;
  DELETE FROM mc.claim_evidence WHERE claim_id = p_claim; -- minimização: some junto com o pedido cancelado
  PERFORM mc.claim_refresh_business(v_business, 'nao_reivindicado');
END
$$;

DROP FUNCTION mc.business_request_close(mc.claims, uuid, text);
DROP FUNCTION mc.claim_list(text, uuid, text, integer, timestamptz, uuid);
CREATE FUNCTION mc.claim_list(p_scope text, p_city uuid, p_status text, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE (
  id uuid, status text, relationship text, message text, decision_reason text,
  created_at timestamptz, decided_at timestamptz,
  business_id uuid, business_slug text, business_name text, city_slug text,
  requester_name text, requester_email text, evidence_count integer,
  -- horário do pedido com MICROssegundos, em texto: o cursor de paginação precisa dele inteiro (um Date do
  -- JavaScript trunca para milissegundos e a linha seguinte ao cursor reapareceria).
  cursor_at text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'claim:nao_autenticado'; END IF;
  IF p_scope = 'queue' THEN
    IF NOT mc.can('claim.decide', p_city) THEN RAISE EXCEPTION 'claim:sem_permissao'; END IF;
  ELSIF p_scope <> 'mine' THEN
    RAISE EXCEPTION 'claim:escopo_invalido';
  END IF;
  RETURN QUERY
  SELECT c.id, c.status::text, c.relationship, c.message, c.decision_reason, c.created_at, c.decided_at,
         b.id, b.slug, b.name, ci.slug,
         CASE WHEN p_scope = 'queue' THEN u.display_name END,
         CASE WHEN p_scope = 'queue' THEN u.email END,
         (SELECT count(*)::integer FROM mc.claim_evidence e WHERE e.claim_id = c.id),
         to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    FROM mc.claims c
    JOIN mc.businesses b ON b.id = c.business_id
    JOIN mc.cities ci ON ci.id = c.city_id
    JOIN mc.users u ON u.id = c.user_id
   WHERE (CASE WHEN p_scope = 'queue' THEN c.city_id = p_city ELSE c.user_id = v_user END)
     AND (p_status IS NULL OR c.status::text = p_status)
     AND (p_after_at IS NULL OR (c.created_at, c.id) > (p_after_at, p_after_id))
   ORDER BY c.created_at, c.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

DROP FUNCTION mc.claim_get(uuid);
CREATE FUNCTION mc.claim_get(p_claim uuid)
RETURNS TABLE (
  id uuid, status text, relationship text, message text, decision_reason text,
  created_at timestamptz, decided_at timestamptz,
  business_id uuid, business_slug text, business_name text, city_slug text,
  requester_name text, requester_email text, evidence_count integer, is_staff boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'claim:nao_autenticado'; END IF;
  RETURN QUERY
  SELECT c.id, c.status::text, c.relationship, c.message, c.decision_reason, c.created_at, c.decided_at,
         b.id, b.slug, b.name, ci.slug,
         CASE WHEN mc.can('claim.decide', c.city_id) THEN u.display_name END,
         CASE WHEN mc.can('claim.decide', c.city_id) THEN u.email END,
         (SELECT count(*)::integer FROM mc.claim_evidence e WHERE e.claim_id = c.id),
         mc.can('claim.decide', c.city_id)
    FROM mc.claims c
    JOIN mc.businesses b ON b.id = c.business_id
    JOIN mc.cities ci ON ci.id = c.city_id
    JOIN mc.users u ON u.id = c.user_id
   WHERE c.id = p_claim AND (c.user_id = v_user OR mc.can('claim.decide', c.city_id));
END
$$;

REVOKE ALL ON FUNCTION mc.claim_list(text, uuid, text, integer, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.claim_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.claim_list(text, uuid, text, integer, timestamptz, uuid), mc.claim_get(uuid) TO mc_app;

ALTER TABLE mc.claims DROP COLUMN kind;
