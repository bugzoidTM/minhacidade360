-- 0015 — Moderação, edição auditável do perfil, correções e denúncias (F1-06).
-- PRD: "edição auditável e despublicação imediata"; "correção, denúncia e reivindicação"; "proteção contra spam e abuso".
--
-- Mesmo desenho da 0014: as tabelas só têm política de LEITURA; toda escrita passa por funções SECURITY DEFINER que
-- conferem quem pergunta (`mc.current_user_id()`/`mc.can()`), aplicam as regras e gravam o fato E o rastro na mesma
-- transação. Erros de negócio saem como mensagens estáveis `<área>:<motivo>` (a API traduz para HTTP e texto).
--
-- Decisões:
--  * O dono (`business.edit_profile`) edita descrição, contatos e horários; endereço, nome e categoria mudam por
--    correção decidida pela moderação (não há geocodificação contratada: mexer no endereço sem refazer o pin deixaria
--    o mapa mentindo).
--  * `business_history` guarda ANTES/DEPOIS de cada mudança (append-only). A trilha geral (`audit_logs`) recebe só o
--    nome dos campos, nunca valores: contato e texto livre não vão para ela.
--  * Denúncia é decidida por PESSOA; nada suspende um perfil automaticamente (muitas denúncias viram prioridade, não
--    punição — senão denunciar vira arma contra concorrente).

-- ---------------------------------------------------------------------------------------------------
-- Histórico de mudanças do perfil e da moderação (append-only, sem FK de propósito: sobrevive a exclusões)
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE mc.business_history (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  business_id  uuid NOT NULL,
  city_id      uuid NOT NULL,
  actor_id     uuid,
  actor_role   text NOT NULL CHECK (actor_role IN ('proprietario', 'moderacao')),
  kind         text NOT NULL CHECK (kind IN ('edicao', 'suspensao', 'reabertura')),
  field        text CHECK (field IS NULL OR field IN ('descricao', 'contatos', 'horarios')),
  old_value    jsonb,
  new_value    jsonb,
  reason       text CHECK (reason IS NULL OR length(reason) <= 500),
  report_id    uuid
);
CREATE INDEX business_history_business_idx ON mc.business_history (business_id, at DESC, id DESC);
CREATE TRIGGER business_history_no_update_delete BEFORE UPDATE OR DELETE ON mc.business_history
  FOR EACH ROW EXECUTE FUNCTION mc.audit_block_mutation();
CREATE TRIGGER business_history_no_truncate BEFORE TRUNCATE ON mc.business_history
  FOR EACH STATEMENT EXECUTE FUNCTION mc.audit_block_mutation();

-- ---------------------------------------------------------------------------------------------------
-- Correções sugeridas (qualquer pessoa autenticada; a moderação decide)
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE mc.corrections (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      uuid NOT NULL,
  city_id          uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  field            text NOT NULL CHECK (field IN
    ('nome', 'categoria', 'endereco', 'contato', 'horario', 'descricao', 'fechou', 'outro')),
  proposed         text NOT NULL CHECK (length(btrim(proposed)) BETWEEN 3 AND 500),
  note             text CHECK (note IS NULL OR length(note) <= 500),
  status           text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'aceita', 'rejeitada', 'cancelada')),
  decided_by       uuid REFERENCES mc.users (id) ON DELETE SET NULL,
  decided_at       timestamptz,
  decision_reason  text CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  CONSTRAINT corrections_rejected_has_reason CHECK (status <> 'rejeitada' OR decision_reason IS NOT NULL)
);
CREATE UNIQUE INDEX corrections_one_open ON mc.corrections (business_id, user_id, field) WHERE status = 'aberta';
CREATE INDEX corrections_queue_idx ON mc.corrections (city_id, status, created_at, id);
CREATE INDEX corrections_user_idx ON mc.corrections (user_id, created_at DESC);
CREATE TRIGGER corrections_updated_at BEFORE UPDATE ON mc.corrections
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

