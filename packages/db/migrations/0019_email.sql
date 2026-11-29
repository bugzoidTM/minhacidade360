-- 0019 — E-mail do sistema (decisão do dono, 29/11/2026: "ligar agora", servidor próprio da Nutef, R$ 0).
--
--  * Confirmação de e-mail e "esqueci a senha" por LINK DE USO ÚNICO: o banco guarda só o hash do token (sha-256), com
--    prazo; emitir um link novo invalida os anteriores da mesma finalidade; no máximo 3 por hora por pessoa.
--  * "Esqueci a senha" não revela se a conta existe (a função devolve vazio e a API responde igual). Redefinir troca a
--    senha, encerra TODAS as sessões e NÃO desliga o 2º fator.
--  * Avisos das decisões (posse, correção, denúncia) entram numa FILA gravada pelo gatilho NA MESMA TRANSAÇÃO da decisão;
--    a API envia e reenvia (espera crescente, até 8 tentativas). Servidor de e-mail fora do ar não perde aviso.
--    Denúncia: o aviso diz só a situação (a nota interna da moderação não sai, como na tela — ADR 0011).
--  * Tabelas sem política para o runtime: só pelas funções.

ALTER TABLE mc.users ADD COLUMN email_verified_at timestamptz;

CREATE TABLE mc.auth_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('redefinir_senha', 'confirmar_email')),
  token_hash  text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz
);
CREATE INDEX auth_tokens_user_idx ON mc.auth_tokens (user_id, purpose, created_at DESC);
ALTER TABLE mc.auth_tokens ENABLE ROW LEVEL SECURITY;

