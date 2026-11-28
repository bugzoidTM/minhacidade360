DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace AND p.proname IN ('claim_refresh_business','claim_create','claim_cancel','claim_add_evidence','claim_decide','claim_list','claim_get','claims_purge_evidence')
  LOOP
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn);
  END LOOP;
END
$$;
DROP TABLE IF EXISTS mc.claim_evidence;
DROP TABLE IF EXISTS mc.claims;
DROP TYPE IF EXISTS mc.claim_request_status;
