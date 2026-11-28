-- 0014 — Reivindicação de perfil (F1-05b). PRD: "o proprietário solicita, comprova o vínculo, o moderador aprova
-- ou rejeita; ninguém assume um perfil por mero conhecimento do CNPJ".
--
-- Desenho: as tabelas só têm política de LEITURA (o próprio solicitante e a moderação da cidade). Toda escrita
-- passa por funções SECURITY DEFINER que conferem quem pergunta (`mc.current_user_id()`/`mc.can()`), aplicam as
-- regras de negócio e mudam tudo na MESMA transação: pedido, vínculo (membership), selo da empresa e auditoria.
-- Assim não existe caminho em que o dono ganha o perfil sem a decisão de um moderador com o poder da cidade.
--
-- Estados do selo da empresa: pedido aberto → `reivindicacao_pendente`; aprovado (com evidência) → `verificado`;
-- rejeitado/cancelado sem outros pedidos → `rejeitado`/`nao_reivindicado`. (`reivindicado` fica para caminhos
-- mais leves da F2, sem prova documental.)
-- Erros de negócio saem como mensagens estáveis `claim:<motivo>` (a API traduz para HTTP e texto ao usuário).

CREATE TYPE mc.claim_request_status AS ENUM ('pendente', 'aprovada', 'rejeitada', 'cancelada');

CREATE TABLE mc.claims (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      uuid NOT NULL,
  city_id          uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  -- Só vínculos que dão o controle do perfil. Funcionário/colaborador entra depois, convidado pelo dono.
  relationship     text NOT NULL CHECK (relationship IN ('proprietario', 'socio', 'representante_legal')),
  message          text CHECK (message IS NULL OR length(message) <= 1000),
  status           mc.claim_request_status NOT NULL DEFAULT 'pendente',
  decided_by       uuid REFERENCES mc.users (id) ON DELETE SET NULL,
  decided_at       timestamptz,
  -- Visível ao solicitante: explicar o que faltou, sem tom de acusação.
  decision_reason  text CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  CONSTRAINT claims_rejected_has_reason CHECK (status <> 'rejeitada' OR decision_reason IS NOT NULL)
);
-- Um pedido aberto por pessoa e empresa.
CREATE UNIQUE INDEX claims_one_open_per_user_business ON mc.claims (business_id, user_id) WHERE status = 'pendente';
CREATE INDEX claims_queue_idx ON mc.claims (city_id, status, created_at, id);
CREATE INDEX claims_user_idx ON mc.claims (user_id, created_at DESC);
CREATE TRIGGER claims_updated_at BEFORE UPDATE ON mc.claims
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

-- Evidências: documentos sensíveis (contrato social, documento com foto...). A API as CIFRA antes de gravar
-- (AES-256-GCM, chave fora do banco): dump ou backup do banco não expõem o conteúdo. Nunca são públicas.
CREATE TABLE mc.claim_evidence (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  claim_id      uuid NOT NULL REFERENCES mc.claims (id) ON DELETE CASCADE,
  city_id       uuid NOT NULL,
  filename      text NOT NULL CHECK (length(filename) BETWEEN 1 AND 120),
  content_type  text NOT NULL CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes    integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 2097152),
  data          bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 2097152 + 64),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX claim_evidence_claim_idx ON mc.claim_evidence (claim_id);

ALTER TABLE mc.claims         ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.claim_evidence ENABLE ROW LEVEL SECURITY;

-- Leitura: o próprio solicitante e a moderação da cidade (permissão `claim.decide`). Escrita: nenhuma política.
CREATE POLICY claims_own_read ON mc.claims FOR SELECT TO mc_app
  USING (user_id = mc.current_user_id());
CREATE POLICY claims_staff_read ON mc.claims FOR SELECT TO mc_app
  USING (mc.can('claim.decide', city_id));
CREATE POLICY claim_evidence_read ON mc.claim_evidence FOR SELECT TO mc_app
  USING (EXISTS (SELECT 1 FROM mc.claims c WHERE c.id = claim_id));
GRANT SELECT ON mc.claims, mc.claim_evidence TO mc_app;

-- Auditoria sem texto livre nem nome de arquivo: só o que decide o caso.
CREATE TRIGGER claims_audit AFTER INSERT OR UPDATE OR DELETE ON mc.claims
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('status', 'user_id', 'business_id', 'relationship', 'decided_by');
CREATE TRIGGER claim_evidence_audit AFTER INSERT OR DELETE ON mc.claim_evidence
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('claim_id', 'content_type', 'size_bytes');

-- ---------------------------------------------------------------------------------------------------
-- Funções
-- ---------------------------------------------------------------------------------------------------

-- Interna: acerta o selo da empresa depois que um pedido sai de "pendente".
-- p_when_none = selo quando NÃO restam pedidos abertos (nao_reivindicado após cancelar, rejeitado após rejeitar).
CREATE FUNCTION mc.claim_refresh_business(p_business uuid, p_when_none mc.claim_status) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_current mc.claim_status;
BEGIN
  SELECT claim_status INTO v_current FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF v_current IN ('verificado', 'reivindicado') THEN RETURN; END IF; -- já tem responsável: não rebaixar
  IF EXISTS (SELECT 1 FROM mc.claims WHERE business_id = p_business AND status = 'pendente') THEN
    IF v_current <> 'reivindicacao_pendente' THEN
      UPDATE mc.businesses SET claim_status = 'reivindicacao_pendente' WHERE id = p_business;
    END IF;
  ELSIF v_current = 'reivindicacao_pendente' THEN
    UPDATE mc.businesses SET claim_status = p_when_none WHERE id = p_business;
  END IF;
