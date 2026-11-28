DROP INDEX IF EXISTS mc.businesses_city_published_idx;
DROP INDEX IF EXISTS mc.business_categories_primary_idx;
DROP INDEX IF EXISTS mc.business_locations_hood_fold_trgm_idx;
DROP INDEX IF EXISTS mc.businesses_name_fold_trgm_idx;
ALTER TABLE mc.business_locations DROP COLUMN IF EXISTS neighborhood_fold;
ALTER TABLE mc.businesses DROP COLUMN IF EXISTS name_fold;
DROP FUNCTION IF EXISTS mc.fold(text);