-- ---------------------------------------------------------------------------------------------------
-- Denúncias
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE mc.reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id      uuid NOT NULL,
  city_id          uuid NOT NULL,
  user_id          uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  reason           text NOT NULL CHECK (reason IN
    ('empresa_inexistente', 'dados_pessoais', 'golpe_fraude', 'conteudo_ofensivo', 'duplicada', 'outro')),
  details          text CHECK (details IS NULL OR length(details) <= 500),
  status           text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'procedente', 'improcedente')),
  suspended        boolean NOT NULL DEFAULT false,
  decided_by       uuid REFERENCES mc.users (id) ON DELETE SET NULL,
  decided_at       timestamptz,
  decision_reason  text CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  CONSTRAINT reports_decided_has_reason CHECK (status = 'aberta' OR decision_reason IS NOT NULL),
  CONSTRAINT reports_other_has_details CHECK (reason <> 'outro' OR length(btrim(coalesce(details, ''))) >= 10)
);
CREATE UNIQUE INDEX reports_one_open ON mc.reports (business_id, user_id) WHERE status = 'aberta';
CREATE INDEX reports_queue_idx ON mc.reports (city_id, status, created_at, id);
CREATE INDEX reports_user_idx ON mc.reports (user_id, created_at DESC);
CREATE TRIGGER reports_updated_at BEFORE UPDATE ON mc.reports
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();

ALTER TABLE mc.business_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.corrections      ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.reports          ENABLE ROW LEVEL SECURITY;

-- Leitura: histórico só de quem edita ou modera a empresa; correção/denúncia só do autor e da moderação.
CREATE POLICY business_history_read ON mc.business_history FOR SELECT TO mc_app
  USING (mc.can('business.edit_profile', city_id, business_id) OR mc.can('business.moderate', city_id, business_id));
CREATE POLICY corrections_own_read ON mc.corrections FOR SELECT TO mc_app
  USING (user_id = mc.current_user_id());
CREATE POLICY corrections_staff_read ON mc.corrections FOR SELECT TO mc_app
  USING (mc.can('correction.decide', city_id));
CREATE POLICY reports_own_read ON mc.reports FOR SELECT TO mc_app
  USING (user_id = mc.current_user_id());
CREATE POLICY reports_staff_read ON mc.reports FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));
GRANT SELECT ON mc.business_history, mc.corrections, mc.reports TO mc_app;

-- Auditoria geral sem texto livre.
CREATE TRIGGER corrections_audit AFTER INSERT OR UPDATE OR DELETE ON mc.corrections
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('status', 'user_id', 'business_id', 'field', 'decided_by');
CREATE TRIGGER reports_audit AFTER INSERT OR UPDATE OR DELETE ON mc.reports
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('status', 'user_id', 'business_id', 'reason', 'suspended', 'decided_by');

