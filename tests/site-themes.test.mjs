// Seasonal & holiday themes: the resolution rules and the Theme Management API (Automatic / Standard mode).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, newDataDir, removeDir, client } from './lib/server.mjs';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { resolveSiteTheme, isActiveOn, todayIn, movableOn, windowOf, nextWindow, occurrenceKey, hijriAvailable, checkTheme, BUILTIN_THEMES, SITE_THEME_DEFAULTS, DECORATIONS, REMOVED_THEMES } from '../server/site-themes.mjs';
import { DESIGNS, DESIGN_IDS, PHOTOS, photoFiles, designArt, previewSvg } from '../js/site-theme-art.js';

const T = BUILTIN_THEMES.map((t) => ({ id: t.id, name: t.name, type: t.type, enabled: true, priority: t.priority, startsOn: t.starts_on, endsOn: t.ends_on, recurring: !!t.recurring, accent: t.accent, accent2: t.accent2, decoration: t.decoration }));
const auto = (extra = {}) => ({ ...SITE_THEME_DEFAULTS, mode: 'automatic', ...extra });
const pick = (settings, day, themes = T) => resolveSiteTheme(themes, settings, day).theme?.id ?? null;

test('date windows: recurring windows repeat every year and may wrap over New Year', () => {
  const ny = T.find((t) => t.id === 'new-year');
  for (const d of ['2030-12-11', '2030-12-15', '2031-01-01', '2031-01-05']) assert.ok(isActiveOn(ny, d), d);
  assert.ok(!isActiveOn(ny, '2030-12-10'), 'the New Year design starts on 11 December');
  for (const d of ['2031-01-06', '2031-06-01']) assert.ok(!isActiveOn(ny, d), d);
  const ramadan = T.find((t) => t.id === 'ramadan');
  assert.ok(isActiveOn(ramadan, '2027-02-20')); assert.ok(!isActiveOn(ramadan, '2028-02-20'), 'lunar dates do not repeat');
  assert.ok(isActiveOn(T.find((t) => t.id === 'winter'), '2028-02-29'), 'leap day is still winter');
  assert.match(todayIn(new Date('2026-12-31T20:00:00Z')), /^2027-01-01$/, 'today is counted in Uzbekistan time');
});

test('resolution: automatic picks by priority, standard always wins, manual overrides, expiry falls back', () => {
  // 1. automatic ON → holiday theme (Navruz beats Spring; Christmas beats New Year beats Winter)
  assert.equal(pick(auto(), '2027-03-21'), 'navruz');
  assert.equal(pick(auto(), '2026-12-25'), 'christmas');
  assert.equal(pick(auto(), '2026-12-28'), 'new-year');
  assert.equal(pick(auto(), '2026-12-07'), 'winter', 'national holidays of Uzbekistan are not in the catalogue');
  assert.equal(pick(auto(), '2026-12-10'), 'winter');
  assert.equal(pick(auto(), '2026-12-11'), 'new-year');
  assert.equal(pick(auto(), '2027-09-01'), 'autumn');
  assert.equal(pick(auto(), '2027-10-01'), 'autumn');
  assert.equal(pick(auto(), '2027-03-11'), 'eid-al-fitr');
  assert.equal(pick(auto(), '2027-03-08'), 'womens-day', "Women's Day outranks Ramadan");
  assert.equal(pick(auto(), '2027-02-14'), 'ramadan', 'Ramadan outranks Valentine’s Day by default');
  // 2. automatic OFF (Standard mode) → no seasonal change at all, even with a manual theme
  assert.equal(pick({ ...SITE_THEME_DEFAULTS }, '2027-03-21'), null);
  assert.equal(pick(auto({ mode: 'standard', manual: { id: 'navruz', until: null } }), '2027-03-21'), null);
  // detection off → nothing automatic; seasonal effects off → seasons skipped, holidays still shown
  assert.equal(pick(auto({ detection: false }), '2027-03-21'), null);
  assert.equal(pick(auto({ seasonalEffects: false }), '2026-12-10'), null);
  assert.equal(pick(auto({ seasonalEffects: false }), '2026-12-28'), 'new-year');
  // priority is the administrator's: raise New Year above Christmas, Valentine's Day above Ramadan
  assert.equal(pick(auto(), '2026-12-25', T.map((t) => (t.id === 'new-year' ? { ...t, priority: 99 } : t))), 'new-year');
  assert.equal(pick(auto(), '2027-02-14', T.map((t) => (t.id === 'valentines-day' ? { ...t, priority: 99 } : t))), 'valentines-day');
  // 4. manual activation overrides detection
  assert.equal(pick(auto({ manual: { id: 'navruz', until: null } }), '2026-12-28'), 'navruz');
  // 5. manual expired → automatic result; manual expired and detection off → Standard
  assert.equal(pick(auto({ manual: { id: 'navruz', until: '2026-12-27' } }), '2026-12-28'), 'new-year');
  assert.equal(pick(auto({ manual: { id: 'navruz', until: '2026-12-28' } }), '2026-12-28'), 'navruz', 'the end date is inclusive');
  assert.equal(pick(auto({ detection: false, manual: { id: 'navruz', until: '2026-12-27' } }), '2026-12-28'), null);
  // a disabled theme is never shown, not even manually
  assert.equal(pick(auto({ manual: { id: 'navruz', until: null } }), '2026-12-28', T.map((t) => (t.id === 'navruz' ? { ...t, enabled: false } : t))), 'new-year');
});

