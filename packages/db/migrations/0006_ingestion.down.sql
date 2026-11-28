DROP TRIGGER IF EXISTS businesses_publish ON mc.businesses;
DROP FUNCTION IF EXISTS mc.businesses_publish_guard();
DROP TABLE IF EXISTS mc.suppressions;
DROP TABLE IF EXISTS mc.field_provenance;
DROP TABLE IF EXISTS mc.source_records;
