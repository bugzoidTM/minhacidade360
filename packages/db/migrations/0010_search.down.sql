DROP INDEX IF EXISTS mc.businesses_city_published_idx;
DROP INDEX IF EXISTS mc.business_locations_hood_fold_trgm_idx;
DROP INDEX IF EXISTS mc.businesses_name_fold_trgm_idx;
DROP FUNCTION IF EXISTS mc.fold(text);
