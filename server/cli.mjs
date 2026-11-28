// Administration CLI.
//   node server/cli.mjs migrate | backup | status | seed
//   node server/cli.mjs list-admins | revoke-sessions | disable-admin --username <name> | enable-admin --username <name>
// Administrators do not have passwords: the one account allowed into /admin is the Google account whose verified e-mail
// equals the ADMIN_EMAIL environment variable (see ADMIN.md). There is no web-based setup and no default account.
import { openDb, migrate, backupDatabase, getDb, now, appliedVersions, migrationFiles } from './db.mjs';
import { seedIfNeeded, counts } from './seed.mjs';
import { destroyAdminSessions } from './security.mjs';
import { config } from './config.mjs';

const [cmd, ...rest] = process.argv.slice(2);
const flag = (n, d = null) => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : d; };
const fail = (m) => { console.error('Error: ' + m); process.exit(1); };

await openDb();
const boot = async () => { const r = await migrate({ log: (m) => console.log(m) }); await seedIfNeeded(); return r; };

switch (cmd) {
  case 'migrate': { const r = await boot(); console.log(r.applied.length ? `Applied ${r.applied.length} migration(s).` : 'Database is up to date.'); break; }
  case 'backup': { await boot(); { const b = await backupDatabase('manual'); console.log(b ? 'Backup written: ' + b : 'Turso keeps its own backups: see the Turso dashboard (branches / point-in-time restore).'); }; break; }
  case 'seed': { await boot(); console.log('Content: ' + JSON.stringify(await counts())); break; }
  case 'status': {
    await boot();
    const d = getDb();
    console.log(JSON.stringify({ database: config.tursoUrl || config.dbFile, migrationsApplied: [...(await appliedVersions(d))], migrationsAvailable: migrationFiles(), content: await counts(), administrators: (await d.prepare('SELECT count(*) n FROM admins').get()).n, adminSignIn: { method: 'google', adminEmailSet: !!config.adminEmail, adminEmailInvalid: config.adminEmailInvalid, googleClientConfigured: !!(config.google.clientId && config.google.clientSecret), ready: config.adminAuthReady() } }, null, 2));
    break;
  }
  case 'list-admins': {
    await boot();
    console.log(config.adminEmail ? 'ADMIN_EMAIL is set; only that Google account can sign in.' : 'ADMIN_EMAIL is not set: nobody can sign in to /admin.');
    for (const a of (await getDb().prepare('SELECT a.id, a.username, a.email, r.name AS role, a.disabled, a.last_login_at FROM admins a JOIN roles r ON r.id = a.role_id ORDER BY a.id').all())) {
      const allowed = !!a.email && a.email.toLowerCase() === config.adminEmail && !a.disabled;
      console.log(`${a.id}\t${a.username}\t${a.role}\t${a.disabled ? 'disabled' : 'active'}\t${allowed ? 'can sign in' : 'cannot sign in'}\t${a.last_login_at || 'never logged in'}`);
    }
    break;
  }
  case 'create-admin':
  case 'reset-password':
    fail('Administrators no longer use passwords. Set ADMIN_EMAIL (plus GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET) on the server and sign in at /admin/ with that Google account. See ADMIN.md.');
    break;
  case 'revoke-sessions': {
    await boot();
    const r = await getDb().prepare('DELETE FROM sessions').run();
    await getDb().prepare('INSERT INTO audit_log(ts, username, action) VALUES (?,?,?)').run(now(), 'cli', 'sessions.revokeAll');
    console.log(`All administrator sessions were signed out (${r.changes ?? 0}).`);
    break;
  }
  case 'enable-admin': {
    await boot();
    const username = flag('username');
    const d = getDb();
    const a = username && (await d.prepare('SELECT id FROM admins WHERE username = ?').get(username));
    if (!a) fail('Unknown administrator.');
    await d.prepare('UPDATE admins SET disabled = 0 WHERE id = ?').run(a.id);
    console.log('Administrator enabled.');
    break;
  }
  case 'disable-admin': {
    await boot();
    const username = flag('username');
    const d = getDb();
    const a = username && (await d.prepare('SELECT id FROM admins WHERE username = ?').get(username));
    if (!a) fail('Unknown administrator.');
    await d.prepare('UPDATE admins SET disabled = 1 WHERE id = ?').run(a.id);
    await destroyAdminSessions(a.id);
    console.log('Administrator disabled.');
    break;
  }
  default:
    console.log('Usage: node server/cli.mjs <migrate|backup|seed|status|list-admins|revoke-sessions|disable-admin|enable-admin> [--username u]');
    process.exit(cmd ? 1 : 0);
}
