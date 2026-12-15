// Seasonal & holiday site themes: which decorative theme the player site shows today, and the admin switches that
// control it. The Standard theme (the original Mateo design) is "no theme" and is always the fallback.
import { getDb, getSetting, setSetting, now } from './db.mjs';

// Every built-in theme has its own complete design (drawn by js/site-theme-art.js, styled by css/site-themes.css); the
// `decoration` column holds the design id. Custom themes pick one of these designs and their own colours.
// 'none' = only the colour glow, no artwork.
export const HOLIDAY_DESIGNS = ['new-year', 'christmas', 'valentines-day', 'womens-day', 'navruz', 'april-fools', 'earth-day', 'childrens-day',
  'world-chess-day', 'world-teachers-day', 'halloween', 'thanksgiving',
  'ramadan', 'eid-al-fitr', 'eid-al-adha'];
export const SEASON_DESIGNS = ['winter', 'spring', 'summer', 'autumn'];
export const DECORATIONS = [...HOLIDAY_DESIGNS, ...SEASON_DESIGNS, 'none'];
export const THEME_TYPES = ['holiday', 'season', 'custom'];
export const TIMEZONE = 'Asia/Tashkent';
export const SITE_THEME_DEFAULTS = Object.freeze({
  mode: 'standard',           // 'automatic' | 'standard' — Standard always shows the original design
  detection: true,            // automatic mode: pick the theme by today's date
  seasonalEffects: true,      // season themes (winter, spring …) may be picked
  holidayDecorations: true,   // draw the decoration layer (snow, petals …); off = only the colour glow
  animations: true,           // decorations move
  manual: null,               // { id, until: 'YYYY-MM-DD' | null } — overrides automatic detection
});

