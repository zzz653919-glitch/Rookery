// "Tajriba" — the administrator's testing centre: the catalogue of what to test, test accounts, and recorded results.
//
// Safety model (see also migration 016):
//  • Test accounts are player accounts with is_test = 1 and a name starting with "tajriba_". Nobody can register such a
//    name, and they have no usable password: the only way in is the admin's "sign in as" button.
//  • The server keeps them apart from real players (accounts.sameWorld and the is_test filters in games/social/community):
//    no friend requests, invitations, challenges, reports or matchmaking across the two worlds, no real tournaments, and
//    they never appear in leaderboards, online lists or live-game lists of real players.
//  • Every bulk change in this file is limited to rows of test accounts (WHERE is_test = 1 / their ids).
//  • Results are append-only: a new check adds a row, nothing is overwritten.
import { randomBytes } from 'node:crypto';
import { getDb, tx, now } from './db.mjs';
import { HttpError, bad } from './http.mjs';
import { hashPassword } from './security.mjs';
import { ratingsOf, publicUser } from './accounts.mjs';
import { onlineSet, PRESENCE_TTL_MS } from './social.mjs';

// ---------------------------------------------------------------------------------------------------- catalogue
// scope: 'test'       → meant to be tested signed in as a test account (nothing real is touched)
//        'guest'      → works signed out or with any account; looking around changes nothing
//        'production' → the page edits the live website (admin pages, registration): the admin is warned first
// route: where the preview opens ('/#/…' player site, '/admin/#/…' admin panel)
const T = (key, name) => ({ key, name });
export const CATEGORIES = [
  { id: 'home', name: 'Homepage', icon: 'dashboard', scope: 'guest', route: '/#/home', tests: [
    T('hero', 'Hero section and main buttons'), T('modes', 'Mode tiles open the right pages'), T('widgets', 'Player card, tournaments and leaders widgets'), T('ticker', 'Live ticker and its links')] },
  { id: 'games', name: 'Chess Games', icon: 'chess', scope: 'guest', route: '/#/local', pages: [['Local game', '/#/local'], ['Play hub', '/#/play'], ['Online play', '/#/online']], tests: [
    T('moves', 'Pieces move by tap and by drag'), T('rules', 'Check, mate, stalemate, castling, en passant, promotion'), T('controls', 'Undo, flip board, resign and draw buttons'), T('history', 'Move list and captured pieces'), T('clocks', 'Clocks are readable and count correctly')] },
  { id: 'computer', name: 'Play Against Computer', icon: 'gear', scope: 'guest', route: '/#/computer', tests: [
    T('levels', 'Every level starts a game'), T('reply', 'The engine answers every move'), T('practice', 'Practice mode hints and take-backs'), T('result', 'Game-over dialog, rematch and new game')] },
  { id: 'friends', name: 'Friends', icon: 'users', scope: 'test', route: '/#/friends', tests: [
    T('list', 'Friends list, avatars, online dot and ratings'), T('add', 'Add a friend by username'), T('remove', 'Remove a friend (with confirmation)'), T('challenge', 'Challenge an offline friend'), T('empty', 'Empty state without friends')] },
  { id: 'online', name: 'Online Players', icon: 'eye', scope: 'test', route: '/#/friends?tab=online', tests: [
    T('list', 'Online list updates within seconds'), T('search', 'Search among online players'), T('actions', 'Invite and add-friend buttons on the cards')] },
  { id: 'invites', name: 'Game Invitations', icon: 'swords', scope: 'test', route: '/#/friends?tab=online', tests: [
    T('send', 'Send an invitation with a time control'), T('receive', 'Incoming invitation pop-up with countdown'), T('accept', 'Accepting starts the game for both players'), T('decline', 'Decline, cancel and expiry messages')] },
  { id: 'requests', name: 'Friend Requests', icon: 'send', scope: 'test', route: '/#/friends?tab=requests', tests: [
    T('send', 'Send a friend request'), T('answer', 'Accept and decline a request'), T('cancel', 'Cancel a sent request'), T('badge', 'Request count badge in the menu')] },
  { id: 'puzzles', name: 'Puzzles', icon: 'puzzle', scope: 'guest', route: '/#/puzzles', tests: [
    T('daily', 'Daily puzzle'), T('solve', 'Right and wrong moves are judged correctly'), T('hints', 'Hint and show solution'), T('topics', 'Topic training and levels'), T('stats', 'Streak and accuracy counters')] },
  { id: 'learning', name: 'Training and Learning', icon: 'book', scope: 'guest', route: '/#/learn', pages: [['Learning path', '/#/learn'], ['Openings', '/#/openings'], ['Endgames', '/#/endgames'], ['Placement test', '/#/test']], tests: [
    T('path', 'Learning path for the chosen level'), T('lesson', 'Open and finish a lesson'), T('openings', 'Openings explorer'), T('endgames', 'Endgame trainer'), T('placement', 'Placement test')] },
  { id: 'world', name: 'Chess World', icon: 'globe', scope: 'guest', route: '/#/world', pages: [['Overview', '/#/world'], ['News', '/#/news']], tests: [
    T('hub', 'Overview page'), T('news', 'News list and article page'), T('results', 'Results and game viewer'), T('events', 'Tournament calendar and filters'), T('search', 'Search players, tournaments, games and news'), T('players', 'Grandmaster profiles')] },
  { id: 'watch', name: 'Watch Games', icon: 'eye', scope: 'guest', route: '/#/watch', tests: [
    T('list', 'Live games list'), T('spectate', 'Following a game move by move'), T('broadcasts', 'Official broadcasts page')] },
  { id: 'tournaments', name: 'Tournaments', icon: 'trophy', scope: 'guest', route: '/#/tournaments', tests: [
    T('list', 'Tournament list and countdowns'), T('detail', 'Tournament page and standings'), T('blocked', 'Test accounts are refused when joining (by design)')] },
  { id: 'leaderboards', name: 'Leaderboards', icon: 'crown', scope: 'guest', route: '/#/leaderboard', tests: [
    T('tabs', 'Category tabs'), T('table', 'Ranks, ratings and player links'), T('empty', 'Empty state')] },
  { id: 'profiles', name: 'User Profiles', icon: 'user', scope: 'test', route: '/#/profile', pages: [['Own profile', '/#/profile'], ['Another test player', '/#/profile/tajriba_kuchli']], tests: [
    T('own', 'Own profile: ratings, statistics, achievements'), T('other', 'Another player\'s profile'), T('edit', 'Edit profile (bio, country)'), T('games', 'Recent games list')] },
  { id: 'avatar', name: 'Profile Image Upload', icon: 'upload', scope: 'test', route: '/#/profile', tests: [
    T('pick', 'Choose or drop a picture'), T('crop', 'Crop, move and zoom'), T('progress', 'Upload progress and saving'), T('replace', 'Replace and remove the picture'), T('invalid', 'Wrong file type and too-large file messages')] },
  { id: 'notifications', name: 'Notifications', icon: 'bolt', scope: 'test', route: '/#/home', tests: [
    T('toasts', 'Pop-ups for requests and invitations'), T('badges', 'Badges in the menu and bottom bar'), T('read', 'Marking notifications as read')] },
  { id: 'settings', name: 'Settings', icon: 'gear', scope: 'guest', route: '/#/settings', tests: [
    T('language', 'Language switch (English, O\'zbekcha, Русский)'), T('theme', 'Dark and light theme'), T('board', 'Board and piece styles'), T('account', 'Change password and sign out')] },
  { id: 'seasonal', name: 'Seasonal & Holiday Themes', icon: 'flame', scope: 'guest', route: '/#/home', themes: true, tests: [
    T('each', 'Every holiday and season design can be previewed'), T('desktop', 'Corner pictures visible on desktop'), T('mobile', 'Decorations on phones'), T('board', 'No decoration covers the chess board')] },
  { id: 'theme-management', name: 'Theme Management', icon: 'palette', scope: 'production', route: '/admin/#/site-themes', tests: [
    T('schedule', 'Automatic schedule and current theme'), T('toggle', 'Activate and deactivate a theme'), T('edit', 'Edit dates, colours and decoration'), T('preview', 'Preview link opens the design')] },
  { id: 'responsive', name: 'Responsive Design', icon: 'menu', scope: 'guest', route: '/#/home', tests: [
    T('phones', 'Phones 320–430 px: no sideways scrolling or overlap'), T('tablets', 'Tablets 768–1024 px'), T('desktops', 'Desktops 1280–1920 px'), T('nav', 'Bottom bar, drawer and "More" sheet on phones')] },
  { id: 'analysis', name: 'Analysis Board', icon: 'pulse', scope: 'guest', route: '/#/analysis', tests: [
    T('pgn', 'Load a PGN and step through it'), T('engine', 'Engine evaluation and best move')] },
  { id: 'progress', name: 'Progress & Achievements', icon: 'chart', scope: 'test', route: '/#/progress', tests: [
    T('stats', 'Progress numbers match what was done'), T('achievements', 'Achievements unlock')] },
  { id: 'accounts', name: 'Sign-up & Sign-in', icon: 'lock', scope: 'production', route: '/#/home', pages: [['Home (sign-in buttons)', '/#/home'], ['Welcome / level step', '/#/welcome']], tests: [
    T('register', 'Registration form and its messages'), T('login', 'Sign in and sign out'), T('welcome', 'New visitor: level step and welcome')] },
  { id: 'admin', name: 'Admin Panel', icon: 'shield', scope: 'production', route: '/admin/#/dashboard', pages: [['Dashboard', '/admin/#/dashboard'], ['Players', '/admin/#/players'], ['Lessons', '/admin/#/lessons'], ['Audit log', '/admin/#/audit']], tests: [
    T('nav', 'Every admin page opens'), T('tables', 'Tables, filters and paging'), T('forms', 'Forms validate and save')] },
];
const CAT = new Map(CATEGORIES.map((c) => [c.id, c]));
export const RESULTS = ['passed', 'failed', 'review'];
export const ISSUE_KINDS = ['', 'ui', 'broken', 'data', 'other'];
export const VIEWPORTS = [320, 375, 390, 430, 768, 1024, 1280, 1440, 1920];

