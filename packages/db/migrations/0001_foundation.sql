-- 0001 — Fundação: extensões, schema, papéis de runtime e utilitários.
-- Papéis de LOGIN são criados pela operação (runbook) e recebem GRANT mc_app / mc_worker.
-- Nenhum papel de runtime é dono de objeto, superusuário ou BYPASSRLS.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE SCHEMA IF NOT EXISTS mc;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_app') THEN
    CREATE ROLE mc_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mc_worker') THEN
    CREATE ROLE mc_worker NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA mc TO mc_app, mc_worker;

CREATE FUNCTION mc.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

-- Contexto de sessão definido pela API dentro de CADA transação (set_config(..., true)):
--   mc.user_id  = id do usuário autenticado (vazio = anônimo)
--   mc.mfa      = 'on' quando a sessão passou por MFA
CREATE FUNCTION mc.current_user_id() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('mc.user_id', true), '')::uuid
$$;

CREATE FUNCTION mc.mfa_ok() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT COALESCE(current_setting('mc.mfa', true), '') = 'on'
$$;
