DROP TRIGGER IF EXISTS memberships_audit ON mc.memberships;
DROP TRIGGER IF EXISTS cities_audit ON mc.cities;
DROP TRIGGER IF EXISTS users_audit ON mc.users;
DROP TABLE IF EXISTS mc.audit_logs;
DROP FUNCTION IF EXISTS mc.audit_row();
DROP FUNCTION IF EXISTS mc.audit_block_mutation();
