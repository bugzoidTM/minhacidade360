-- 0008 — Versão do esquema visível ao runtime (para o /readyz), sem dar acesso a mc_ops.
CREATE FUNCTION mc.schema_version() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc_ops, pg_temp AS $$
  SELECT max(id) FROM mc_ops.schema_migrations
$$;

REVOKE ALL ON FUNCTION mc.schema_version() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.schema_version() TO mc_app, mc_worker;

-- Diagnóstico de segurança do papel de CONEXÃO (quem autenticou, session_user — não o papel efetivo
-- após SET ROLE, que um bug poderia reverter): não pode ser superusuário, BYPASSRLS nem dono de
-- objetos do esquema. O /readyz da API fica "not_ready" se qualquer um for verdadeiro.
CREATE FUNCTION mc.runtime_role_problems(p_role name DEFAULT session_user) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT COALESCE(
    (SELECT array_remove(ARRAY[
       CASE WHEN r.rolsuper THEN 'superusuario' END,
       CASE WHEN r.rolbypassrls THEN 'bypassrls' END,
       CASE WHEN EXISTS (
         SELECT 1 FROM pg_class c WHERE c.relnamespace = 'mc'::regnamespace AND c.relowner = r.oid
       ) THEN 'dono_de_objetos' END
     ], NULL)
     FROM pg_roles r WHERE r.rolname = p_role),
    ARRAY['papel_inexistente']
  )
$$;

REVOKE ALL ON FUNCTION mc.runtime_role_problems(name) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION mc.runtime_role_problems(name) TO mc_app, mc_worker;
