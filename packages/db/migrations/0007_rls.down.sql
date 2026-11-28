DO $$
DECLARE
  p record;
  t record;
BEGIN
  FOR p IN SELECT schemaname, tablename, policyname FROM pg_policies WHERE schemaname = 'mc' LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON %I.%I', p.policyname, p.schemaname, p.tablename);
  END LOOP;
  FOR t IN SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
           WHERE n.nspname = 'mc' AND c.relkind = 'r' AND c.relrowsecurity LOOP
    EXECUTE format('ALTER TABLE mc.%I DISABLE ROW LEVEL SECURITY', t.relname);
  END LOOP;
END
$$;

DROP TRIGGER IF EXISTS businesses_restricted_columns ON mc.businesses;
DROP FUNCTION IF EXISTS mc.businesses_restricted_columns_guard();
DROP FUNCTION IF EXISTS mc.business_is_importable(uuid);
DROP FUNCTION IF EXISTS mc.business_is_public(uuid);
DROP FUNCTION IF EXISTS mc.city_is_public(uuid);
DROP FUNCTION IF EXISTS mc.is_admin();
DROP FUNCTION IF EXISTS mc.can_anywhere(text);
DROP FUNCTION IF EXISTS mc.can(text, uuid, uuid);
DROP FUNCTION IF EXISTS mc.role_permissions(mc.membership_role, text[]);
