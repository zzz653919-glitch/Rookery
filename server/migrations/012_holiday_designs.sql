-- Every holiday now has its own design and the catalogue changed (new holidays, new dates). The built-in themes are
-- removed here and inserted again with the new catalogue by server/site-themes.mjs on the next request.
-- Islamic New Year and Mawlid are not part of the catalogue: any such row is removed. Custom themes are kept and their
-- old decoration names are mapped to the matching design.
DELETE FROM site_themes WHERE builtin = 1;
DELETE FROM site_themes WHERE lower(id) LIKE '%mawlid%' OR lower(id) LIKE '%islamic-new-year%' OR lower(id) LIKE '%hijri%'
  OR lower(name) LIKE '%mawlid%' OR lower(name) LIKE '%islamic new year%' OR lower(name) LIKE '%hijri%';
UPDATE site_themes SET decoration = CASE decoration
  WHEN 'snow' THEN 'winter' WHEN 'sparkle' THEN 'new-year' WHEN 'lights' THEN 'christmas' WHEN 'petals' THEN 'spring'
  WHEN 'tulips' THEN 'navruz' WHEN 'crescent' THEN 'ramadan' WHEN 'confetti' THEN 'independence-day' WHEN 'leaves' THEN 'autumn'
  WHEN 'sun' THEN 'summer' ELSE decoration END
WHERE builtin = 0;
