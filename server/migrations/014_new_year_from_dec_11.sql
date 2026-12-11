-- The New Year design now starts on 11 December (it used to start on the 15th) and still ends on 5 January, every year.
-- Only the built-in row with the old shipped start date is moved: a date an admin chose by hand is kept.
UPDATE site_themes SET starts_on = '2026-12-11' WHERE id = 'new-year' AND builtin = 1 AND starts_on = '2026-12-15';
