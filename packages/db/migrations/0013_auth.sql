-- 0013 — Autenticação (ADR 0004, opção A): credenciais, sessões, TOTP e códigos de recuperação.
--
-- Princípio: a API (papel mc_app) NUNCA lê estas tabelas. Elas têm RLS ligado e NENHUMA política (negado
-- para todo papel de runtime); o acesso é só por funções SECURITY DEFINER estreitas (`mc.auth_*`), cada uma
-- com um único propósito, `search_path` fixo e EXECUTE só para mc_app. Assim um erro de consulta na API não
-- consegue listar hashes, tokens de sessão nem segredos TOTP.
-- Segredos de sessão: o banco guarda só o HASH (SHA-256) do token; o segredo TOTP é guardado CIFRADO pela
-- API (AES-256-GCM); códigos de recuperação, só o HMAC. Nada disto é gravado na auditoria.

CREATE TABLE mc.user_credentials (
  user_id              uuid PRIMARY KEY REFERENCES mc.users (id) ON DELETE CASCADE,
  password_hash        text NOT NULL CHECK (password_hash LIKE '$argon2id$%'),
  password_changed_at  timestamptz NOT NULL DEFAULT now(),
  failed_attempts      integer NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until         timestamptz,
  last_failed_at       timestamptz
);

CREATE TABLE mc.user_totp (
  user_id       uuid PRIMARY KEY REFERENCES mc.users (id) ON DELETE CASCADE,
  secret_enc    text NOT NULL,
  confirmed_at  timestamptz,
  -- Último intervalo de 30 s aceito: o mesmo código não vale duas vezes (anti-replay).
  last_step     bigint NOT NULL DEFAULT 0,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE mc.user_recovery_codes (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  code_hash  text NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code_hash)
);

CREATE TABLE mc.user_sessions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES mc.users (id) ON DELETE CASCADE,
  token_hash    text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL,
  -- Quando a sessão passou pelo segundo fator (NULL = ainda não).
  mfa_at        timestamptz,
  revoked_at    timestamptz
);
CREATE INDEX user_sessions_user_idx ON mc.user_sessions (user_id, created_at DESC)
  WHERE revoked_at IS NULL;

ALTER TABLE mc.user_credentials    ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.user_totp           ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.user_recovery_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.user_sessions       ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON mc.user_credentials, mc.user_totp, mc.user_recovery_codes, mc.user_sessions
  FROM PUBLIC, mc_app, mc_worker;

-- ---------------------------------------------------------------------------------------------------
-- Funções (todas SECURITY DEFINER; dono = quem migra, que não está sujeito ao RLS)
-- ---------------------------------------------------------------------------------------------------