// Built-in themes, one per holiday and season, each with its own design (design id = theme id). Recurring ones repeat
// every year (only month and day count). Ramadan, the two Eids and Thanksgiving move every year, so their dates are
// set for the next occurrence and the administrator updates them in Theme Management. Where windows overlap
// (e.g. Christmas inside the New Year window) the higher priority wins.
export const BUILTIN_THEMES = [
  { id: 'new-year', name: 'New Year', type: 'holiday', priority: 80, starts_on: '2026-12-11', ends_on: '2027-01-05', recurring: 1, accent: '#e6c86e', accent2: '#2fa37a', decoration: 'new-year' },
  { id: 'christmas', name: 'Christmas', type: 'holiday', priority: 82, starts_on: '2026-12-23', ends_on: '2026-12-26', recurring: 1, accent: '#c8393f', accent2: '#e8c76a', decoration: 'christmas' },
  { id: 'valentines-day', name: "Valentine's Day", type: 'holiday', priority: 70, starts_on: '2027-02-12', ends_on: '2027-02-14', recurring: 1, accent: '#c8334a', accent2: '#f4a6b8', decoration: 'valentines-day' },
  { id: 'womens-day', name: "International Women's Day", type: 'holiday', priority: 80, starts_on: '2027-03-05', ends_on: '2027-03-08', recurring: 1, accent: '#e58fb0', accent2: '#f6d365', decoration: 'womens-day' },
  { id: 'navruz', name: 'Navruz', type: 'holiday', priority: 90, starts_on: '2027-03-18', ends_on: '2027-03-23', recurring: 1, accent: '#3fae5a', accent2: '#e0475b', decoration: 'navruz' },
  { id: 'april-fools', name: "April Fools' Day", type: 'holiday', priority: 60, starts_on: '2027-04-01', ends_on: '2027-04-01', recurring: 1, accent: '#ff8a3d', accent2: '#8b74ff', decoration: 'april-fools' },
  { id: 'earth-day', name: 'Earth Day', type: 'holiday', priority: 60, starts_on: '2027-04-20', ends_on: '2027-04-22', recurring: 1, accent: '#4cb86a', accent2: '#3b8fd9', decoration: 'earth-day' },
  { id: 'childrens-day', name: "International Children's Day", type: 'holiday', priority: 70, starts_on: '2027-05-30', ends_on: '2027-06-01', recurring: 1, accent: '#ff5f6d', accent2: '#ffc93c', decoration: 'childrens-day' },
  { id: 'world-chess-day', name: 'World Chess Day', type: 'holiday', priority: 85, starts_on: '2027-07-17', ends_on: '2027-07-20', recurring: 1, accent: '#e6c86e', accent2: '#f4f1e6', decoration: 'world-chess-day' },
  { id: 'world-teachers-day', name: "World Teachers' Day", type: 'holiday', priority: 70, starts_on: '2027-10-04', ends_on: '2027-10-05', recurring: 1, accent: '#7fc4ef', accent2: '#f2c14e', decoration: 'world-teachers-day' },
  { id: 'halloween', name: 'Halloween', type: 'holiday', priority: 60, starts_on: '2027-10-29', ends_on: '2027-10-31', recurring: 1, accent: '#ff8c1a', accent2: '#9b6cff', decoration: 'halloween' },
  { id: 'thanksgiving', name: 'Thanksgiving', type: 'holiday', priority: 60, starts_on: '2027-11-23', ends_on: '2027-11-25', recurring: 0, accent: '#d9822b', accent2: '#e6b84a', decoration: 'thanksgiving' },
  { id: 'ramadan', name: 'Ramadan', type: 'holiday', priority: 75, starts_on: '2027-02-08', ends_on: '2027-03-09', recurring: 0, accent: '#e6c86e', accent2: '#3fb3a5', decoration: 'ramadan' },
  { id: 'eid-al-fitr', name: 'Eid al-Fitr', type: 'holiday', priority: 95, starts_on: '2027-03-10', ends_on: '2027-03-12', recurring: 0, accent: '#f3d27a', accent2: '#3ab795', decoration: 'eid-al-fitr' },
  { id: 'eid-al-adha', name: 'Eid al-Adha', type: 'holiday', priority: 95, starts_on: '2027-05-16', ends_on: '2027-05-19', recurring: 0, accent: '#d9a94a', accent2: '#26a06a', decoration: 'eid-al-adha' },
  { id: 'winter', name: 'Winter', type: 'season', priority: 10, starts_on: '2026-12-01', ends_on: '2027-02-29', recurring: 1, accent: '#8fc3e8', accent2: '#eef6fc', decoration: 'winter' },
  { id: 'spring', name: 'Spring', type: 'season', priority: 10, starts_on: '2027-03-01', ends_on: '2027-05-31', recurring: 1, accent: '#8cc68a', accent2: '#f6c6d6', decoration: 'spring' },
  { id: 'summer', name: 'Summer', type: 'season', priority: 10, starts_on: '2027-06-01', ends_on: '2027-08-31', recurring: 1, accent: '#f2b544', accent2: '#3fb8c4', decoration: 'summer' },
  { id: 'autumn', name: 'Autumn', type: 'season', priority: 10, starts_on: '2027-09-01', ends_on: '2027-11-30', recurring: 1, accent: '#d2742f', accent2: '#e8a94a', decoration: 'autumn' },
];
// Never shown: removed from the catalogue on purpose and deleted from existing databases (Islamic New Year and Mawlid by
// migration 012; the national holidays of Uzbekistan by migration 015, so only international holidays remain).
export const REMOVED_THEMES = ['islamic-new-year', 'mawlid', 'mawlid-an-nabi', 'independence-day', 'teachers-day', 'constitution-day'];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
export const validDate = (s) => typeof s === 'string' && DATE_RE.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

// ---- movable holidays ------------------------------------------------------------------------------------------
// Ramadan and the two Eids follow the Islamic (Umm al-Qura) calendar, Thanksgiving the fourth Thursday of November.
// Their days are computed for every year, so nobody has to type new dates each year; an administrator can still shift
// them (date_offset) when a holiday is observed a day earlier or later, or switch the rule off and use fixed dates.
export const MOVABLE_RULES = ['ramadan', 'eid-al-fitr', 'eid-al-adha', 'thanksgiving'];
const HIJRI = (() => {
  try {
    const f = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' });
    return f.resolvedOptions().calendar === 'islamic-umalqura' ? f : null;
  } catch { return null; }
})();
export const hijriAvailable = () => !!HIJRI;
export const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function hijri(ymd) {
  const parts = HIJRI.formatToParts(new Date(ymd + 'T12:00:00Z'));
  const get = (k) => Number(parts.find((p) => p.type === k)?.value);
  return { m: get('month'), d: get('day') };
}
// Is the movable holiday `rule` on the Gregorian day `ymd`? null when the rule cannot be computed here.
export function movableOn(rule, ymd) {
  if (rule === 'thanksgiving') {
    const d = new Date(ymd + 'T12:00:00Z');
    if (d.getUTCMonth() !== 10) return false;
    const firstDow = new Date(Date.UTC(d.getUTCFullYear(), 10, 1)).getUTCDay();
    const thursday = 1 + ((4 - firstDow + 7) % 7) + 21; // the fourth Thursday
    return d.getUTCDate() >= thursday - 2 && d.getUTCDate() <= thursday;
  }
  if (!HIJRI) return null;
  const h = hijri(ymd);
  if (rule === 'ramadan') return h.m === 9;
  if (rule === 'eid-al-fitr') return h.m === 10 && h.d <= 3;
  if (rule === 'eid-al-adha') return h.m === 12 && h.d >= 10 && h.d <= 13;
  return null;
}