// The day each holiday is celebrated (Asia/Tashkent), and the season that follows when it is over.
const HOLIDAY_DAYS = {
  'new-year': ['2027-01-01', '2027-01-06', 'winter'], christmas: ['2026-12-25', '2026-12-27', 'new-year'], 'valentines-day': ['2028-02-14', '2028-02-15', 'winter'],
  'womens-day': ['2027-03-08', '2028-03-09', 'spring'], navruz: ['2027-03-21', '2027-03-24', 'spring'], 'april-fools': ['2027-04-01', '2027-04-02', 'spring'],
  'earth-day': ['2027-04-22', '2027-04-23', 'spring'], 'childrens-day': ['2027-06-01', '2027-06-02', 'summer'], 'world-chess-day': ['2027-07-20', '2027-07-21', 'summer'],
  'world-teachers-day': ['2027-10-05', '2027-10-06', 'autumn'],
  halloween: ['2027-10-31', '2027-11-01', 'autumn'], thanksgiving: ['2027-11-25', '2027-11-26', 'autumn'],
  ramadan: ['2027-02-20', '2027-03-10', 'eid-al-fitr'], 'eid-al-fitr': ['2027-03-10', '2027-03-13', 'spring'], 'eid-al-adha': ['2027-05-16', '2027-05-20', 'spring'],
  winter: ['2027-01-20', '2028-03-01', 'spring'], spring: ['2027-04-15', '2027-06-01', 'childrens-day'], summer: ['2027-07-01', '2027-09-01', 'autumn'], autumn: ['2027-10-15', '2027-12-01', 'winter'],
};

test('every holiday and season: its own design, shown on its day, gone the day after', () => {
  assert.deepEqual(T.map((t) => t.id).sort(), Object.keys(HOLIDAY_DAYS).sort(), 'exactly the 15 international holidays and 4 seasons');
  assert.deepEqual([...DESIGN_IDS, 'none'], DECORATIONS, 'server and artwork know the same designs');
  for (const t of T) {
    const [day, after, next] = HOLIDAY_DAYS[t.id];
    assert.equal(t.decoration, t.id, `${t.id} uses its own design`);
    assert.equal(pick(auto(), day), t.id, `${t.id} is shown on ${day}`);
    assert.equal(pick(auto(), after), next, `${t.id} is over on ${after}`);
    const art = designArt(t.id, t.accent, t.accent2);
    for (const k of ['scene', 'badge', 'pattern', 'garland']) assert.ok(art[k] && !/undefined|NaN/.test(art[k]), `${t.id}: ${k}`);
    assert.ok(art.particles.length >= 2, `${t.id}: particles`);
    const ph = PHOTOS[t.id];
    if (ph) for (const f of photoFiles(ph)) assert.ok(existsSync(new URL(`../img/themes/${t.id}/${f}`, import.meta.url)), `${t.id}: picture ${f} is in the repository`);
    if (ph?.left || ph?.right) assert.ok(art.photo && /sd-ph-[lr]/.test(art.scene), `${t.id}: pictured corners`);
    else assert.ok(art.scene.includes('<g transform="translate'), `${t.id}: chess pieces`);
    assert.ok(!/undefined|NaN/.test(previewSvg(t.id, t.accent, t.accent2)), `${t.id}: admin preview`);
    if (t.type === 'holiday') assert.ok(DESIGNS[t.id].greet, `${t.id}: greeting`);
  }
  // designs differ from each other: no two share a scene, a pattern or a garland
  for (const k of ['scene', 'pattern', 'garland']) {
    const seen = new Set(T.map((t) => designArt(t.id, '#111111', '#222222')[k].replace(/st\d+-/g, '')));
    assert.equal(seen.size, T.length, `every design has its own ${k}`);
  }
  // every picture design belongs to a known design, and every picture file in img/themes/ is used by one
  for (const d of Object.keys(PHOTOS)) assert.ok(DESIGNS[d], `pictures for unknown design ${d}`);
  const used = new Set(Object.entries(PHOTOS).flatMap(([d, ph]) => photoFiles(ph).map((f) => `${d}/${f}`)));
  for (const d of readdirSync(new URL('../img/themes/', import.meta.url))) for (const f of readdirSync(new URL(`../img/themes/${d}/`, import.meta.url))) assert.ok(used.has(`${d}/${f}`), `unused picture img/themes/${d}/${f}`);
  // Islamic New Year, Mawlid and the national holidays of Uzbekistan are not part of the catalogue
  for (const t of T) assert.ok(!/mawlid|islamic|hijri|mavlud|uzbekistan|independence|constitution/i.test(t.id + t.name), t.id);
  for (const id of REMOVED_THEMES) assert.ok(!DESIGNS[id] && !T.some((t) => t.id === id), id);
});