-- ---------------------------------------------------------------------------------------------------
-- Edição do perfil (dono ou moderação): descrição, contatos e horários, ANTES/DEPOIS no histórico.
-- NULL em um parâmetro = não mexer naquele campo; descrição em branco = apagar a descrição.
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.profile_update(p_business uuid, p_description text, p_contacts jsonb, p_hours jsonb)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor   uuid := mc.current_user_id();
  b         mc.businesses%ROWTYPE;
  v_mod     boolean;
  v_role    text;
  v_source  text;
  v_desc    text := NULLIF(btrim(p_description), '');
  v_old     jsonb;
  v_new     jsonb;
  v_changed text[] := ARRAY[]::text[];
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'perfil:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil:nao_encontrado'; END IF;
  v_mod := mc.can('business.moderate', b.city_id, b.id);
  IF NOT v_mod AND NOT mc.can('business.edit_profile', b.city_id, b.id) THEN
    RAISE EXCEPTION 'perfil:sem_permissao';
  END IF;
  -- Suspenso/arquivado: só a moderação mexe (o dono não reedita um perfil tirado do ar por denúncia).
  IF b.status = 'arquivado' OR (NOT v_mod AND b.status <> 'publicado') THEN
    RAISE EXCEPTION 'perfil:indisponivel';
  END IF;
  v_role := CASE WHEN v_mod THEN 'moderacao' ELSE 'proprietario' END;
  v_source := CASE WHEN v_mod THEN 'manual' ELSE 'comerciante' END;

  -- descrição ---------------------------------------------------------------------------------------
  IF p_description IS NOT NULL THEN
    IF length(v_desc) > 600 THEN RAISE EXCEPTION 'perfil:descricao_longa'; END IF;
    IF b.description IS DISTINCT FROM v_desc THEN
      UPDATE mc.businesses SET description = v_desc WHERE id = b.id;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value)
      VALUES (b.id, b.city_id, v_actor, v_role, 'edicao', 'descricao', to_jsonb(b.description), to_jsonb(v_desc));
      v_changed := array_append(v_changed, 'descricao');
    END IF;
  END IF;

  -- contatos ------------------------------------------------------------------------------------------
  IF p_contacts IS NOT NULL THEN
    IF jsonb_typeof(p_contacts) <> 'array' OR jsonb_array_length(p_contacts) > 8 THEN
      RAISE EXCEPTION 'perfil:contatos_invalidos';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(p_contacts) AS x(channel text, value text, visibility text)
       WHERE x.channel IS NULL OR x.channel NOT IN ('telefone', 'whatsapp', 'email', 'site', 'instagram', 'facebook')
          OR x.value IS NULL OR length(btrim(x.value)) NOT BETWEEN 1 AND 200
          OR x.visibility IS NULL OR x.visibility NOT IN ('publica', 'privada')
    ) OR (
      SELECT count(*) FROM jsonb_to_recordset(p_contacts) AS x(channel text, value text, visibility text)
    ) <> (
      SELECT count(DISTINCT (x.channel, btrim(x.value)))
        FROM jsonb_to_recordset(p_contacts) AS x(channel text, value text, visibility text)
    ) THEN
      RAISE EXCEPTION 'perfil:contatos_invalidos';
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('channel', channel, 'value', value, 'visibility', visibility)
                              ORDER BY channel, value), '[]'::jsonb)
      INTO v_new
      FROM (SELECT x.channel, btrim(x.value) AS value, x.visibility
              FROM jsonb_to_recordset(p_contacts) AS x(channel text, value text, visibility text)) s;
    SELECT coalesce(jsonb_agg(jsonb_build_object('channel', channel::text, 'value', value, 'visibility', visibility::text)
                              ORDER BY channel::text, value), '[]'::jsonb)
      INTO v_old FROM mc.business_contacts WHERE business_id = b.id;
    IF v_new <> v_old THEN
      DELETE FROM mc.business_contacts bc
       WHERE bc.business_id = b.id
         AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(v_new) AS n(channel text, value text, visibility text)
                          WHERE n.channel = bc.channel::text AND n.value = bc.value);
      INSERT INTO mc.business_contacts (business_id, city_id, channel, value, visibility, source, verified_at)
      SELECT b.id, b.city_id, n.channel::mc.contact_channel, n.value, n.visibility::mc.visibility, v_source, now()
        FROM jsonb_to_recordset(v_new) AS n(channel text, value text, visibility text)
      ON CONFLICT (business_id, channel, value) DO UPDATE
         SET visibility = EXCLUDED.visibility, source = EXCLUDED.source, verified_at = EXCLUDED.verified_at
       WHERE mc.business_contacts.visibility IS DISTINCT FROM EXCLUDED.visibility;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value)
      VALUES (b.id, b.city_id, v_actor, v_role, 'edicao', 'contatos', v_old, v_new);
      v_changed := array_append(v_changed, 'contatos');
    END IF;
  END IF;

  -- horários ----------------------------------------------------------------------------------------------
  IF p_hours IS NOT NULL THEN
    IF jsonb_typeof(p_hours) <> 'array' OR jsonb_array_length(p_hours) > 14 THEN
      RAISE EXCEPTION 'perfil:horarios_invalidos';
    END IF;
    IF EXISTS (
      SELECT 1 FROM jsonb_to_recordset(p_hours) AS x(weekday integer, opens text, closes text)
       WHERE x.weekday IS NULL OR x.weekday NOT BETWEEN 0 AND 6
          OR x.opens IS NULL OR x.opens !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          OR x.closes IS NULL OR x.closes !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
          OR x.opens = x.closes
    ) OR (
      SELECT count(*) FROM jsonb_to_recordset(p_hours) AS x(weekday integer, opens text, closes text)
    ) <> (
      SELECT count(DISTINCT (x.weekday, x.opens))
        FROM jsonb_to_recordset(p_hours) AS x(weekday integer, opens text, closes text)
    ) THEN
      RAISE EXCEPTION 'perfil:horarios_invalidos';
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('weekday', weekday, 'opens', opens, 'closes', closes)
                              ORDER BY weekday, opens), '[]'::jsonb)
      INTO v_new
      FROM (SELECT x.weekday, x.opens, x.closes
              FROM jsonb_to_recordset(p_hours) AS x(weekday integer, opens text, closes text)) s;
    SELECT coalesce(jsonb_agg(jsonb_build_object('weekday', weekday, 'opens', to_char(opens, 'HH24:MI'),
                                                 'closes', to_char(closes, 'HH24:MI')) ORDER BY weekday, opens),
                    '[]'::jsonb)
      INTO v_old FROM mc.business_hours WHERE business_id = b.id;
    IF v_new <> v_old THEN
      DELETE FROM mc.business_hours bh
       WHERE bh.business_id = b.id
         AND NOT EXISTS (SELECT 1 FROM jsonb_to_recordset(v_new) AS n(weekday integer, opens text, closes text)
                          WHERE n.weekday = bh.weekday AND n.opens::time = bh.opens);
      INSERT INTO mc.business_hours (business_id, city_id, weekday, opens, closes, source)
      SELECT b.id, b.city_id, n.weekday, n.opens::time, n.closes::time, v_source
        FROM jsonb_to_recordset(v_new) AS n(weekday integer, opens text, closes text)
      ON CONFLICT (business_id, weekday, opens) DO UPDATE
         SET closes = EXCLUDED.closes, source = EXCLUDED.source
       WHERE mc.business_hours.closes IS DISTINCT FROM EXCLUDED.closes;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value)
      VALUES (b.id, b.city_id, v_actor, v_role, 'edicao', 'horarios', v_old, v_new);
      v_changed := array_append(v_changed, 'horarios');
    END IF;
  END IF;

  IF cardinality(v_changed) > 0 THEN
    UPDATE mc.businesses SET updated_at = now() WHERE id = b.id;
    -- Trilha geral: só QUAIS campos mudaram (valores ficam no histórico, que tem política própria).
    INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
    VALUES (v_actor, 'usuario', b.city_id, 'perfil_editado', 'businesses', b.id::text,
            jsonb_build_object('campos', to_jsonb(v_changed), 'como', v_role));
  END IF;
  RETURN v_changed;
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Despublicação imediata e reabertura (moderação)
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.business_suspend(p_business uuid, p_reason text, p_report uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  b        mc.businesses%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'moderacao:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'moderacao:nao_encontrado'; END IF;
  IF NOT mc.can('business.moderate', b.city_id, b.id) THEN RAISE EXCEPTION 'moderacao:sem_permissao'; END IF;
  IF b.status <> 'publicado' THEN RAISE EXCEPTION 'moderacao:nao_publicada'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'moderacao:motivo_obrigatorio';
  END IF;
  UPDATE mc.businesses SET status = 'suspenso' WHERE id = b.id;
  INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, report_id)
  VALUES (b.id, b.city_id, v_actor, 'moderacao', 'suspensao', v_reason, p_report);
