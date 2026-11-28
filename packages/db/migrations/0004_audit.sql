-- 0004 — Trilha de auditoria imutável (append-only) e gatilho genérico por lista de colunas.
-- O gatilho registra SOMENTE os nomes/valores das colunas listadas (nunca PII por acidente).

CREATE TABLE mc.audit_logs (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  -- Sem FK de propósito: a trilha sobrevive à exclusão do usuário.
  actor_id     uuid,
  actor_kind   text NOT NULL DEFAULT 'sistema' CHECK (actor_kind IN ('usuario', 'sistema')),
  city_id      uuid,
  action       text NOT NULL,
  object_type  text NOT NULL,
  object_id    text,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX audit_logs_city_at_idx ON mc.audit_logs (city_id, at DESC);
CREATE INDEX audit_logs_object_idx ON mc.audit_logs (object_type, object_id);

CREATE FUNCTION mc.audit_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs é append-only' USING ERRCODE = 'insufficient_privilege';
END
$$;

CREATE TRIGGER audit_logs_no_update_delete BEFORE UPDATE OR DELETE ON mc.audit_logs
  FOR EACH ROW EXECUTE FUNCTION mc.audit_block_mutation();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON mc.audit_logs
  FOR EACH STATEMENT EXECUTE FUNCTION mc.audit_block_mutation();

CREATE FUNCTION mc.audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  cols text[] := TG_ARGV;
  col text;
  meta jsonb := '{}'::jsonb;
  o jsonb := CASE WHEN TG_OP = 'INSERT' THEN '{}'::jsonb ELSE to_jsonb(OLD) END;
  n jsonb := CASE WHEN TG_OP = 'DELETE' THEN '{}'::jsonb ELSE to_jsonb(NEW) END;
  v_city uuid;
  v_actor uuid := mc.current_user_id();
BEGIN
  FOREACH col IN ARRAY cols LOOP
    IF TG_OP <> 'UPDATE' OR (o -> col) IS DISTINCT FROM (n -> col) THEN
      meta := meta || jsonb_build_object(col, jsonb_build_object('old', o -> col, 'new', n -> col));
    END IF;
  END LOOP;

  IF TG_OP = 'UPDATE' AND meta = '{}'::jsonb THEN
    RETURN NEW; -- nada de interesse mudou
  END IF;

  v_city := COALESCE(
    NULLIF(n ->> 'city_id', '')::uuid,
    NULLIF(o ->> 'city_id', '')::uuid,
    CASE WHEN TG_TABLE_NAME = 'cities'
         THEN COALESCE(NULLIF(n ->> 'id', '')::uuid, NULLIF(o ->> 'id', '')::uuid) END
  );

  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (
    v_actor,
    CASE WHEN v_actor IS NULL THEN 'sistema' ELSE 'usuario' END,
    v_city,
    lower(TG_OP),
    TG_TABLE_NAME,
    COALESCE(n ->> 'id', o ->> 'id'),
    meta
  );

  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION mc.audit_row() FROM PUBLIC;

CREATE TRIGGER memberships_audit AFTER INSERT OR UPDATE OR DELETE ON mc.memberships
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('user_id', 'role', 'city_id', 'business_id', 'status', 'permissions');
CREATE TRIGGER cities_audit AFTER INSERT OR UPDATE OR DELETE ON mc.cities
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('slug', 'status', 'is_test');
CREATE TRIGGER users_audit AFTER INSERT OR UPDATE OR DELETE ON mc.users
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('kind', 'status');

GRANT SELECT ON mc.audit_logs TO mc_app;
