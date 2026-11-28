DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace AND p.proname LIKE 'auth\_%'
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn);
  END LOOP;
END
$$;
DROP TABLE IF EXISTS mc.user_sessions;
DROP TABLE IF EXISTS mc.user_recovery_codes;
DROP TABLE IF EXISTS mc.user_totp;
DROP TABLE IF EXISTS mc.user_credentials;