// ---------------------------------------------------------------------------------------------------- results
export function testOf(categoryId, key) {
  const c = CAT.get(categoryId);
  const t = c?.tests.find((x) => x.key === key);
  if (!t) throw new HttpError(404, 'Unknown test.');
  return { c, t };
}

const resultView = (r, shots = []) => ({
  id: r.id, category: r.category, test: r.test_key, testName: CAT.get(r.category)?.tests.find((t) => t.key === r.test_key)?.name || r.test_key,
  categoryName: CAT.get(r.category)?.name || r.category, result: r.result, notes: r.notes, issueKind: r.issue_kind, viewport: r.viewport,
  environment: r.environment, testAccount: r.test_account, admin: r.admin_name, createdAt: r.created_at, shots,
});

// The catalogue with the newest result of every test, a status per category and the totals.
export async function overview() {
  const d = getDb();
  const latest = await d.prepare(`SELECT r.* FROM tajriba_results r JOIN (SELECT category, test_key, max(id) AS id FROM tajriba_results GROUP BY category, test_key) m ON m.id = r.id`).all();
  const runs = (await d.prepare('SELECT count(*) n FROM tajriba_results').get()).n;
  const byKey = new Map(latest.map((r) => [r.category + '/' + r.test_key, r]));
  const summary = { total: 0, passed: 0, failed: 0, review: 0, untested: 0, runs };
  const categories = CATEGORIES.map((c) => {
    const tests = c.tests.map((t) => {
      const r = byKey.get(c.id + '/' + t.key);
      summary.total++; summary[r ? r.result : 'untested']++;
      return { key: t.key, name: t.name, latest: r ? { id: r.id, result: r.result, admin: r.admin_name, createdAt: r.created_at, notes: r.notes, issueKind: r.issue_kind } : null };
    });
    const n = (res) => tests.filter((t) => (t.latest?.result ?? 'untested') === res).length;
    const counts = { passed: n('passed'), failed: n('failed'), review: n('review'), untested: n('untested') };
    const status = counts.failed ? 'failed' : counts.review ? 'review' : counts.untested === tests.length ? 'untested' : counts.untested ? 'in-progress' : 'passed';
    const last = tests.map((t) => t.latest?.createdAt).filter(Boolean).sort().pop() || null;
    return { id: c.id, name: c.name, icon: c.icon, scope: c.scope, route: c.route, pages: c.pages || null, themes: !!c.themes, tests, counts, status, lastTestedAt: last };
  });
  return { categories, summary, viewports: VIEWPORTS };
}