END
$$;

CREATE FUNCTION mc.business_reopen(p_business uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  b        mc.businesses%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'moderacao:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'moderacao:nao_encontrado'; END IF;
  IF NOT mc.can('business.moderate', b.city_id, b.id) THEN RAISE EXCEPTION 'moderacao:sem_permissao'; END IF;
  IF b.status <> 'suspenso' THEN RAISE EXCEPTION 'moderacao:nao_suspensa'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'moderacao:motivo_obrigatorio';
  END IF;
  UPDATE mc.businesses SET status = 'publicado' WHERE id = b.id;
  INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason)
  VALUES (b.id, b.city_id, v_actor, 'moderacao', 'reabertura', v_reason);
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Correções
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.correction_create(p_business uuid, p_field text, p_proposed text, p_note text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  v_city uuid;
  v_id   uuid;
  v_text text := NULLIF(btrim(p_proposed), '');
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM mc.users WHERE id = v_user AND status = 'ativo' AND kind = 'humano') THEN
    RAISE EXCEPTION 'correcao:nao_autenticado';
  END IF;
  SELECT b.city_id INTO v_city
    FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id
   WHERE b.id = p_business AND b.status = 'publicado' AND c.status = 'publica' AND NOT c.is_test
     FOR UPDATE OF b;
  IF NOT FOUND THEN RAISE EXCEPTION 'correcao:empresa_indisponivel'; END IF;
  IF p_field NOT IN ('nome', 'categoria', 'endereco', 'contato', 'horario', 'descricao', 'fechou', 'outro') THEN
    RAISE EXCEPTION 'correcao:campo_invalido';
  END IF;
  IF v_text IS NULL OR length(v_text) < 3 OR length(v_text) > 500 OR length(coalesce(p_note, '')) > 500 THEN
    RAISE EXCEPTION 'correcao:texto_invalido';
  END IF;
  -- Quem pode editar o perfil edita direto (e fica no histórico); correção é para quem não pode.
  IF mc.can('business.edit_profile', v_city, p_business) OR mc.can('business.moderate', v_city, p_business) THEN
    RAISE EXCEPTION 'correcao:edite_direto';
  END IF;
  IF EXISTS (SELECT 1 FROM mc.corrections
              WHERE business_id = p_business AND user_id = v_user AND field = p_field AND status = 'aberta') THEN
    RAISE EXCEPTION 'correcao:ja_aberta';
  END IF;
  IF (SELECT count(*) FROM mc.corrections WHERE user_id = v_user AND status = 'aberta') >= 10 THEN
    RAISE EXCEPTION 'correcao:limite_usuario';
  END IF;
  IF (SELECT count(*) FROM mc.corrections WHERE business_id = p_business AND user_id = v_user AND status = 'aberta') >= 3 THEN
    RAISE EXCEPTION 'correcao:limite_empresa_usuario';
  END IF;
  IF (SELECT count(*) FROM mc.corrections WHERE business_id = p_business AND status = 'aberta') >= 30 THEN
    RAISE EXCEPTION 'correcao:limite_empresa';
  END IF;
  INSERT INTO mc.corrections (business_id, city_id, user_id, field, proposed, note)
  VALUES (p_business, v_city, v_user, p_field, v_text, NULLIF(btrim(p_note), ''))
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

