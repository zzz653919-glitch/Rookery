-- The platform is now called Mateo. The built-in news category keeps its internal slug 'rookery'
-- (stored articles and links refer to it); only the names shown to players change.
UPDATE world_categories SET name_en = 'Mateo', name_uz = 'Mateo', name_ru = 'Mateo' WHERE slug = 'rookery' AND name_en = 'Rookery';