export async function addResult(ctx, b) {
  const { c, t } = testOf(String(b.category || ''), String(b.test || ''));
  if (!RESULTS.includes(b.result)) throw bad('Choose a result: passed, failed or needs review.');
  const notes = typeof b.notes === 'string' ? b.notes.replace(/\u0000/g, '').trim().slice(0, 4000) : '';
  const issue = ISSUE_KINDS.includes(b.issueKind) ? b.issueKind : '';
  if (b.result === 'failed' && !notes) throw bad('Describe what went wrong.', [{ path: 'notes', message: 'Required when a test failed.' }]);
  const viewport = VIEWPORTS.includes(+b.viewport) ? +b.viewport : null;
  // the environment is decided here from the account the browser is really signed in with, not taken from the page
  const env = ctx.user ? (ctx.user.is_test ? 'test' : 'production') : 'production';
  const account = ctx.user ? ctx.user.username : '';
  const r = await getDb().prepare('INSERT INTO tajriba_results(category, test_key, result, notes, issue_kind, viewport, environment, test_account, admin_id, admin_name, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(c.id, t.key, b.result, notes, issue, viewport, env, account, ctx.admin.id, ctx.admin.email || ctx.admin.username, now());
  return resultView(await getDb().prepare('SELECT * FROM tajriba_results WHERE id = ?').get(r.lastInsertRowid));
}

export async function history({ category = '', test = '', result = '', page = 1, pageSize = 25 }) {
  const where = [], args = [];
  if (category) { where.push('category = ?'); args.push(category); }
  if (test) { where.push('test_key = ?'); args.push(test); }
  if (RESULTS.includes(result)) { where.push('result = ?'); args.push(result); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const d = getDb();
  const total = (await d.prepare(`SELECT count(*) n FROM tajriba_results ${w}`).get(...args)).n;
  const rows = await d.prepare(`SELECT * FROM tajriba_results ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, (page - 1) * pageSize);
  const ids = rows.map((r) => r.id);
  const shots = ids.length ? await d.prepare(`SELECT id, result_id, bytes FROM tajriba_shots WHERE result_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`).all(...ids) : [];
  return { items: rows.map((r) => resultView(r, shots.filter((s) => s.result_id === r.id).map((s) => ({ id: s.id, bytes: s.bytes })))), total, page, pageSize };
}

export const MAX_SHOTS = 4;
export const MAX_SHOT_BYTES = 5 * 1024 * 1024;
export async function addShot(resultId, info, buf) {
  const d = getDb();
  if (!(await d.prepare('SELECT 1 FROM tajriba_results WHERE id = ?').get(resultId))) throw new HttpError(404, 'Result not found.');
  const n = (await d.prepare('SELECT count(*) n FROM tajriba_shots WHERE result_id = ?').get(resultId)).n;
  if (n >= MAX_SHOTS) throw new HttpError(409, 'At most 4 screenshots per result.');
  const r = await d.prepare('INSERT INTO tajriba_shots(result_id, mime, data, bytes, created_at) VALUES (?,?,?,?,?)').run(resultId, info.type, Buffer.from(buf), buf.length, now());
  return { id: Number(r.lastInsertRowid), bytes: buf.length };
}
export const getShot = (id) => getDb().prepare('SELECT mime, data FROM tajriba_shots WHERE id = ?').get(id);

// ---------------------------------------------------------------------------------------------------- test accounts
// Ready-made accounts for the usual situations. Ratings and levels are set directly on these test rows only.
const r = (rating, games) => ({ rating, games, wins: Math.round(games * 0.5), losses: Math.round(games * 0.35) });
export const PRESETS = [
  { name: 'tajriba_yangi', role: 'New user (first visit, no level yet)', level: null, onboarded: 0, ratings: {} },
  { name: 'tajriba_qaytgan', role: 'Returning user (intermediate, has friends)', level: 'intermediate', onboarded: 1, ratings: { blitz: r(1480, 24), rapid: r(1525, 12), puzzle: r(1610, 40) } },
  { name: 'tajriba_kuchli', role: 'Strong player (expert, high ratings)', level: 'expert', onboarded: 1, ratings: { bullet: r(2080, 60), blitz: r(2150, 85), rapid: r(2105, 30), classical: r(2010, 8), puzzle: r(2320, 150) } },
  { name: 'tajriba_dost1', role: 'Friend of the returning user', level: 'beginner', onboarded: 1, ratings: { blitz: r(1150, 5) } },
  { name: 'tajriba_dost2', role: 'Sent a friend request to the returning user', level: 'elementary', onboarded: 1, ratings: { blitz: r(1290, 9) } },
];
const ROLE = new Map(PRESETS.map((p) => [p.name, p.role]));
const testIds = async (db) => (await db.prepare('SELECT id FROM users WHERE is_test = 1').all()).map((x) => x.id);

// Creates the preset accounts that do not exist yet (existing ones are left as they are).
export async function setupAccounts() {
  const created = [];
  await tx(async (db) => {
    for (const p of PRESETS) {
      const have = await db.prepare('SELECT id, is_test FROM users WHERE username = ?').get(p.name);
      if (have && !have.is_test) throw new HttpError(409, 'A test-account name is already used by a real account; nothing was changed.');
      if (have) continue;
      // a random password nobody knows: these accounts are only entered through the admin's "sign in as"
      const info = await db.prepare(`INSERT INTO users(username, password_hash, avatar, country, created_at, last_seen_at, is_test, onboarded, chess_level, level_source, level_set_at)
        VALUES (?,?,?,?,?,?,1,?,?,?,?)`).run(p.name, hashPassword(randomBytes(24).toString('base64url')), 'preset:' + (1 + (PRESETS.indexOf(p) * 3) % 12), 'UZ', now(), now(), p.onboarded, p.level, p.level ? 'manual' : null, p.level ? now() : null);
      const id = Number(info.lastInsertRowid);
      for (const [cat, v] of Object.entries(p.ratings)) {
        await db.prepare('INSERT INTO ratings(user_id, category, rating, games, wins, losses, draws, peak, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .run(id, cat, v.rating, v.games, v.wins, v.losses, Math.max(0, v.games - v.wins - v.losses), v.rating + 40, now());
      }
      created.push(p.name);
    }
    // relations between the presets: a friendship and an open friend request (only among test accounts)
    const id = async (n) => (await db.prepare('SELECT id FROM users WHERE username = ? AND is_test = 1').get(n))?.id;
    const [q, d1, d2] = [await id('tajriba_qaytgan'), await id('tajriba_dost1'), await id('tajriba_dost2')];
    if (q && d1) await db.prepare("INSERT OR IGNORE INTO friendships(requester_id, addressee_id, status, created_at) VALUES (?,?,'accepted',?)").run(d1, q, now());
    if (q && d2 && !(await db.prepare('SELECT 1 FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').get(d2, q, q, d2))) {
      await db.prepare("INSERT INTO friendships(requester_id, addressee_id, status, created_at) VALUES (?,?,'pending',?)").run(d2, q, now());
    }
  });
  return created;
}

// Deletes every test account and everything that belongs to it, then creates the presets again. Real accounts are
// never touched: every statement is limited to the ids of rows with is_test = 1.
export async function resetAccounts() {
  let removed = 0;
  await tx(async (db) => {
    const ids = await testIds(db);
    removed = ids.length;
    if (!ids.length) return;
    const q = ids.map(() => '?').join(',');
    const del = (sql, times = 1) => db.prepare(sql).run(...Array(times).fill(ids).flat());
    await del(`DELETE FROM friendships WHERE requester_id IN (${q}) OR addressee_id IN (${q})`, 2);
    await del(`DELETE FROM game_invites WHERE from_id IN (${q}) OR to_id IN (${q})`, 2);
    await del(`DELETE FROM notifications WHERE user_id IN (${q}) OR actor_id IN (${q})`, 2);
    await del(`DELETE FROM challenges WHERE from_id IN (${q}) OR to_id IN (${q})`, 2);
    await del(`DELETE FROM reports WHERE reporter_id IN (${q}) OR target_id IN (${q})`, 2);
    await del(`DELETE FROM matchmaking WHERE user_id IN (${q})`);
    await del(`DELETE FROM tournament_players WHERE user_id IN (${q})`);
    await del(`DELETE FROM presence WHERE user_id IN (${q})`);
    await db.prepare(`DELETE FROM game_chat WHERE user_id IN (${q}) OR game_id IN (SELECT id FROM games WHERE white_id IN (${q}) OR black_id IN (${q}) OR creator_id IN (${q}))`).run(...ids, ...ids, ...ids, ...ids);
    await del(`DELETE FROM games WHERE white_id IN (${q}) OR black_id IN (${q}) OR creator_id IN (${q})`, 3);
    await del(`DELETE FROM ratings WHERE user_id IN (${q})`);
    await del(`DELETE FROM user_progress WHERE user_id IN (${q})`);
    await del(`DELETE FROM user_avatars WHERE user_id IN (${q})`);
    await del(`DELETE FROM user_sessions WHERE user_id IN (${q})`);
    await del(`DELETE FROM users WHERE is_test = 1 AND id IN (${q})`);
  });
  const created = await setupAccounts();
  return { removed, created };
}

export async function listAccounts() {
  const d = getDb();
  const rows = await d.prepare('SELECT * FROM users WHERE is_test = 1 ORDER BY id').all();
  const online = await onlineSet(rows.map((u) => u.id));
  const out = [];
  for (const u of rows) {
    const friends = (await d.prepare("SELECT count(*) n FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)").get(u.id, u.id)).n;
    const pending = (await d.prepare("SELECT count(*) n FROM friendships WHERE status = 'pending' AND addressee_id = ?").get(u.id)).n;
    const sim = await d.prepare('SELECT seen_at FROM presence WHERE session_hash = ?').get(simHash(u.id));
    out.push({ ...publicUser(u), role: ROLE.get(u.username) || 'Custom test account', level: u.chess_level || null, onboarded: !!u.onboarded, ratings: await ratingsOf(u.id), online: online.has(u.id), friends, pendingRequests: pending,
      simulatedOnlineUntil: sim && sim.seen_at > Date.now() - PRESENCE_TTL_MS ? new Date(sim.seen_at + PRESENCE_TTL_MS).toISOString() : null });
  }
  return out;
}

export async function testAccount(id) {
  const u = await getDb().prepare('SELECT * FROM users WHERE id = ? AND is_test = 1').get(+id || 0);
  if (!u) throw new HttpError(404, 'Test account not found.');
  return u;
}

// "Online for a while" without an open browser: one presence row with a timestamp in the future, so the account shows
// up in other test accounts' online lists and can receive invitations. Only for test accounts.
const simHash = (id) => 'tajriba-sim-' + id;
export const SIM_MINUTES = 15;
export async function simulateOnline(u, on) {
  const d = getDb();
  if (!on) { await d.prepare('DELETE FROM presence WHERE session_hash = ?').run(simHash(u.id)); return null; }
  const until = Date.now() + SIM_MINUTES * 60000 - PRESENCE_TTL_MS;
  await d.prepare('INSERT INTO presence(session_hash, user_id, activity, seen_at) VALUES (?,?,?,?) ON CONFLICT(session_hash) DO UPDATE SET seen_at = excluded.seen_at')
    .run(simHash(u.id), u.id, 'browsing', until);
  return new Date(until + PRESENCE_TTL_MS).toISOString();
}

// The cookie the player site reads to keep a test account's local data (progress kept in the browser) apart from the
// data of the real account normally used in this browser (js/store.js).
export const NS_COOKIE = 'rk_tajriba';