test('movable holidays: Ramadan and the Eids follow the Islamic calendar every year, Thanksgiving the 4th Thursday', () => {
  assert.ok(hijriAvailable(), 'Node ships the Umm al-Qura calendar');
  const win = (rule, day) => windowOf({ autoDates: rule, dateOffset: 0 }, day);
  assert.deepEqual(win('ramadan', '2027-02-20'), { start: '2027-02-08', end: '2027-03-08' });
  assert.deepEqual(win('ramadan', '2028-02-10'), { start: '2028-01-28', end: '2028-02-25' }, 'a new year, new dates: nothing to type by hand');
  assert.deepEqual(win('eid-al-fitr', '2027-03-10'), { start: '2027-03-09', end: '2027-03-11' });
  assert.deepEqual(win('eid-al-adha', '2027-05-17'), { start: '2027-05-16', end: '2027-05-19' });
  assert.deepEqual(win('thanksgiving', '2027-11-24'), { start: '2027-11-23', end: '2027-11-25' });
  assert.equal(movableOn('thanksgiving', '2027-11-26'), false);
  // the administrator's shift (+1 when the day is observed a day later) moves the whole window
  const shifted = { autoDates: 'eid-al-fitr', dateOffset: 1 };
  assert.ok(!isActiveOn(shifted, '2027-03-09') && isActiveOn(shifted, '2027-03-12'));
  assert.deepEqual(nextWindow({ autoDates: 'eid-al-adha', dateOffset: 0 }, '2027-06-01').start.slice(0, 4), '2028');
  // the switch-off falls back to the fixed dates; the shift is limited
  const fixed = checkTheme({ name: 'Ramadan', type: 'holiday', startsOn: '2027-02-08', endsOn: '2027-03-09', recurring: false, priority: 90, accent: '#1f6b4a', accent2: '#e6c86e', decoration: 'ramadan', autoDates: false }, { builtin: true, id: 'ramadan' });
  assert.deepEqual(fixed.problems, []); assert.equal(fixed.value.autoDates, null);
  assert.equal(checkTheme({ name: 'Ramadan', type: 'holiday', startsOn: '2027-02-08', endsOn: '2027-03-09', recurring: false, priority: 90, accent: '#1f6b4a', accent2: '#e6c86e', decoration: 'ramadan' }, { builtin: true, id: 'ramadan' }).value.autoDates, 'ramadan');
  assert.ok(checkTheme({ name: 'Ramadan', type: 'holiday', startsOn: '2027-02-08', endsOn: '2027-03-09', recurring: false, priority: 90, accent: '#1f6b4a', accent2: '#e6c86e', decoration: 'ramadan', dateOffset: 9 }, { builtin: true, id: 'ramadan' }).problems.some((x) => x.path === 'dateOffset'));
  // each occurrence has its own key: a player's "standard board" choice ends when the next season or holiday starts
  const ny = T.find((t) => t.id === 'new-year');
  assert.equal(occurrenceKey(ny, '2026-12-20', 'scheduled'), 'new-year@2026-12-11');
  assert.equal(occurrenceKey(ny, '2027-12-20', 'scheduled'), 'new-year@2027-12-11');
  assert.equal(occurrenceKey(ny, '2027-01-03', 'scheduled'), 'new-year@2026-12-11', 'the window over New Year keeps one key');
  assert.equal(occurrenceKey(ny, '2026-12-20', 'manual'), 'new-year@manual');
});