// Today's date (YYYY-MM-DD) in Uzbekistan.
export const todayIn = (date = new Date(), timeZone = TIMEZONE) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);

export const themeRow = (r) => ({ id: r.id, name: r.name, type: r.type, builtin: !!r.builtin, enabled: !!r.enabled, priority: r.priority,
  startsOn: r.starts_on, endsOn: r.ends_on, recurring: !!r.recurring, accent: r.accent, accent2: r.accent2, decoration: r.decoration,
  autoDates: r.auto_dates || null, dateOffset: r.date_offset || 0 });

// Is the theme's date window open on `today`? Recurring windows compare month-day and may wrap over New Year.
export function isActiveOn(t, today) {
  if (t.autoDates) { const on = movableOn(t.autoDates, addDays(today, -(t.dateOffset || 0))); if (on !== null) return on; }
  if (!t.recurring) return t.startsOn <= today && today <= t.endsOn;
  const md = today.slice(5), s = t.startsOn.slice(5), e = t.endsOn.slice(5);
  return s <= e ? s <= md && md <= e : md >= s || md <= e;
}

// The days of the occurrence of `t` that contains `today` ({ start, end }), or null when it is not active then.
export function windowOf(t, today, max = 400) {
  if (!isActiveOn(t, today)) return null;
  let start = today, end = today;
  for (let i = 0; i < max && isActiveOn(t, addDays(start, -1)); i++) start = addDays(start, -1);
  for (let i = 0; i < max && isActiveOn(t, addDays(end, 1)); i++) end = addDays(end, 1);
  return { start, end };
}
// The next occurrence starting after `today` (or the current one), for the admin table.
export function nextWindow(t, today, horizon = 760) {
  const cur = windowOf(t, today);
  if (cur) return cur;
  for (let i = 1; i <= horizon; i++) { const d = addDays(today, i); if (isActiveOn(t, d)) return windowOf(t, d); }
  return null;
}
// An occurrence key: the same theme next year (or the next holiday, or the next season) has another key, so a player's
// "standard board" choice for this one does not hide the next one.
export function occurrenceKey(theme, today, reason) {
  if (!theme) return null;
  if (reason === 'manual') return `${theme.id}@manual`;
  return `${theme.id}@${windowOf(theme, today)?.start || today}`;
}

const TYPE_RANK = { holiday: 2, custom: 1, season: 0 };

// Which theme the site shows. Order: Standard mode → manual activation → date detection → Standard.
export function resolveSiteTheme(themes, settings, today) {
  const s = { ...SITE_THEME_DEFAULTS, ...settings };
  if (s.mode !== 'automatic') return { theme: null, reason: 'standard' };
  if (s.manual?.id) {
    const t = themes.find((x) => x.id === s.manual.id && x.enabled);
    if (t && (!s.manual.until || today <= s.manual.until)) return { theme: t, reason: 'manual' };
  }
  if (!s.detection) return { theme: null, reason: 'no-detection' };
  const open = themes.filter((t) => t.enabled && isActiveOn(t, today) && (t.type !== 'season' || s.seasonalEffects));
  open.sort((a, b) => b.priority - a.priority || TYPE_RANK[b.type] - TYPE_RANK[a.type] || a.id.localeCompare(b.id));
  return open[0] ? { theme: open[0], reason: 'automatic' } : { theme: null, reason: 'none' };
}