CREATE TABLE mc.mail_outbox (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id          uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('posse_decidida', 'correcao_decidida', 'denuncia_decidida')),
  payload          jsonb NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  next_attempt_at  timestamptz NOT NULL DEFAULT now(),
  attempts         integer NOT NULL DEFAULT 0,
  sent_at          timestamptz,
  last_error       text CHECK (last_error IS NULL OR length(last_error) <= 300)
);
CREATE INDEX mail_outbox_pending_idx ON mc.mail_outbox (next_attempt_at, id) WHERE sent_at IS NULL;
ALTER TABLE mc.mail_outbox ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------------------------------
-- Links de uso único
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.auth_token_issue(p_email text, p_purpose text, p_hash text, p_ttl interval)
RETURNS TABLE (user_id uuid, email text, display_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  u mc.users%ROWTYPE;
BEGIN
  IF p_purpose NOT IN ('redefinir_senha', 'confirmar_email') OR p_hash !~ '^[0-9a-f]{64}$'
     OR p_ttl IS NULL OR p_ttl <= interval '0' OR p_ttl > interval '7 days' THEN
    RAISE EXCEPTION 'token:parametro_invalido';
  END IF;
  SELECT * INTO u FROM mc.users x
   WHERE x.email = lower(btrim(p_email)) AND x.status = 'ativo' AND x.kind = 'humano';
  IF NOT FOUND THEN RETURN; END IF;
  IF p_purpose = 'confirmar_email' AND u.email_verified_at IS NOT NULL THEN RETURN; END IF;
  IF (SELECT count(*) FROM mc.auth_tokens t
       WHERE t.user_id = u.id AND t.purpose = p_purpose AND t.created_at > now() - interval '1 hour') >= 3 THEN
    RETURN;
  END IF;
  -- Só o último link vale.
  UPDATE mc.auth_tokens t SET used_at = now()
   WHERE t.user_id = u.id AND t.purpose = p_purpose AND t.used_at IS NULL;
  INSERT INTO mc.auth_tokens (user_id, purpose, token_hash, expires_at)
  VALUES (u.id, p_purpose, p_hash, now() + p_ttl);
  DELETE FROM mc.auth_tokens t WHERE t.created_at < now() - interval '30 days';
  RETURN QUERY SELECT u.id, u.email, u.display_name;
END
$$;

-- Redefine a senha pelo link. Devolve o usuário (ou NULL: link inválido, usado ou vencido).
CREATE FUNCTION mc.auth_password_reset(p_hash text, p_new_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  t mc.auth_tokens%ROWTYPE;
BEGIN
  SELECT * INTO t FROM mc.auth_tokens x
   WHERE x.token_hash = p_hash AND x.purpose = 'redefinir_senha' FOR UPDATE;
  IF NOT FOUND OR t.used_at IS NOT NULL OR t.expires_at < now() THEN RETURN NULL; END IF;
  IF NOT EXISTS (SELECT 1 FROM mc.users u WHERE u.id = t.user_id AND u.status = 'ativo' AND u.kind = 'humano') THEN
    RETURN NULL;
  END IF;
  UPDATE mc.auth_tokens SET used_at = now() WHERE id = t.id;
  INSERT INTO mc.user_credentials (user_id, password_hash) VALUES (t.user_id, p_new_hash)
  ON CONFLICT (user_id) DO UPDATE
     SET password_hash = EXCLUDED.password_hash, password_changed_at = now(), failed_attempts = 0, locked_until = NULL;
  UPDATE mc.user_sessions SET revoked_at = now() WHERE user_id = t.user_id AND revoked_at IS NULL;
  -- Quem abriu o link provou que lê a caixa: e-mail confirmado também.
  UPDATE mc.users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = t.user_id;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (t.user_id, 'usuario', 'senha_redefinida_por_email', 'usuario', t.user_id::text);
  RETURN t.user_id;
END
$$;

CREATE FUNCTION mc.auth_email_verify(p_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  t mc.auth_tokens%ROWTYPE;
BEGIN
  SELECT * INTO t FROM mc.auth_tokens x
   WHERE x.token_hash = p_hash AND x.purpose = 'confirmar_email' FOR UPDATE;
  IF NOT FOUND OR t.used_at IS NOT NULL OR t.expires_at < now() THEN RETURN false; END IF;
  UPDATE mc.auth_tokens SET used_at = now() WHERE id = t.id;
  UPDATE mc.users SET email_verified_at = coalesce(email_verified_at, now()) WHERE id = t.user_id;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (t.user_id, 'usuario', 'email_confirmado', 'usuario', t.user_id::text);
  RETURN true;
END
$$;

CREATE FUNCTION mc.auth_email_verified(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT coalesce((SELECT email_verified_at IS NOT NULL FROM mc.users WHERE id = p_user), false)
$$;

-- Confere o link SEM gastar (a tela de nova senha aplica a política com o e-mail/nome do dono da conta).
CREATE FUNCTION mc.auth_token_peek(p_hash text, p_purpose text) RETURNS TABLE (email text, display_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT u.email, u.display_name
    FROM mc.auth_tokens t JOIN mc.users u ON u.id = t.user_id
   WHERE t.token_hash = p_hash AND t.purpose = p_purpose AND t.used_at IS NULL AND t.expires_at >= now()
     AND u.status = 'ativo' AND u.kind = 'humano'
$$;

-- ---------------------------------------------------------------------------------------------------
-- Fila de avisos: gatilhos nas decisões (mesma transação) + funções do remetente
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.outbox_on_claim() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF OLD.status = 'pendente' AND NEW.status IN ('aprovada', 'rejeitada') THEN
    INSERT INTO mc.mail_outbox (user_id, kind, payload)
    SELECT NEW.user_id, 'posse_decidida',
           jsonb_build_object('situacao', NEW.status::text, 'motivo', NEW.decision_reason,
                              'empresa', b.name, 'slug', b.slug, 'cidade', c.slug)
      FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id WHERE b.id = NEW.business_id;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION mc.outbox_on_correction() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF OLD.status = 'aberta' AND NEW.status IN ('aceita', 'rejeitada') THEN
    INSERT INTO mc.mail_outbox (user_id, kind, payload)
    SELECT NEW.user_id, 'correcao_decidida',
           jsonb_build_object('situacao', NEW.status, 'motivo', NEW.decision_reason, 'campo', NEW.field,
                              'empresa', b.name, 'slug', b.slug, 'cidade', c.slug)
      FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id WHERE b.id = NEW.business_id;
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION mc.outbox_on_report() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF OLD.status = 'aberta' AND NEW.status IN ('procedente', 'improcedente') THEN
    INSERT INTO mc.mail_outbox (user_id, kind, payload)
    SELECT NEW.user_id, 'denuncia_decidida',
           jsonb_build_object('situacao', NEW.status, 'empresa', b.name, 'slug', b.slug, 'cidade', c.slug)
      FROM mc.businesses b JOIN mc.cities c ON c.id = b.city_id WHERE b.id = NEW.business_id;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER claims_mail AFTER UPDATE OF status ON mc.claims
  FOR EACH ROW EXECUTE FUNCTION mc.outbox_on_claim();
CREATE TRIGGER corrections_mail AFTER UPDATE OF status ON mc.corrections
  FOR EACH ROW EXECUTE FUNCTION mc.outbox_on_correction();
CREATE TRIGGER reports_mail AFTER UPDATE OF status ON mc.reports
  FOR EACH ROW EXECUTE FUNCTION mc.outbox_on_report();

-- Pega até p_limit avisos vencidos (sem disputar com outro remetente), já marcando a tentativa com espera crescente.
CREATE FUNCTION mc.mail_outbox_claim(p_limit integer)
RETURNS TABLE (id bigint, kind text, payload jsonb, email text, display_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  DELETE FROM mc.mail_outbox o WHERE o.sent_at < now() - interval '30 days';
  RETURN QUERY
  WITH picked AS (
    SELECT o.id AS oid FROM mc.mail_outbox o JOIN mc.users u ON u.id = o.user_id
     WHERE o.sent_at IS NULL AND o.next_attempt_at <= now() AND o.attempts < 8 AND u.status = 'ativo'
     ORDER BY o.next_attempt_at, o.id
     LIMIT LEAST(GREATEST(p_limit, 1), 50)
     FOR UPDATE OF o SKIP LOCKED
  ), upd AS (
    UPDATE mc.mail_outbox o
       SET attempts = o.attempts + 1,
           next_attempt_at = now() + make_interval(mins => (2 ^ LEAST(o.attempts, 6))::integer)
      FROM picked p WHERE o.id = p.oid
    RETURNING o.id AS oid, o.kind AS okind, o.payload AS opayload, o.user_id AS ouser
  )
  SELECT upd.oid, upd.okind, upd.opayload, u.email, u.display_name
    FROM upd JOIN mc.users u ON u.id = upd.ouser
   ORDER BY upd.oid;
END
$$;

CREATE FUNCTION mc.mail_outbox_done(p_id bigint, p_error text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  UPDATE mc.mail_outbox
     SET sent_at = CASE WHEN p_error IS NULL THEN now() END,
         last_error = CASE WHEN p_error IS NULL THEN NULL ELSE left(p_error, 300) END
   WHERE id = p_id
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace
       AND p.proname IN ('auth_token_issue', 'auth_token_peek', 'auth_password_reset', 'auth_email_verify', 'auth_email_verified',
                         'outbox_on_claim', 'outbox_on_correction', 'outbox_on_report', 'mail_outbox_claim',
                         'mail_outbox_done')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  GRANT EXECUTE ON FUNCTION
    mc.auth_token_issue(text, text, text, interval), mc.auth_token_peek(text, text), mc.auth_password_reset(text, text),
    mc.auth_email_verify(text),
    mc.auth_email_verified(uuid), mc.mail_outbox_claim(integer), mc.mail_outbox_done(bigint, text)
  TO mc_app;
END
$$;