test('every decoration lies behind the page; low corner pictures get room at the end of each page', () => {
  const low = (d) => designArt(d, '#111111', '#222222');
  assert.match(low('halloween').scene, /sd-ph-r[^"]*sd-low/); assert.ok(low('halloween').frontH > 0 && low('halloween').frontH <= 200);
  for (const d of Object.keys(PHOTOS)) if (low(d).photo) assert.ok(low(d).frontH <= 200, d);
  const css = readFileSync(new URL('../css/site-themes.css', import.meta.url), 'utf8');
  const js = readFileSync(new URL('../js/site-theme.js', import.meta.url), 'utf8');
  assert.match(css, /\.site-decor \{[^}]*z-index: 0;[^}]*pointer-events: none/, 'the decoration layer sits at the bottom and never catches a click');
  assert.match(css, /:root\.st-on \.main \{ position: relative; z-index: 1; \}/, 'the page content is drawn over every decoration');
  assert.doesNotMatch(css + js, /site-decor-front/, 'no copy of a picture is drawn in front of the page');
  assert.match(css, /:root\.st-front \.view::after \{ content: ''/, 'pages end with room for the low pictures');
});

test('migration 012 removes Islamic New Year and Mawlid, re-seeds built-ins and maps old decorations', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../server/migrations/011_site_themes.sql', import.meta.url), 'utf8'));
  const ins = db.prepare('INSERT INTO site_themes VALUES (?,?,?,?,1,50,?,?,1,?,?,?,?,?)');
  ins.run('navruz', 'Navruz', 'holiday', 1, '2027-03-14', '2027-03-24', '#000000', '#ffffff', 'tulips', 'x', 'x');
  ins.run('islamic-new-year', 'Islamic New Year', 'holiday', 0, '2027-06-16', '2027-06-17', '#000000', '#ffffff', 'crescent', 'x', 'x');
  ins.run('custom-mawlid', 'Mawlid an-Nabi', 'custom', 0, '2027-08-14', '2027-08-15', '#000000', '#ffffff', 'crescent', 'x', 'x');
  ins.run('custom-chess-week', 'Chess week', 'custom', 0, '2027-08-14', '2027-08-15', '#000000', '#ffffff', 'confetti', 'x', 'x');
  db.exec(readFileSync(new URL('../server/migrations/012_holiday_designs.sql', import.meta.url), 'utf8'));
  assert.deepEqual(db.prepare('SELECT id, decoration FROM site_themes').all().map((r) => ({ ...r })), [{ id: 'custom-chess-week', decoration: 'independence-day' }]);
});

test('migration 015 removes the national holidays of Uzbekistan; custom themes that used their designs keep only colours', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../server/migrations/011_site_themes.sql', import.meta.url), 'utf8'));
  const ins = db.prepare('INSERT INTO site_themes VALUES (?,?,?,?,1,50,?,?,1,?,?,?,?,?)');
  for (const id of ['navruz', 'independence-day', 'teachers-day', 'world-teachers-day', 'constitution-day']) ins.run(id, id, 'holiday', 1, '2027-01-01', '2027-01-02', '#000000', '#ffffff', id, 'x', 'x');
  ins.run('custom-flag-week', 'Flag week', 'custom', 0, '2027-08-14', '2027-08-15', '#000000', '#ffffff', 'independence-day', 'x', 'x');
  ins.run('custom-chess-week', 'Chess week', 'custom', 0, '2027-08-14', '2027-08-15', '#000000', '#ffffff', 'world-chess-day', 'x', 'x');
  db.exec(readFileSync(new URL('../server/migrations/015_remove_uzbek_holidays.sql', import.meta.url), 'utf8'));
  assert.deepEqual(db.prepare('SELECT id, decoration FROM site_themes ORDER BY id').all().map((r) => ({ ...r })), [
    { id: 'custom-chess-week', decoration: 'world-chess-day' }, { id: 'custom-flag-week', decoration: 'none' },
    { id: 'navruz', decoration: 'navruz' }, { id: 'world-teachers-day', decoration: 'world-teachers-day' }]);
});

