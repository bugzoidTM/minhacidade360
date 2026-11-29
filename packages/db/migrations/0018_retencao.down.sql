DROP FUNCTION IF EXISTS mc.records_purge(integer);
DROP TRIGGER IF EXISTS business_history_no_update_delete ON mc.business_history;
CREATE TRIGGER business_history_no_update_delete BEFORE UPDATE OR DELETE ON mc.business_history
  FOR EACH ROW EXECUTE FUNCTION mc.audit_block_mutation();
DROP FUNCTION IF EXISTS mc.business_history_guard();
