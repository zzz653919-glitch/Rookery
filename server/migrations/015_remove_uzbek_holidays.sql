-- Only international holidays stay in the catalogue: the national holidays of Uzbekistan (Independence Day, Teachers'
-- and Mentors' Day, Constitution Day) are removed, together with their designs. Custom themes that used one of those
-- designs keep their colours and dates and show no artwork.
DELETE FROM site_themes WHERE builtin = 1 AND id IN ('independence-day', 'teachers-day', 'constitution-day');
UPDATE site_themes SET decoration = 'none' WHERE builtin = 0 AND decoration IN ('independence-day', 'teachers-day', 'constitution-day');
