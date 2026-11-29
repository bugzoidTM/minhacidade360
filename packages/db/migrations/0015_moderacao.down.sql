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
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn);
  END LOOP;
END
$$;
DROP TABLE IF EXISTS mc.reports;
DROP TABLE IF EXISTS mc.corrections;
DROP TABLE IF EXISTS mc.business_history;
