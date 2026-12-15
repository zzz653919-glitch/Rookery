// Builds the public content bundle (published lessons/puzzles, enabled themes, settings) that the player site loads.
// The bundle is cached per content version and served with an ETag + gzip.
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { getDb, getSetting } from './db.mjs';
import { DEFAULT_SETTINGS } from './defaults.mjs';
import { localizeBundle, translationsVersion, isTarget } from './i18n.mjs';

let cache = null;
const localized = new Map(); // lang -> { key, entry }

export const settingsNow = async () => {
  const stored = Object.fromEntries((await getDb().prepare('SELECT key, value FROM settings').all()).map((r) => [r.key, r.value]));
  const out = {};
  for (const k of Object.keys(DEFAULT_SETTINGS)) out[k] = k in stored ? JSON.parse(stored[k]) : DEFAULT_SETTINGS[k];
  return out;
};

export function pieceSetPublic(r) {
  const base = { id: r.id, name: r.name, kind: r.kind, builtin: !!r.builtin, version: r.version };
  if (r.kind === 'css') return { ...base, colors: JSON.parse(r.colors) };
  const a = JSON.parse(r.assets);
  return { ...base, assets: Object.fromEntries(Object.entries(a).map(([code, file]) => [code, `/uploads/piece-sets/${r.id}/${file}?v=${r.version}`])) };
}

export async function buildContent() {
  const version = await getSetting('contentVersion', 0);
  if (cache && cache.version === version) return cache;
  const d = getDb();
  // the five reads are independent: ask for them together (one round trip to a remote database instead of five)
  const [settings, lessonRows, puzzleRows, boardThemes, pieceRows] = await Promise.all([
    settingsNow(),
    d.prepare("SELECT * FROM lessons WHERE status = 'published' ORDER BY position, rowid").all(),
    d.prepare("SELECT * FROM puzzles WHERE status = 'published' ORDER BY rowid").all(),
    d.prepare('SELECT id, name, light, dark FROM board_themes WHERE enabled = 1 ORDER BY builtin DESC, rowid').all(),
    d.prepare('SELECT * FROM piece_sets WHERE enabled = 1 ORDER BY builtin DESC, rowid').all(),
  ]);
  const enabledCats = new Set(settings.puzzleCategories.filter((c) => c.enabled).map((c) => c.id));
  const lessons = lessonRows.map((r) => {
    const out = { id: r.id, level: r.level, skill: r.skill, title: r.title, summary: r.summary, minutes: r.minutes, difficulty: r.difficulty, steps: JSON.parse(r.steps) };
    const objectives = JSON.parse(r.objectives);
    if (r.description) out.description = r.description;
    if (objectives.length) out.objectives = objectives;
    return out;
  });
  const puzzles = puzzleRows
    .filter((r) => enabledCats.has(r.theme))
    .map((r) => ({ id: r.id, fen: r.fen, moves: JSON.parse(r.moves), theme: r.theme, themes: JSON.parse(r.themes), level: r.level, solverMoves: r.solver_moves, solution: r.solution, hint: r.hint, explain: r.explanation }));
  const pieceSets = pieceRows.map(pieceSetPublic);
  const bundle = { version, lessons, puzzles, boardThemes, pieceSets, settings };
  const body = JSON.stringify(bundle);
  const etag = '"' + createHash('sha1').update(body).digest('hex').slice(0, 16) + '"';
  cache = { version, body, gz: gzipSync(body), etag, bundle };
  return cache;
}

// The bundle with all texts in the requested language (English when lang is 'en' or unknown). Cached per content version,
// translation-memory version and language.
export async function buildContentFor(lang) {
  const base = await buildContent();
  if (!isTarget(lang)) return base;
  const key = base.version + ':' + translationsVersion();
  const hit = localized.get(lang);
  if (hit && hit.key === key) return hit.entry;
  const body = JSON.stringify(await localizeBundle(base.bundle, lang));
  const entry = { version: base.version, body, gz: gzipSync(body), etag: '"' + createHash('sha1').update(body).digest('hex').slice(0, 16) + '"' };
  localized.set(lang, { key, entry });
  return entry;
}