// ---- storage ---------------------------------------------------------------------------------------------------
let seeded = false;
export async function ensureBuiltinThemes(force = false) {
  if (seeded && !force) return;
  const d = getDb(), ts = now();
  // One statement for every built-in theme: a fresh serverless instance pays one database round trip here, not one per theme.
  await d.prepare(`INSERT INTO site_themes(id, name, type, builtin, enabled, priority, starts_on, ends_on, recurring, accent, accent2, decoration, auto_dates, created_at, updated_at)
    VALUES ${BUILTIN_THEMES.map(() => '(?,?,?,1,1,?,?,?,?,?,?,?,?,?,?)').join(', ')} ON CONFLICT(id) DO NOTHING`)
    .run(...BUILTIN_THEMES.flatMap((t) => [t.id, t.name, t.type, t.priority, t.starts_on, t.ends_on, t.recurring, t.accent, t.accent2, t.decoration, MOVABLE_RULES.includes(t.id) ? t.id : null, ts, ts]));
  seeded = true;
}
export async function listThemes() {
  await ensureBuiltinThemes();
  const rows = await getDb().prepare('SELECT * FROM site_themes ORDER BY builtin DESC, CASE type WHEN \'holiday\' THEN 0 WHEN \'custom\' THEN 1 ELSE 2 END, starts_on, id').all();
  return rows.map(themeRow);
}
export async function siteThemeSettings() { return { ...SITE_THEME_DEFAULTS, ...((await getSetting('siteThemes', null)) || {}) }; }
export async function saveSiteThemeSettings(next, by) { await setSetting('siteThemes', next, by); return next; }
export async function currentSiteTheme(date = new Date()) {
  const [themes, settings] = await Promise.all([listThemes(), siteThemeSettings()]);
  const today = todayIn(date);
  const r = resolveSiteTheme(themes, settings, today);
  return { today, settings, themes, ...r, key: occurrenceKey(r.theme, today, r.reason) };
}

// Restore every built-in theme to its shipped dates, colours and priority (custom themes are kept).
export async function resetBuiltinThemes() {
  const d = getDb(), ts = now();
  const up = d.prepare('UPDATE site_themes SET name = ?, type = ?, enabled = 1, priority = ?, starts_on = ?, ends_on = ?, recurring = ?, accent = ?, accent2 = ?, decoration = ?, auto_dates = ?, date_offset = 0, updated_at = ? WHERE id = ?');
  for (const t of BUILTIN_THEMES) await up.run(t.name, t.type, t.priority, t.starts_on, t.ends_on, t.recurring, t.accent, t.accent2, t.decoration, MOVABLE_RULES.includes(t.id) ? t.id : null, ts, t.id);
  await ensureBuiltinThemes(true);
}

// Checks an admin-submitted theme. Returns { value, problems }.
export function checkTheme(b, { builtin = false, id = null } = {}) {
  const P = [];
  const add = (path, message) => P.push({ path, message });
  const name = typeof b.name === 'string' ? b.name.replace(/[<>]/g, '').trim() : '';
  if (!name || name.length > 40) add('name', 'Enter a name of 1–40 characters.');
  const type = builtin ? null : (b.type ?? 'custom');
  if (!builtin && !THEME_TYPES.includes(type)) add('type', 'Choose a theme type.');
  if (!validDate(b.startsOn)) add('startsOn', 'Enter a valid activation date.');
  if (!validDate(b.endsOn)) add('endsOn', 'Enter a valid expiration date.');
  const recurring = !!b.recurring;
  if (!recurring && validDate(b.startsOn) && validDate(b.endsOn) && b.endsOn < b.startsOn) add('endsOn', 'The expiration date must be on or after the activation date.');
  const priority = Number(b.priority);
  if (!Number.isInteger(priority) || priority < 0 || priority > 100) add('priority', 'Priority must be a whole number from 0 to 100.');
  if (!COLOR_RE.test(b.accent || '')) add('accent', 'Choose a colour.');
  if (!COLOR_RE.test(b.accent2 || '')) add('accent2', 'Choose a colour.');
  if (!DECORATIONS.includes(b.decoration)) add('decoration', 'Choose a design.');
  const dateOffset = b.dateOffset === undefined || b.dateOffset === '' ? 0 : Number(b.dateOffset);
  if (!Number.isInteger(dateOffset) || dateOffset < -3 || dateOffset > 3) add('dateOffset', 'The shift must be a whole number of days from −3 to 3.');
  const autoDates = builtin && MOVABLE_RULES.includes(id) && b.autoDates !== false ? id : null;
  return { problems: P, value: { autoDates, dateOffset, name, type, startsOn: b.startsOn, endsOn: b.endsOn, recurring, priority, accent: String(b.accent).toLowerCase(), accent2: String(b.accent2).toLowerCase(), decoration: b.decoration, enabled: b.enabled === undefined ? true : !!b.enabled } };
}

// What the player site needs (no admin details).
export const publicTheme = (t) => (t ? { id: t.id, name: t.name, type: t.type, builtin: t.builtin, design: t.decoration, accent: t.accent, accent2: t.accent2, decoration: t.decoration } : null);