CREATE FUNCTION mc.auth_register(p_email text, p_name text, p_hash text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO mc.users (email, display_name) VALUES (lower(btrim(p_email)), btrim(p_name))
  RETURNING id INTO v_id;
  INSERT INTO mc.user_credentials (user_id, password_hash) VALUES (v_id, p_hash);
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (v_id, 'usuario', 'cadastro', 'usuario', v_id::text);
  RETURN v_id;
END
$$;

-- Dados para conferir o login. Só usuário humano ativo, com credencial.
CREATE FUNCTION mc.auth_get_login(p_email text)
RETURNS TABLE (user_id uuid, password_hash text, locked_until timestamptz, has_totp boolean, mfa_mandatory boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT u.id, c.password_hash, c.locked_until,
         EXISTS (SELECT 1 FROM mc.user_totp t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL),
         EXISTS (SELECT 1 FROM mc.memberships m
                  WHERE m.user_id = u.id AND m.status = 'ativo' AND m.role IN ('administrador', 'financeiro'))
    FROM mc.users u JOIN mc.user_credentials c ON c.user_id = u.id
   WHERE u.email = lower(btrim(p_email)) AND u.status = 'ativo' AND u.kind = 'humano'
$$;

-- Bloqueio progressivo: a partir da 5ª falha seguida, 1, 2, 4, 8... minutos (teto de 60).
CREATE FUNCTION mc.auth_record_failure(p_user uuid) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_until timestamptz;
  v_n integer;
BEGIN
  UPDATE mc.user_credentials
     SET failed_attempts = failed_attempts + 1,
         last_failed_at = now(),
         locked_until = CASE
           WHEN failed_attempts + 1 >= 5
             -- expoente limitado a 6 (2^6 = 64 > 60): sem isto, ~36 falhas seguidas estouram o integer
             THEN now() + make_interval(mins => LEAST(60, (power(2, LEAST(failed_attempts + 1 - 5, 6)))::integer))
           ELSE locked_until END
   WHERE user_id = p_user
  RETURNING locked_until, failed_attempts INTO v_until, v_n;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id, metadata)
  VALUES (p_user, 'usuario', 'login_falha', 'usuario', p_user::text, jsonb_build_object('tentativas', v_n));
  RETURN v_until;
END
$$;

CREATE FUNCTION mc.auth_record_success(p_user uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  UPDATE mc.user_credentials SET failed_attempts = 0, locked_until = NULL WHERE user_id = p_user;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (p_user, 'usuario', 'login_ok', 'usuario', p_user::text);
END
$$;

CREATE FUNCTION mc.auth_create_session(p_user uuid, p_token_hash text, p_ttl interval, p_mfa boolean)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  INSERT INTO mc.user_sessions (user_id, token_hash, expires_at, mfa_at)
  VALUES (p_user, p_token_hash, now() + p_ttl, CASE WHEN p_mfa THEN now() END)
  RETURNING id INTO v_id;
  -- No máximo 10 sessões ativas por usuário: as mais antigas são revogadas.
  UPDATE mc.user_sessions SET revoked_at = now()
   WHERE id IN (
     SELECT id FROM mc.user_sessions
      WHERE user_id = p_user AND revoked_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC OFFSET 10);
  RETURN v_id;
END
$$;

-- Valida a sessão (não revogada, não expirada, dentro do tempo ocioso, usuário ativo) e devolve o contexto.
-- Equipe (moderador/financeiro/administrador) tem tempo ocioso de no máximo 4 h.
CREATE FUNCTION mc.auth_get_session(p_token_hash text, p_idle interval)
RETURNS TABLE (
  session_id uuid, user_id uuid, email text, display_name text, mfa boolean,
  totp_enrolled boolean, mfa_mandatory boolean, is_staff boolean, expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  s mc.user_sessions%ROWTYPE;
  v_mandatory boolean;
  v_staff boolean;
  v_idle interval;
BEGIN
  SELECT * INTO s FROM mc.user_sessions x
   WHERE x.token_hash = p_token_hash AND x.revoked_at IS NULL AND x.expires_at > now();
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM mc.users u WHERE u.id = s.user_id AND u.status = 'ativo') THEN RETURN; END IF;

  SELECT COALESCE(bool_or(m.role IN ('administrador', 'financeiro')), false),
         COALESCE(bool_or(m.role IN ('moderador', 'financeiro', 'administrador')), false)
    INTO v_mandatory, v_staff
    FROM mc.memberships m WHERE m.user_id = s.user_id AND m.status = 'ativo';

  v_idle := CASE WHEN v_staff THEN LEAST(p_idle, interval '4 hours') ELSE p_idle END;
  IF s.last_seen_at < now() - v_idle THEN
    UPDATE mc.user_sessions SET revoked_at = now() WHERE id = s.id;
    RETURN;
  END IF;
  IF s.last_seen_at < now() - interval '1 minute' THEN
    UPDATE mc.user_sessions SET last_seen_at = now() WHERE id = s.id;
  END IF;

  RETURN QUERY
  SELECT s.id, u.id, u.email, u.display_name, s.mfa_at IS NOT NULL,
         EXISTS (SELECT 1 FROM mc.user_totp t WHERE t.user_id = u.id AND t.confirmed_at IS NOT NULL),
         v_mandatory, v_staff, s.expires_at
    FROM mc.users u WHERE u.id = s.user_id;
END
$$;

CREATE FUNCTION mc.auth_session_mfa(p_session uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  UPDATE mc.user_sessions SET mfa_at = now() WHERE id = p_session AND revoked_at IS NULL
$$;

CREATE FUNCTION mc.auth_revoke_session(p_token_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_user uuid;
BEGIN
  UPDATE mc.user_sessions SET revoked_at = now()
   WHERE token_hash = p_token_hash AND revoked_at IS NULL RETURNING user_id INTO v_user;
  IF v_user IS NOT NULL THEN
    INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
    VALUES (v_user, 'usuario', 'logout', 'usuario', v_user::text);
  END IF;
END
$$;

-- Segundo fator (TOTP). Só se cadastra enquanto NÃO houver um confirmado (trocar exige desativar antes).
CREATE FUNCTION mc.auth_totp_begin(p_user uuid, p_secret_enc text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mc.user_totp WHERE user_id = p_user AND confirmed_at IS NOT NULL) THEN
    RETURN false;
  END IF;
  INSERT INTO mc.user_totp (user_id, secret_enc) VALUES (p_user, p_secret_enc)
  ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, last_step = 0, created_at = now();
  RETURN true;
END
$$;

CREATE FUNCTION mc.auth_totp_get(p_user uuid)
RETURNS TABLE (secret_enc text, confirmed boolean, last_step bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT t.secret_enc, t.confirmed_at IS NOT NULL, t.last_step FROM mc.user_totp t WHERE t.user_id = p_user
$$;

-- Confirma o cadastro do TOTP com o 1º código válido e grava os códigos de recuperação (só o HMAC).
CREATE FUNCTION mc.auth_totp_confirm(p_user uuid, p_step bigint, p_code_hashes text[]) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_ok boolean;
BEGIN
  UPDATE mc.user_totp SET confirmed_at = now(), last_step = p_step
   WHERE user_id = p_user AND confirmed_at IS NULL RETURNING true INTO v_ok;
  IF v_ok IS NOT TRUE THEN RETURN false; END IF;
  DELETE FROM mc.user_recovery_codes WHERE user_id = p_user;
  INSERT INTO mc.user_recovery_codes (user_id, code_hash)
  SELECT p_user, h FROM unnest(p_code_hashes) AS h;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (p_user, 'usuario', 'mfa_ativado', 'usuario', p_user::text);
  RETURN true;
END
$$;

-- Aceita cada intervalo de 30 s uma única vez (o mesmo código capturado não serve de novo).
CREATE FUNCTION mc.auth_totp_use_step(p_user uuid, p_step bigint) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  WITH u AS (
    UPDATE mc.user_totp SET last_step = p_step
     WHERE user_id = p_user AND confirmed_at IS NOT NULL AND last_step < p_step RETURNING 1)
  SELECT EXISTS (SELECT 1 FROM u)
$$;

CREATE FUNCTION mc.auth_use_recovery(p_user uuid, p_code_hash text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_ok boolean;
BEGIN
  UPDATE mc.user_recovery_codes SET used_at = now()
   WHERE user_id = p_user AND code_hash = p_code_hash AND used_at IS NULL RETURNING true INTO v_ok;
  IF v_ok IS TRUE THEN
    INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
    VALUES (p_user, 'usuario', 'mfa_codigo_recuperacao', 'usuario', p_user::text);
  END IF;
  RETURN COALESCE(v_ok, false);
END
$$;

CREATE FUNCTION mc.auth_recovery_remaining(p_user uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT count(*)::integer FROM mc.user_recovery_codes WHERE user_id = p_user AND used_at IS NULL
$$;

-- Eventos de segurança sem dado sensível (lista fechada de ações).
CREATE FUNCTION mc.auth_audit(p_user uuid, p_action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF p_action NOT IN ('mfa_ok', 'mfa_falha') THEN
    RAISE EXCEPTION 'ação de auditoria não permitida' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (p_user, 'usuario', p_action, 'usuario', p_user::text);
END
$$;

CREATE FUNCTION mc.auth_get_password_hash(p_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT password_hash FROM mc.user_credentials WHERE user_id = p_user
$$;

-- Troca a senha, zera o bloqueio e REVOGA todas as outras sessões do usuário.
CREATE FUNCTION mc.auth_change_password(p_user uuid, p_new_hash text, p_keep_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  UPDATE mc.user_credentials
     SET password_hash = p_new_hash, password_changed_at = now(), failed_attempts = 0, locked_until = NULL
   WHERE user_id = p_user;
  UPDATE mc.user_sessions SET revoked_at = now()
   WHERE user_id = p_user AND revoked_at IS NULL AND id IS DISTINCT FROM p_keep_session;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, action, object_type, object_id)
  VALUES (p_user, 'usuario', 'senha_alterada', 'usuario', p_user::text);
END
$$;

DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace AND p.proname LIKE 'auth\_%'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO mc_app', fn);
  END LOOP;
END
$$;