CREATE FUNCTION mc.correction_cancel(p_correction uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  UPDATE mc.corrections SET status = 'cancelada', decided_at = now()
   WHERE id = p_correction AND user_id = mc.current_user_id() AND status = 'aberta';
  IF NOT FOUND THEN RAISE EXCEPTION 'correcao:nao_encontrada'; END IF;
END
$$;

-- Aceitar = a moderação JÁ aplicou a mudança no perfil (pela edição, para descrição/contato/horário, ou à mão no
-- cadastro, para nome/endereço/categoria). O banco não aplica texto livre sozinho.
CREATE FUNCTION mc.correction_decide(p_correction uuid, p_accept boolean, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  c        mc.corrections%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
BEGIN
  SELECT * INTO c FROM mc.corrections WHERE id = p_correction FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'correcao:nao_encontrada'; END IF;
  IF v_actor IS NULL OR NOT mc.can('correction.decide', c.city_id) THEN RAISE EXCEPTION 'correcao:sem_permissao'; END IF;
  IF c.user_id = v_actor THEN RAISE EXCEPTION 'correcao:propria'; END IF;
  IF c.status <> 'aberta' THEN RAISE EXCEPTION 'correcao:ja_decidida'; END IF;
  IF v_reason IS NOT NULL AND length(v_reason) > 500 THEN RAISE EXCEPTION 'correcao:texto_invalido'; END IF;
  IF NOT p_accept AND (v_reason IS NULL OR length(v_reason) < 10) THEN
    RAISE EXCEPTION 'correcao:motivo_obrigatorio';
  END IF;
  UPDATE mc.corrections
     SET status = CASE WHEN p_accept THEN 'aceita' ELSE 'rejeitada' END,
         decided_by = v_actor, decided_at = now(), decision_reason = v_reason
   WHERE id = c.id;
END
$$;

-- p_scope: 'mine' (minhas correções) | 'queue' (fila da cidade; exige correction.decide).
CREATE FUNCTION mc.correction_list(p_scope text, p_city uuid, p_status text, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE (
  id uuid, status text, field text, proposed text, note text, decision_reason text,
  created_at timestamptz, decided_at timestamptz,
  business_id uuid, business_slug text, business_name text, city_slug text,
  requester_name text, requester_email text, cursor_at text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'correcao:nao_autenticado'; END IF;
  IF p_scope = 'queue' THEN
    IF NOT mc.can('correction.decide', p_city) THEN RAISE EXCEPTION 'correcao:sem_permissao'; END IF;
  ELSIF p_scope <> 'mine' THEN
    RAISE EXCEPTION 'correcao:escopo_invalido';
  END IF;
  RETURN QUERY
  SELECT c.id, c.status, c.field, c.proposed, c.note, c.decision_reason, c.created_at, c.decided_at,
         b.id, b.slug, b.name, ci.slug,
         CASE WHEN p_scope = 'queue' THEN u.display_name END,
         CASE WHEN p_scope = 'queue' THEN u.email END,
         to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    FROM mc.corrections c
    JOIN mc.businesses b ON b.id = c.business_id
    JOIN mc.cities ci ON ci.id = c.city_id
    JOIN mc.users u ON u.id = c.user_id
   WHERE (CASE WHEN p_scope = 'queue' THEN c.city_id = p_city ELSE c.user_id = v_user END)
     AND (p_status IS NULL OR c.status = p_status)
     AND (p_after_at IS NULL OR (c.created_at, c.id) > (p_after_at, p_after_id))
   ORDER BY c.created_at, c.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Denúncias
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.report_create(p_business uuid, p_reason text, p_details text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
  v_city uuid;
  v_id   uuid;
  v_det  text := NULLIF(btrim(p_details), '');
BEGIN
  IF v_user IS NULL OR NOT EXISTS (SELECT 1 FROM mc.users WHERE id = v_user AND status = 'ativo' AND kind = 'humano') THEN
    RAISE EXCEPTION 'denuncia:nao_autenticado';
  END IF;
  SELECT b.city_id INTO v_city
    FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id
   WHERE b.id = p_business AND b.status = 'publicado' AND c.status = 'publica' AND NOT c.is_test
     FOR UPDATE OF b;
  IF NOT FOUND THEN RAISE EXCEPTION 'denuncia:empresa_indisponivel'; END IF;
  IF p_reason NOT IN ('empresa_inexistente', 'dados_pessoais', 'golpe_fraude', 'conteudo_ofensivo', 'duplicada', 'outro') THEN
    RAISE EXCEPTION 'denuncia:motivo_invalido';
  END IF;
  IF length(coalesce(v_det, '')) > 500 OR (p_reason = 'outro' AND length(coalesce(v_det, '')) < 10) THEN
    RAISE EXCEPTION 'denuncia:detalhes_invalidos';
  END IF;
  -- Ninguém denuncia a própria empresa (o dono corrige direto) nem a moderação usa a denúncia como atalho.
  IF mc.can('business.edit_profile', v_city, p_business) OR mc.can('business.moderate', v_city, p_business) THEN
    RAISE EXCEPTION 'denuncia:propria_empresa';
  END IF;
  IF EXISTS (SELECT 1 FROM mc.reports WHERE business_id = p_business AND user_id = v_user AND status = 'aberta') THEN
    RAISE EXCEPTION 'denuncia:ja_aberta';
  END IF;
  IF (SELECT count(*) FROM mc.reports WHERE user_id = v_user AND status = 'aberta') >= 5 THEN
    RAISE EXCEPTION 'denuncia:limite_usuario';
  END IF;
  IF (SELECT count(*) FROM mc.reports WHERE business_id = p_business AND status = 'aberta') >= 50 THEN
    RAISE EXCEPTION 'denuncia:limite_empresa';
  END IF;
  INSERT INTO mc.reports (business_id, city_id, user_id, reason, details)
  VALUES (p_business, v_city, v_user, p_reason, v_det)
  RETURNING id INTO v_id;
  RETURN v_id;
END
$$;

-- Decide por PESSOA. p_suspend (só se procedente) tira o perfil do ar na MESMA transação.
CREATE FUNCTION mc.report_decide(p_report uuid, p_valid boolean, p_reason text, p_suspend boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  r        mc.reports%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  v_status mc.business_status;
BEGIN
  SELECT * INTO r FROM mc.reports WHERE id = p_report FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'denuncia:nao_encontrada'; END IF;
  IF v_actor IS NULL OR NOT mc.can('business.moderate', r.city_id, r.business_id) THEN
    RAISE EXCEPTION 'denuncia:sem_permissao';
  END IF;
  IF r.user_id = v_actor THEN RAISE EXCEPTION 'denuncia:propria'; END IF;
  IF r.status <> 'aberta' THEN RAISE EXCEPTION 'denuncia:ja_decidida'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'denuncia:motivo_obrigatorio';
  END IF;
  IF p_suspend AND NOT p_valid THEN RAISE EXCEPTION 'denuncia:suspender_exige_procedente'; END IF;
  IF p_suspend THEN
    SELECT status INTO v_status FROM mc.businesses WHERE id = r.business_id;
    IF v_status = 'publicado' THEN
      PERFORM mc.business_suspend(r.business_id, v_reason, r.id);
    ELSIF v_status <> 'suspenso' THEN
      RAISE EXCEPTION 'moderacao:nao_publicada';
    END IF;
  END IF;
  UPDATE mc.reports
     SET status = CASE WHEN p_valid THEN 'procedente' ELSE 'improcedente' END,
         suspended = p_suspend, decided_by = v_actor, decided_at = now(), decision_reason = v_reason
   WHERE id = r.id;
END
$$;

-- p_scope: 'mine' (minhas denúncias: só a situação, sem a nota interna) | 'queue' (fila; exige business.moderate).
CREATE FUNCTION mc.report_list(p_scope text, p_city uuid, p_status text, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE (
  id uuid, status text, reason text, details text, priority boolean, suspended boolean, decision_reason text,
  created_at timestamptz, decided_at timestamptz,
  business_id uuid, business_slug text, business_name text, business_status text, city_slug text,
  reporter_name text, reporter_email text, open_for_business integer, cursor_at text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid := mc.current_user_id();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'denuncia:nao_autenticado'; END IF;
  IF p_scope = 'queue' THEN
    IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'denuncia:sem_permissao'; END IF;
  ELSIF p_scope <> 'mine' THEN
    RAISE EXCEPTION 'denuncia:escopo_invalido';
  END IF;
  RETURN QUERY
  SELECT r.id, r.status, r.reason, CASE WHEN p_scope = 'queue' THEN r.details END,
         r.reason IN ('dados_pessoais', 'golpe_fraude'), r.suspended,
         CASE WHEN p_scope = 'queue' THEN r.decision_reason END,
         r.created_at, r.decided_at,
         b.id, b.slug, b.name, b.status::text, ci.slug,
         CASE WHEN p_scope = 'queue' THEN u.display_name END,
         CASE WHEN p_scope = 'queue' THEN u.email END,
         -- Quantas denúncias abertas a mesma empresa tem (sinal de prioridade, nunca gatilho automático).
         (SELECT count(*)::integer FROM mc.reports o WHERE o.business_id = r.business_id AND o.status = 'aberta'),
         to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    FROM mc.reports r
    JOIN mc.businesses b ON b.id = r.business_id
    JOIN mc.cities ci ON ci.id = r.city_id
    JOIN mc.users u ON u.id = r.user_id
   WHERE (CASE WHEN p_scope = 'queue' THEN r.city_id = p_city ELSE r.user_id = v_user END)
     AND (p_status IS NULL OR r.status = p_status)
     AND (p_after_at IS NULL OR (r.created_at, r.id) > (p_after_at, p_after_id))
   ORDER BY r.created_at, r.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

-- Só as funções que a API chama ficam com EXECUTE (lista por NOME, nunca por padrão: ver armadilha da 0014).
DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace
       AND p.proname IN ('profile_update', 'business_suspend', 'business_reopen', 'correction_create', 'correction_cancel',
                         'correction_decide', 'correction_list', 'report_create', 'report_decide', 'report_list')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  GRANT EXECUTE ON FUNCTION
    mc.profile_update(uuid, text, jsonb, jsonb), mc.business_suspend(uuid, text, uuid), mc.business_reopen(uuid, text),
    mc.correction_create(uuid, text, text, text), mc.correction_cancel(uuid), mc.correction_decide(uuid, boolean, text),
    mc.correction_list(text, uuid, text, integer, timestamptz, uuid),
    mc.report_create(uuid, text, text), mc.report_decide(uuid, boolean, text, boolean),
    mc.report_list(text, uuid, text, integer, timestamptz, uuid)
  TO mc_app;
END
$$;
