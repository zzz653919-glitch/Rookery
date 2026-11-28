// Dashboard statistics, audit log, administrator accounts and the (honest) user-management overview.
import { readdirSync, statSync } from 'node:fs';
import { getDb, now, dbSize, appliedVersions, getSetting } from '../db.mjs';
import { config } from '../config.mjs';
import { HttpError } from '../http.mjs';
import { LEARN_LEVEL_IDS } from '../defaults.mjs';
import { paging, like } from './util.mjs';

const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const startedAt = Date.now();

function lastBackup() {
  try {
    const files = readdirSync(config.backupDir).filter((f) => f.endsWith('.db')).map((f) => ({ f, t: statSync(`${config.backupDir}/${f}`).mtimeMs })).sort((a, b) => b.t - a.t);
    return files[0] ? { file: files[0].f, at: new Date(files[0].t).toISOString(), count: files.length } : null;
  } catch { return null; }
}

export function register(router) {
  router.add('GET', '/api/admin/dashboard', async () => {
    const d = getDb();
    const n = async (sql, ...a) => (await d.prepare(sql).get(...a)).n;
    const lessons = { total: await n('SELECT count(*) n FROM lessons'), published: await n("SELECT count(*) n FROM lessons WHERE status='published'"), draft: await n("SELECT count(*) n FROM lessons WHERE status='draft'") };
    const puzzles = { total: await n('SELECT count(*) n FROM puzzles'), published: await n("SELECT count(*) n FROM puzzles WHERE status='published'"), draft: await n("SELECT count(*) n FROM puzzles WHERE status='draft'") };
    const games = {
      total: await n("SELECT count(*) n FROM events WHERE type='game_completed'"),
      last7: await n("SELECT count(*) n FROM events WHERE type='game_completed' AND ts > ?", ago(7)),
      byResult: (await d.prepare("SELECT ref AS result, count(*) n FROM events WHERE type='game_completed' GROUP BY ref").all()),
    };
    const learners = { last7: await n('SELECT count(DISTINCT anon) n FROM events WHERE ts > ?', ago(7)), last30: await n('SELECT count(DISTINCT anon) n FROM events WHERE ts > ?', ago(30)), all: await n('SELECT count(DISTINCT anon) n FROM events') };
    const popular = (await d.prepare(`SELECT e.ref AS id, coalesce(l.title, e.ref) AS title, l.level AS level,
        sum(e.type = 'lesson_completed') AS completions, sum(e.type = 'lesson_started') AS starts, count(DISTINCT e.anon) AS learners
      FROM events e LEFT JOIN lessons l ON l.id = e.ref WHERE e.type IN ('lesson_started','lesson_completed') GROUP BY e.ref ORDER BY completions DESC, starts DESC LIMIT 8`).all());
    const activity = [
      ...(await d.prepare("SELECT ts, type, ref, level, value FROM events WHERE type != 'client_error' ORDER BY id DESC LIMIT 12").all()).map((e) => ({ ts: e.ts, kind: 'player', type: e.type, ref: e.ref, level: e.level, value: e.value })),
      ...(await d.prepare('SELECT ts, username, action, entity, entity_id FROM audit_log ORDER BY id DESC LIMIT 12').all()).map((a) => ({ ts: a.ts, kind: 'admin', type: a.action, ref: a.entity_id, by: a.username })),
    ].sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 15);
    const errors = {
      client7: await n("SELECT count(*) n FROM events WHERE type='client_error' AND ts > ?", ago(7)),
      server7: await n('SELECT count(*) n FROM server_errors WHERE ts > ?', ago(7)),
      recent: [
        ...(await d.prepare("SELECT ts, ref AS route, detail AS message FROM events WHERE type='client_error' ORDER BY id DESC LIMIT 8").all()).map((e) => ({ ts: e.ts, source: 'browser', route: e.route, message: e.message })),
        ...(await d.prepare('SELECT ts, route, message FROM server_errors ORDER BY id DESC LIMIT 8').all()).map((e) => ({ ts: e.ts, source: 'server', route: e.route, message: e.message })),
      ].sort((a, b) => (a.ts < b.ts ? 1 : -1)).slice(0, 8),
    };
    const system = {
      status: 'ok', uptimeSeconds: Math.round((Date.now() - startedAt) / 1000), node: process.version, dbBytes: dbSize(),
      migrations: [...(await appliedVersions(d))].sort(), contentVersion: await getSetting('contentVersion', 0), activeSessions: await n('SELECT count(*) n FROM sessions WHERE expires_at > ?', now()),
      administrators: config.adminEmail ? 1 : 0, adminSignIn: config.adminAuthReady() ? 'google' : 'not configured', events: await n('SELECT count(*) n FROM events'), lastBackup: lastBackup(),
      themes: { board: await n('SELECT count(*) n FROM board_themes WHERE enabled = 1'), pieceSets: await n('SELECT count(*) n FROM piece_sets WHERE enabled = 1') },
    };
    return { lessons, puzzles, games, learners, popular, activity, errors, system };
  }, { auth: true, perm: 'dashboard:read' });

  router.add('GET', '/api/admin/audit', async (ctx) => {
    const { page, pageSize, offset } = paging(ctx.query, { def: 25 });
    const where = [], args = [];
    if (ctx.query.q) { where.push("(action LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' OR entity_id LIKE ? ESCAPE '\\')"); args.push(like(ctx.query.q), like(ctx.query.q), like(ctx.query.q)); }
    if (ctx.query.entity) { where.push('entity = ?'); args.push(ctx.query.entity); }
    const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const d = getDb();
    const total = (await d.prepare(`SELECT count(*) n FROM audit_log ${w}`).get(...args)).n;
    const items = (await d.prepare(`SELECT id, ts, username, action, entity, entity_id, detail FROM audit_log ${w} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...args, pageSize, offset))
      .map((r) => ({ ...r, detail: r.detail ? JSON.parse(r.detail) : null }));
    return { items, total, page, pageSize };
  }, { auth: true, perm: 'audit:read' });

  // ---- What the platform can and cannot tell about players (no accounts exist: progress lives in each browser).
  router.add('GET', '/api/admin/users-overview', async () => {
    const d = getDb();
    return {
      accountsSupported: false,
      explanation: 'Player accounts, ratings and game history are managed on the Players page. The numbers below come from anonymous usage events sent by browsers (players can switch this off in Settings), including visitors without an account.',
      anonymous: {
        levels: (await d.prepare("SELECT ref AS level, count(*) n FROM events WHERE type='placement_completed' GROUP BY ref").all()),
        activeLearners30d: (await d.prepare('SELECT count(DISTINCT anon) n FROM events WHERE ts > ?').get(ago(30))).n,
        gamesByLevel: (await d.prepare("SELECT value AS level, count(*) n FROM events WHERE type='game_completed' GROUP BY value ORDER BY value").all()),
        lessonCompletions: (await d.prepare("SELECT count(*) n FROM events WHERE type='lesson_completed'").get()).n,
        puzzleAttempts: (await d.prepare("SELECT count(*) n, sum(value = 1) AS correct FROM events WHERE type='puzzle_attempt'").get()),
      },
      reports: 'see the Reports page',
    };
  }, { auth: true, perm: 'dashboard:read' });

  // ---- administrator access (read-only): exactly one account — the verified ADMIN_EMAIL — may sign in, with Google.
  // Accounts cannot be created or edited through the web: access is changed only by setting ADMIN_EMAIL on the server.
  const adminRow = (r) => ({ id: r.id, username: r.username, email: r.email || null, role: r.role, disabled: !!r.disabled, createdAt: r.created_at, lastLoginAt: r.last_login_at,
    canSignIn: !!r.email && r.email.toLowerCase() === config.adminEmail && !r.disabled });
  router.add('GET', '/api/admin/admins', async () => {
    const d = getDb();
    return { items: (await d.prepare('SELECT a.*, r.name AS role FROM admins a JOIN roles r ON r.id = a.role_id ORDER BY a.id').all()).map(adminRow), method: 'google' };
  }, { auth: true, perm: 'admins:manage' });

  const managedByEnv = async () => { throw new HttpError(410, 'Administrator access is controlled by the ADMIN_EMAIL setting on the server; accounts cannot be created or changed here.'); };
  router.add('POST', '/api/admin/admins', managedByEnv, { auth: true, perm: 'admins:manage' });
  router.add('PUT', '/api/admin/admins/:id', managedByEnv, { auth: true, perm: 'admins:manage' });
  router.add('POST', '/api/admin/password', async () => { throw new HttpError(410, 'Administrators sign in with Google; there is no admin password to change.'); }, { auth: true });
}

export { LEARN_LEVEL_IDS };