END
$$;

CREATE FUNCTION mc.claim_create(p_business uuid, p_relationship text, p_message text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  v_city uuid;
  v_status mc.claim_status;
  v_id uuid;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM mc.users WHERE id = v_user AND status = 'ativo' AND kind = 'humano') THEN
    RAISE EXCEPTION 'claim:nao_autenticado';
  END IF;
  -- Só se reivindica o que é PÚBLICO (o fluxo nasce na página do perfil) — e a linha fica travada contra corrida.
  SELECT b.city_id, b.claim_status INTO v_city, v_status
    FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id
   WHERE b.id = p_business AND b.status = 'publicado' AND c.status = 'publica' AND NOT c.is_test
     FOR UPDATE OF b;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim:empresa_indisponivel'; END IF;
  IF p_relationship NOT IN ('proprietario', 'socio', 'representante_legal') THEN
    RAISE EXCEPTION 'claim:vinculo_invalido';
  END IF;
  IF v_status IN ('verificado', 'reivindicado') THEN RAISE EXCEPTION 'claim:ja_reivindicada'; END IF;
  IF EXISTS (SELECT 1 FROM mc.memberships WHERE user_id = v_user AND business_id = p_business AND status = 'ativo') THEN
    RAISE EXCEPTION 'claim:ja_vinculado';
  END IF;
  IF EXISTS (SELECT 1 FROM mc.claims WHERE user_id = v_user AND business_id = p_business AND status = 'pendente') THEN
    RAISE EXCEPTION 'claim:ja_pendente';
  END IF;
  IF (SELECT count(*) FROM mc.claims WHERE user_id = v_user AND status = 'pendente') >= 5 THEN
    RAISE EXCEPTION 'claim:limite_usuario';
  END IF;
  IF (SELECT count(*) FROM mc.claims WHERE business_id = p_business AND status = 'pendente') >= 3 THEN
    RAISE EXCEPTION 'claim:limite_empresa';
  END IF;

  INSERT INTO mc.claims (business_id, city_id, user_id, relationship, message)
  VALUES (p_business, v_city, v_user, p_relationship, NULLIF(btrim(p_message), ''))
  RETURNING id INTO v_id;
  PERFORM mc.claim_refresh_business(p_business, 'nao_reivindicado');
  RETURN v_id;
END
$$;

CREATE FUNCTION mc.claim_cancel(p_claim uuid) RETURNS void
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

CREATE FUNCTION mc.claim_add_evidence(p_claim uuid, p_filename text, p_type text, p_size integer, p_data bytea)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  v_city uuid;
  v_id uuid;
BEGIN
  SELECT city_id INTO v_city FROM mc.claims
   WHERE id = p_claim AND user_id = v_user AND status = 'pendente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'claim:nao_encontrado'; END IF;
  IF (SELECT count(*) FROM mc.claim_evidence WHERE claim_id = p_claim) >= 3 THEN
    RAISE EXCEPTION 'claim:limite_evidencias';
  END IF;
  INSERT INTO mc.claim_evidence (claim_id, city_id, filename, content_type, size_bytes, data)
  VALUES (p_claim, v_city, p_filename, p_type, p_size, p_data) RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- Decisão da moderação. Aprovar exige: poder `claim.decide` NA CIDADE, pelo menos uma evidência, e que quem
-- decide não seja o próprio solicitante. Aprovar cria o vínculo de proprietário e o selo `verificado` na mesma
-- transação; os demais pedidos abertos da empresa são encerrados com motivo.
CREATE FUNCTION mc.claim_decide(p_claim uuid, p_approve boolean, p_reason text) RETURNS void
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

-- Listagens. O e-mail e o nome do solicitante só saem para a moderação (a tabela `users` é fechada para ela).
-- p_scope: 'mine' (meus pedidos) | 'queue' (fila da cidade; exige claim.decide).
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

-- Um pedido (para o solicitante ou para a moderação da cidade do pedido).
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

-- Manutenção (só o dono do esquema, via CLI): apaga as evidências de pedidos decididos há mais de N dias.
CREATE FUNCTION mc.claims_purge_evidence(p_days integer) RETURNS integer
LANGUAGE sql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  WITH gone AS (
    DELETE FROM mc.claim_evidence e USING mc.claims c
     WHERE c.id = e.claim_id AND c.status <> 'pendente' AND c.decided_at < now() - make_interval(days => p_days)
    RETURNING 1)
  SELECT count(*)::integer FROM gone
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace AND p.proname IN ('claim_refresh_business','claim_create','claim_cancel','claim_add_evidence','claim_decide','claim_list','claim_get','claims_purge_evidence')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  -- o que a API pode chamar (a limpeza e o auxiliar interno ficam fora)
  GRANT EXECUTE ON FUNCTION
    mc.claim_create(uuid, text, text), mc.claim_cancel(uuid),
    mc.claim_add_evidence(uuid, text, text, integer, bytea), mc.claim_decide(uuid, boolean, text),
    mc.claim_list(text, uuid, text, integer, timestamptz, uuid), mc.claim_get(uuid)
  TO mc_app;
END
$$;
