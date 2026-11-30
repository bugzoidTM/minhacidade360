-- 0022 — "Cadastrar minha empresa": inclusão pelo próprio dono (F1-08a). Decisão do dono (29/11/2026): MEI só vai ao ar
-- quando o PRÓPRIO dono pedir — e quem não veio da Receita também precisa de uma porta de entrada.
--
--  * `mc.business_request`: pessoa com conta informa a empresa (nome, CNPJ, categoria, endereço comercial — e se ele
--    aparece —, contatos e descrição). Nasce um pedido de posse do tipo `inclusao`, com os mesmos documentos cifrados,
--    a mesma fila e a mesma decisão da reivindicação (0014). A empresa nova fica `em_revisao`, de origem `comerciante`,
--    sinalizada `cadastro_pelo_dono` e INVISÍVEL até a decisão.
--  * Se o CNPJ já é de um candidato da cidade (importado, ainda fora do ar e sem dono), o pedido vira a reivindicação
--    desse candidato (tipo `posse`). Se já está no ar, devolve o endereço do perfil (reivindique por lá).
--  * Aprovar um pedido de inclusão aprova também a empresa para publicação (vai ao ar se a cidade está aberta, ou na
--    abertura da cidade). Rejeitar ou cancelar arquiva a empresa nova (nada fica pendurado na fila).
--  * Vale para cidade aberta e em preparação (onboarding antes de abrir) — nunca cidade de teste.

ALTER TABLE mc.claims
  ADD COLUMN kind text NOT NULL DEFAULT 'posse' CHECK (kind IN ('posse', 'inclusao'));

