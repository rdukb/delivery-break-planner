INSTALL spatial;
INSTALL httpfs;
LOAD spatial;
LOAD httpfs;

SET s3_region = 'us-west-2';
SET geometry_always_xy = true;

SET VARIABLE latest_release = (
  SELECT latest FROM 'https://stac.overturemaps.org/catalog.json'
);
SET VARIABLE places_path =
  's3://overturemaps-us-west-2/release/' || getvariable('latest_release') || '/theme=places/type=place/*';

SET VARIABLE xmin = -121.985;
SET VARIABLE xmax = -121.925;
SET VARIABLE ymin =  37.285;
SET VARIABLE ymax =  37.335;

CREATE OR REPLACE TEMP TABLE campbell_places AS
SELECT
  id,
  names.primary AS name,
  basic_category,
  taxonomy.primary AS primary_category,
  taxonomy.hierarchy AS taxonomy_hierarchy,
  CAST(taxonomy AS JSON)::VARCHAR AS taxonomy_json,
  confidence,
  operating_status,
  addresses[1].freeform AS address_freeform,
  addresses[1].locality AS locality,
  CAST(sources AS JSON)::VARCHAR AS sources_json,
  geometry
FROM read_parquet(getvariable('places_path'), filename = true, hive_partitioning = 1)
WHERE
  bbox.xmin BETWEEN getvariable('xmin') AND getvariable('xmax')
  AND bbox.ymin BETWEEN getvariable('ymin') AND getvariable('ymax')
  AND names.primary IS NOT NULL
  AND COALESCE(operating_status, 'unknown') NOT IN ('permanently_closed', 'temporarily_closed')
  AND confidence >= 0.70
  AND taxonomy.primary IN (
    'coffee_shop', 'cafe', 'coffee_roastery',
    'bakery', 'bagel_shop', 'donut_shop',
    'fast_food_restaurant', 'sandwich_shop', 'delicatessen', 'diner',
    'supermarket', 'grocery_store', 'convenience_store', 'gas_station'
  );

SELECT getvariable('latest_release') AS overture_release, COUNT(*) AS candidate_count
FROM campbell_places;

COPY (
  SELECT
    id,
    name,
    basic_category,
    primary_category,
    CAST(taxonomy_hierarchy AS JSON)::VARCHAR AS taxonomy_hierarchy_json,
    taxonomy_json,
    round(confidence, 4) AS confidence,
    COALESCE(operating_status, 'unverified') AS operating_status,
    address_freeform,
    locality,
    sources_json,
    geometry
  FROM campbell_places
  ORDER BY confidence DESC, name ASC
) TO 'data/overture_places_campbell.geojson'
WITH (FORMAT GDAL, DRIVER 'GeoJSON', SRS 'EPSG:4326');