let dir, srv, admin, anon;
before(async () => { dir = newDataDir(); srv = await startServer(dir); admin = client(srv.base); anon = client(srv.base); assert.equal((await admin.login()).status, 200); });
after(async () => { await srv?.stop(); removeDir(dir); });

const pub = async () => (await anon.get('/api/public/site-theme')).json;

test('Theme Management API: modes, manual activation, switches, custom themes, persistence', async () => {
  // only administrators
  for (const [m, p] of [['GET', '/api/admin/site-themes'], ['PUT', '/api/admin/site-themes/settings'], ['POST', '/api/admin/site-themes/activate'], ['POST', '/api/admin/site-themes/reset'], ['POST', '/api/admin/site-themes'], ['DELETE', '/api/admin/site-themes/navruz?confirm=navruz']]) {
    assert.equal((await anon.call(m, p, { body: m === 'GET' || m === 'DELETE' ? undefined : { mode: 'automatic' }, noCookie: true })).status, 401, `${m} ${p}`);
  }
  // default: Standard theme, all built-in themes listed
  let o = (await admin.get('/api/admin/site-themes')).json;
  assert.equal(o.settings.mode, 'standard'); assert.equal(o.active.theme, null);
  assert.deepEqual(o.themes.map((t) => t.id).sort(), Object.keys(HOLIDAY_DAYS).sort());
  assert.equal((await pub()).theme, null);

  // a custom theme that covers today with the top priority
  const today = o.today;
  assert.equal((await admin.post('/api/admin/site-themes', { name: 'Bad', startsOn: '2027-02-30', endsOn: today, priority: 500, accent: 'red', accent2: '#ffffff', decoration: 'fireworks' })).status, 400);
  const created = await admin.post('/api/admin/site-themes', { name: 'Chess Week <b>', type: 'custom', startsOn: today, endsOn: today, recurring: false, priority: 100, accent: '#123456', accent2: '#ABCDEF', decoration: 'confetti' });
  assert.equal(created.status, 400, 'old decoration names are not designs');
  const created2 = await admin.post('/api/admin/site-themes', { name: 'Chess Week <b>', type: 'custom', startsOn: today, endsOn: today, recurring: false, priority: 100, accent: '#123456', accent2: '#ABCDEF', decoration: 'world-chess-day' });
  assert.equal(created2.status, 201, created2.text);
  const cid = created2.json.id; assert.equal(created2.json.themes.find((t) => t.id === cid).name, 'Chess Week b');

  // Standard mode: still no theme
  assert.equal((await pub()).theme, null);
  // 1. Automatic ON → today's highest-priority theme is shown on the public site immediately
  o = (await admin.put('/api/admin/site-themes/settings', { mode: 'automatic' })).json;
  assert.equal(o.active.theme, cid); assert.equal(o.active.reason, 'automatic');
  let p = await pub(); assert.equal(p.theme.id, cid); assert.equal(p.theme.accent2, '#abcdef'); assert.equal(p.theme.design, 'world-chess-day'); assert.equal(p.theme.builtin, false); assert.equal(p.decorations, true);
  // 4. manual activation overrides
  assert.equal((await admin.post('/api/admin/site-themes/activate', { id: 'navruz', until: 'soon' })).status, 400);
  o = (await admin.post('/api/admin/site-themes/activate', { id: 'navruz' })).json;
  assert.deepEqual(o.active, { theme: 'navruz', reason: 'manual' }); assert.equal((await pub()).theme.id, 'navruz');
  // 5. manual expired yesterday → automatic choice again
  const yesterday = new Date(Date.parse(today + 'T12:00:00Z') - 86400000).toISOString().slice(0, 10);
  o = (await admin.post('/api/admin/site-themes/activate', { id: 'navruz', until: yesterday })).json;
  assert.deepEqual(o.active, { theme: cid, reason: 'automatic' });
  // disable current (manual cleared already → disables the automatic one), then enable it back
  o = (await admin.post('/api/admin/site-themes/disable-current', {})).json;
  assert.equal(o.themes.find((t) => t.id === cid).enabled, false); assert.notEqual(o.active.theme, cid);
  o = (await admin.put(`/api/admin/site-themes/${cid}`, { enabled: true })).json; assert.equal(o.active.theme, cid);
  // 6. decorations / animations switches reach the public site
  await admin.put('/api/admin/site-themes/settings', { holidayDecorations: false, animations: false });
  p = await pub(); assert.equal(p.decorations, false); assert.equal(p.animations, false); assert.equal(p.theme.id, cid, 'the colour theme stays, only decorations go');
  assert.equal((await admin.put('/api/admin/site-themes/settings', { animations: 'yes' })).status, 400);
  // every theme: its own preview and its own manual activation (and back)
  for (const t of BUILTIN_THEMES) {
    p = (await anon.get('/api/public/site-theme?preview=' + t.id)).json;
    assert.equal(p.theme.id, t.id); assert.equal(p.theme.design, t.id); assert.equal(p.preview, true); assert.equal(p.theme.builtin, true);
    o = (await admin.post('/api/admin/site-themes/activate', { id: t.id })).json;
    assert.deepEqual(o.active, { theme: t.id, reason: 'manual' }, t.id); assert.equal((await pub()).theme.id, t.id);
  }
  o = (await admin.post('/api/admin/site-themes/disable-current', {})).json; assert.deepEqual(o.active, { theme: cid, reason: 'automatic' });
  // edit a built-in theme: priority and dates; its type cannot change; it cannot be deleted
  const nav = o.themes.find((t) => t.id === 'navruz');
  o = (await admin.put('/api/admin/site-themes/navruz', { ...nav, priority: 100, type: 'season' })).json;
  assert.equal(o.themes.find((t) => t.id === 'navruz').priority, 100); assert.equal(o.themes.find((t) => t.id === 'navruz').type, 'holiday');
  assert.equal((await admin.del('/api/admin/site-themes/navruz?confirm=navruz')).status, 400);
  // 3. Standard mode → original design everywhere
  o = (await admin.put('/api/admin/site-themes/settings', { mode: 'standard' })).json;
  assert.equal(o.active.theme, null); assert.equal((await pub()).theme, null);
  await admin.put('/api/admin/site-themes/settings', { mode: 'automatic' });

  // 8. server restart → everything is still there
  await srv.stop();
  srv = await startServer(dir); admin = client(srv.base); anon = client(srv.base); assert.equal((await admin.login()).status, 200);
  o = (await admin.get('/api/admin/site-themes')).json;
  assert.equal(o.settings.mode, 'automatic'); assert.equal(o.settings.holidayDecorations, false); assert.equal(o.themes.find((t) => t.id === 'navruz').priority, 100);
  assert.equal(o.active.theme, cid); assert.equal((await pub()).theme.id, cid);

  // delete the custom theme (needs confirmation), then reset to defaults
  assert.equal((await admin.del(`/api/admin/site-themes/${cid}`)).status, 400);
  o = (await admin.del(`/api/admin/site-themes/${cid}?confirm=${cid}`)).json; assert.ok(!o.themes.some((t) => t.id === cid));
  o = (await admin.post('/api/admin/site-themes/reset', {})).json;
  assert.deepEqual(o.settings, { ...SITE_THEME_DEFAULTS }); assert.equal(o.themes.find((t) => t.id === 'navruz').priority, 90);
  const audit = (await admin.get('/api/admin/audit?pageSize=100')).json;
  assert.ok(JSON.stringify(audit).includes('sitetheme.activate'), 'changes are audited');
});

