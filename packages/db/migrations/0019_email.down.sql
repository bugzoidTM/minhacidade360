DROP TRIGGER IF EXISTS claims_mail ON mc.claims;
DROP TRIGGER IF EXISTS corrections_mail ON mc.corrections;
DROP TRIGGER IF EXISTS reports_mail ON mc.reports;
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
    EXECUTE format('DROP FUNCTION IF EXISTS %s', fn);
  END LOOP;
END
$$;
DROP TABLE IF EXISTS mc.mail_outbox;
DROP TABLE IF EXISTS mc.auth_tokens;
ALTER TABLE mc.users DROP COLUMN IF EXISTS email_verified_at;
