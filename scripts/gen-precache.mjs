// Generates precache.json: every file the app needs to run offline + a content hash version.
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writePreload } from './gen-preload.mjs';

const root = join(fileURLToPath(import.meta.url), '..', '..');
// server/, data/ and admin/ are never part of the player app: they must not be cached for offline use.
const SKIP_DIRS = new Set(['node_modules', 'tests', 'scripts', '.git', 'docs']);
const SKIP_TOP = new Set(['server', 'data', 'admin', 'api', 'apps']); // top-level only (js/data/ is part of the app)
const STRAY_TOP = /^Mateo-/; // copies of upload packages that ended up in the repository: never part of the app
// vercel.json is the host's own configuration and is never served (404): one missing file fails the whole offline install.
const SKIP_FILES = new Set(['precache.json', 'package.json', 'package-lock.json', 'sw.js', 'robots.txt', 'sitemap.xml', 'vercel.json']);
const DOCS = /\.md$/i; // notes for people (README, ADMIN, DEPLOY): not part of the app
const SEARCH_ONLY = /^google[0-9a-f]+\.html$/; // Search Console ownership file: for Google only, never cached
const RUNTIME = /^engine\/stockfish\/stockfish-.*\.(js|wasm)$/; // large: cached on first use instead of at install (see sw.js)
const ON_DEMAND = /^img\/(themes|share|frames)\//; // holiday-theme pictures and profile-frame pictures (fetched only while shown) and the link-preview picture: never at install
// Fetched (and then kept, see sw.js) only when the browser really needs them: the 1.8 MB Inter fallback font, used only
// for characters the Manrope/Cormorant files do not cover, and the large install icons, which the browser reads itself.
const ON_USE = /^(fonts\/Inter-.*\.otf|icons\/icon(-maskable)?-512\.png)$/;
// index.html lists the start-up modules for the browser to fetch at once: brought up to date first, as it is hashed below
writePreload();
const files = [];
const hashed = [];

(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) { if (!SKIP_DIRS.has(name) && !(dir === root && (SKIP_TOP.has(name) || STRAY_TOP.test(name)))) walk(p); }
    else if (!SKIP_FILES.has(name) && !DOCS.test(name) && !name.startsWith('.') && !(dir === root && SEARCH_ONLY.test(name))) { const rel = relative(root, p).split(sep).join('/'); hashed.push(rel); if (!RUNTIME.test(rel) && !ON_DEMAND.test(rel) && !ON_USE.test(rel)) files.push(rel); }
  }
})(root);

files.sort(); hashed.sort();
const hash = createHash('sha1');
for (const f of hashed) { hash.update(f); hash.update(readFileSync(join(root, f))); }
hash.update(readFileSync(join(root, 'sw.js')));
const version = hash.digest('hex').slice(0, 10);
writeFileSync(join(root, 'precache.json'), JSON.stringify({ version, files: ['./', ...files] }, null, 1));
console.log(`precache.json: ${files.length} files, version ${version}`);