-- ---------------------------------------------------------------------------------------------------
-- Pedido de inclusão
-- ---------------------------------------------------------------------------------------------------
-- p_address: {street, number, complement, neighborhood, postalCode, publish} ou null.
-- p_contacts: [{channel, value}] (até 5; a API já validou o formato de cada um). Contato informado pelo dono é público.
-- Devolve {status: 'criado'|'reivindicacao'|'ja_no_guia', claim_id, business_slug}.
CREATE FUNCTION mc.business_request(
  p_city text, p_name text, p_slug text, p_cnpj text, p_category text, p_address jsonb, p_contacts jsonb,
  p_description text, p_relationship text, p_message text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, public, pg_temp AS $$
DECLARE
  v_user     uuid := mc.current_user_id();
  c          mc.cities%ROWTYPE;
  b          mc.businesses%ROWTYPE;
  v_name     text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_cat      uuid;
  v_slug     text;
  v_n        integer := 1;
  v_biz      uuid;
  v_claim    uuid;
  v_publish  boolean := coalesce((p_address ->> 'publish')::boolean, false);
  v_street   text := NULLIF(btrim(p_address ->> 'street'), '');
  v_hood     text := NULLIF(btrim(p_address ->> 'neighborhood'), '');
  v_cep      text := NULLIF(regexp_replace(coalesce(p_address ->> 'postalCode', ''), '\D', '', 'g'), '');
  v_contacts integer := coalesce(jsonb_array_length(p_contacts), 0);
  ct         jsonb;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM mc.users WHERE id = v_user AND status = 'ativo' AND kind = 'humano') THEN
    RAISE EXCEPTION 'inclusao:nao_autenticado';
  END IF;
  SELECT * INTO c FROM mc.cities WHERE slug = p_city AND status IN ('publica', 'preparacao') AND NOT is_test;
  IF NOT FOUND THEN RAISE EXCEPTION 'inclusao:cidade_indisponivel'; END IF;
  IF p_relationship IS NULL OR p_relationship NOT IN ('proprietario', 'socio', 'representante_legal') THEN
    RAISE EXCEPTION 'inclusao:vinculo_invalido';
  END IF;
  IF p_cnpj IS NULL OR p_cnpj !~ '^[0-9A-Z]{14}$' THEN RAISE EXCEPTION 'inclusao:cnpj_invalido'; END IF;
  IF length(coalesce(p_message, '')) > 1000 OR length(coalesce(p_description, '')) > 1000 THEN
    RAISE EXCEPTION 'inclusao:texto_longo';
  END IF;
  IF (SELECT count(*) FROM mc.claims WHERE user_id = v_user AND status = 'pendente') >= 5 THEN
    RAISE EXCEPTION 'inclusao:limite_usuario';
  END IF;
  IF EXISTS (SELECT 1 FROM mc.suppressions s WHERE s.cnpj = p_cnpj) THEN
    RAISE EXCEPTION 'inclusao:fale_com_suporte';
  END IF;

  -- O CNPJ já existe?
  SELECT * INTO b FROM mc.businesses WHERE cnpj = p_cnpj FOR UPDATE;
  IF FOUND THEN
    IF b.city_id <> c.id THEN RAISE EXCEPTION 'inclusao:outra_cidade'; END IF;
    IF b.status = 'publicado' THEN
      RETURN jsonb_build_object('status', 'ja_no_guia', 'business_slug', b.slug);
    END IF;
    IF b.status = 'arquivado' THEN RAISE EXCEPTION 'inclusao:fale_com_suporte'; END IF;
    IF b.claim_status IN ('verificado', 'reivindicado') THEN RAISE EXCEPTION 'inclusao:ja_tem_dono'; END IF;
    IF EXISTS (SELECT 1 FROM mc.claims WHERE user_id = v_user AND business_id = b.id AND status = 'pendente') THEN
      RAISE EXCEPTION 'inclusao:ja_pendente';
    END IF;
    IF (SELECT count(*) FROM mc.claims WHERE business_id = b.id AND status = 'pendente') >= 3 THEN
      RAISE EXCEPTION 'inclusao:limite_empresa';
    END IF;
    INSERT INTO mc.claims (business_id, city_id, user_id, relationship, message, kind)
    VALUES (b.id, c.id, v_user, p_relationship, NULLIF(btrim(p_message), ''), 'posse')
    RETURNING id INTO v_claim;
    PERFORM mc.claim_refresh_business(b.id, 'nao_reivindicado');
    INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
    VALUES (v_user, 'usuario', c.id, 'candidato_reivindicado_pelo_dono', 'businesses', b.id::text, '{}'::jsonb);
    RETURN jsonb_build_object('status', 'reivindicacao', 'claim_id', v_claim, 'business_slug', b.slug);
  END IF;

  -- Empresa nova
  IF length(v_name) < 2 OR length(v_name) > 120 THEN RAISE EXCEPTION 'inclusao:nome_invalido'; END IF;
  IF mc.name_indicates_winding_up(v_name) THEN RAISE EXCEPTION 'inclusao:nome_indica_encerramento'; END IF;
  SELECT id INTO v_cat FROM mc.categories WHERE slug = p_category AND status = 'ativa';
  IF v_cat IS NULL THEN RAISE EXCEPTION 'inclusao:categoria_invalida'; END IF;
  IF v_cep IS NOT NULL AND v_cep !~ '^\d{8}$' THEN RAISE EXCEPTION 'inclusao:endereco_invalido'; END IF;
  IF v_publish AND v_street IS NULL AND v_hood IS NULL THEN RAISE EXCEPTION 'inclusao:endereco_invalido'; END IF;
  IF v_contacts > 5 THEN RAISE EXCEPTION 'inclusao:contatos_demais'; END IF;
  -- Perfil sem endereço público nem contato não ajuda ninguém (mesma regra da aprovação, 0016).
  IF NOT v_publish AND v_contacts = 0 THEN RAISE EXCEPTION 'inclusao:sem_conteudo'; END IF;
  IF p_slug IS NULL OR p_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(p_slug) > 80 THEN
    RAISE EXCEPTION 'inclusao:nome_invalido';
  END IF;

  v_slug := p_slug;
  WHILE EXISTS (SELECT 1 FROM mc.businesses WHERE city_id = c.id AND slug = v_slug) LOOP
    v_n := v_n + 1;
    v_slug := p_slug || '-' || v_n;
  END LOOP;

  INSERT INTO mc.businesses (city_id, cnpj, name, slug, status, claim_status, source, description, import_flags)
  VALUES (c.id, p_cnpj, v_name, v_slug, 'em_revisao', 'reivindicacao_pendente', 'comerciante',
          NULLIF(btrim(p_description), ''), ARRAY['cadastro_pelo_dono'])
  RETURNING id INTO v_biz;
  INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES (v_biz, c.id, v_cat, true);
  IF p_address IS NOT NULL AND (v_street IS NOT NULL OR v_hood IS NOT NULL OR v_cep IS NOT NULL) THEN
    INSERT INTO mc.business_locations
      (business_id, city_id, street, number, complement, neighborhood, postal_code, precision, source, visibility)
    VALUES (v_biz, c.id, v_street, NULLIF(btrim(p_address ->> 'number'), ''),
            NULLIF(btrim(p_address ->> 'complement'), ''), v_hood, v_cep, 'desconhecida', 'comerciante',
            CASE WHEN v_publish THEN 'publica' ELSE 'privada' END::mc.visibility);
  END IF;
  FOR ct IN SELECT * FROM jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) LOOP
    INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source)
    VALUES (v_biz, c.id, (ct ->> 'channel')::mc.contact_channel, btrim(ct ->> 'value'), 'publica', 'comerciante')
    ON CONFLICT DO NOTHING;
  END LOOP;

  INSERT INTO mc.claims (business_id, city_id, user_id, relationship, message, kind)
  VALUES (v_biz, c.id, v_user, p_relationship, NULLIF(btrim(p_message), ''), 'inclusao')
  RETURNING id INTO v_claim;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (v_user, 'usuario', c.id, 'empresa_cadastrada_pelo_dono', 'businesses', v_biz::text, '{}'::jsonb);
  RETURN jsonb_build_object('status', 'criado', 'claim_id', v_claim, 'business_slug', v_slug);
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Decisão: a da 0014, mais o destino da empresa NOVA (aprovar = aprovada para publicação; rejeitar = arquivada).
-- ---------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION mc.claim_decide(p_claim uuid, p_approve boolean, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor uuid := mc.current_user_id();
  c mc.claims%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_public boolean;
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
    -- Empresa NOVA (cadastrada pelo dono): aprovada para publicação junto; no ar já se a cidade está aberta.
    IF c.kind = 'inclusao' THEN
      v_public := mc.city_is_public(c.city_id);
      UPDATE mc.businesses SET approved_at = now(), approved_by = v_actor
       WHERE id = c.business_id AND status = 'em_revisao' AND approved_at IS NULL;
      IF v_public THEN
        UPDATE mc.businesses SET status = 'publicado' WHERE id = c.business_id AND status = 'em_revisao';
      END IF;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
      VALUES (c.business_id, c.city_id, v_actor, 'moderacao', CASE WHEN v_public THEN 'publicacao' ELSE 'aprovacao' END,
              v_reason, jsonb_build_object('cadastro_pelo_dono', true));
    END IF;
  ELSE
    IF v_reason IS NULL OR length(v_reason) < 10 THEN RAISE EXCEPTION 'claim:motivo_obrigatorio'; END IF;
    UPDATE mc.claims SET status = 'rejeitada', decided_by = v_actor, decided_at = now(), decision_reason = v_reason
     WHERE id = c.id;
    PERFORM mc.claim_refresh_business(c.business_id, 'rejeitado');
    PERFORM mc.business_request_close(c, v_actor, v_reason);
  END IF;
END
$$;

-- Empresa nova cujo pedido foi rejeitado/cancelado (e sem outro pedido aberto) é arquivada, com histórico.
CREATE FUNCTION mc.business_request_close(c mc.claims, p_actor uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF c.kind <> 'inclusao' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM mc.claims WHERE business_id = c.business_id AND status = 'pendente') THEN RETURN; END IF;
  UPDATE mc.businesses SET status = 'arquivado'
   WHERE id = c.business_id AND status = 'em_revisao' AND approved_at IS NULL;
  IF FOUND THEN
    INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
    VALUES (c.business_id, c.city_id, p_actor,
            CASE WHEN p_actor = c.user_id THEN 'proprietario' ELSE 'moderacao' END, 'arquivamento',
            coalesce(p_reason, 'Pedido de inclusão cancelado por quem pediu.'),
            jsonb_build_object('pedido_de_inclusao', CASE WHEN p_actor = c.user_id THEN 'cancelado' ELSE 'rejeitado' END));
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION mc.claim_cancel(p_claim uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  c mc.claims%ROWTYPE;
BEGIN
  UPDATE mc.claims SET status = 'cancelada', decided_at = now()
   WHERE id = p_claim AND user_id = v_user AND status = 'pendente'
  RETURNING * INTO c;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim:nao_encontrado'; END IF;
  DELETE FROM mc.claim_evidence WHERE claim_id = p_claim; -- minimização: some junto com o pedido cancelado
  PERFORM mc.claim_refresh_business(c.business_id, 'nao_reivindicado');
  PERFORM mc.business_request_close(c, v_user, NULL);
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Listagens com o tipo do pedido e se a empresa está no ar (a página do perfil só existe se estiver).
-- ---------------------------------------------------------------------------------------------------
DROP FUNCTION mc.claim_list(text, uuid, text, integer, timestamptz, uuid);
CREATE FUNCTION mc.claim_list(p_scope text, p_city uuid, p_status text, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE (
  id uuid, status text, relationship text, message text, decision_reason text,
  created_at timestamptz, decided_at timestamptz,
  business_id uuid, business_slug text, business_name text, city_slug text,
  requester_name text, requester_email text, evidence_count integer,
  cursor_at text, kind text, business_public boolean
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
         to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
         c.kind,
         (b.status = 'publicado' AND ci.status = 'publica' AND NOT ci.is_test)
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
  requester_name text, requester_email text, evidence_count integer, is_staff boolean,
  kind text, business_public boolean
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
         mc.can('claim.decide', c.city_id),
         c.kind,
         (b.status = 'publicado' AND ci.status = 'publica' AND NOT ci.is_test)
    FROM mc.claims c
    JOIN mc.businesses b ON b.id = c.business_id
    JOIN mc.cities ci ON ci.id = c.city_id
    JOIN mc.users u ON u.id = c.user_id
   WHERE c.id = p_claim AND (c.user_id = v_user OR mc.can('claim.decide', c.city_id));
END
$$;

REVOKE ALL ON FUNCTION mc.business_request(text, text, text, text, text, jsonb, jsonb, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.business_request_close(mc.claims, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.claim_list(text, uuid, text, integer, timestamptz, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION mc.claim_get(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  mc.business_request(text, text, text, text, text, jsonb, jsonb, text, text, text),
  mc.claim_list(text, uuid, text, integer, timestamptz, uuid), mc.claim_get(uuid)
TO mc_app;

-- ---------------------------------------------------------------------------------------------------
-- Onde dá para cadastrar empresa: cidades abertas e em preparação (nunca de teste). Só nome/UF — a página da
-- cidade em preparação continua 404.
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.onboarding_cities() RETURNS TABLE (slug text, name text, uf text, open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT c.slug, c.name, c.uf, c.status = 'publica'
    FROM mc.cities c
   WHERE c.status IN ('publica', 'preparacao') AND NOT c.is_test
   ORDER BY c.name
$$;
REVOKE ALL ON FUNCTION mc.onboarding_cities() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.onboarding_cities() TO mc_app;