test('restore standard board: saved per account, only for that player, accepts only an occurrence key', async () => {
  const mk = async (name) => {
    const c = client(srv.base); const r = await c.post('/api/register', { username: name, password: 'Rook-7788-x' });
    assert.equal(r.status, 201, r.text); c.cookie = r.setCookie.split(';')[0]; c.csrf = r.json.csrf; return c;
  };
  const a = await mk('BoardFanA'), b = await mk('BoardFanB');
  assert.equal((await anon.get('/api/me/theme-pref')).status, 401);
  assert.equal((await a.get('/api/me/theme-pref')).json.standardFor, null);
  assert.equal((await a.put('/api/me/theme-pref', { standardFor: 'winter@2026-12-01' })).status, 200);
  assert.equal((await a.get('/api/me/theme-pref')).json.standardFor, 'winter@2026-12-01');
  assert.equal((await b.get('/api/me/theme-pref')).json.standardFor, null, 'other players keep the seasonal board');
  assert.equal((await a.put('/api/me/theme-pref', { standardFor: '<script>' })).status, 400);
  assert.equal((await a.put('/api/me/theme-pref', { standardFor: null })).status, 200);
  assert.equal((await a.get('/api/me/theme-pref')).json.standardFor, null);
  // the public theme carries the key of the occurrence that is shown
  const p = await pub();
  if (p.theme) assert.match(p.key, /^[a-z0-9-]+@(\d{4}-\d{2}-\d{2}|manual)$/);
});
