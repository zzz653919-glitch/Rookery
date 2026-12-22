// Generates sitemap.xml: every public page of the player site in each language, with links between the language
// versions (hreflang) so search engines show Uzbek visitors the Uzbek page and Russian visitors the Russian one.
//   node scripts/gen-sitemap.mjs [https://www.mateo.uz]
// Run it again after lessons or endgames are added.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LESSONS } from '../js/data/lessons.js';
import { ENDGAMES } from '../js/data/endgames.js';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const SITE = (process.argv[2] || 'https://www.mateo.uz').replace(/\/$/, '');
const LANGS = ['uz', 'ru', 'en'];
const today = new Date().toISOString().slice(0, 10);

const SECTIONS = ['/', '/play', '/play/computer', '/play/online', '/play/local', '/puzzles', '/learn', '/openings', '/endgames',
  '/analysis', '/world', '/news', '/tournaments', '/leaderboard', '/watch', '/download'];
const pages = [
  ...SECTIONS,
  ...LESSONS.map((l) => `/learn/${encodeURIComponent(l.id)}`),
  ...ENDGAMES.map((e) => `/endgames/${encodeURIComponent(e.id)}`),
];

const url = (lang, p) => `${SITE}/${lang}${p === '/' ? '/' : p}`;
const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const alternates = (p) => [
  ...LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${xml(url(l, p))}"/>`),
  `    <xhtml:link rel="alternate" hreflang="x-default" href="${xml(p === '/' ? SITE + '/' : url('uz', p))}"/>`,
].join('\n');
const entry = (loc, p, priority) => `  <url>\n    <loc>${xml(loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <priority>${priority}</priority>\n${alternates(p)}\n  </url>`;

const out = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  entry(SITE + '/', '/', '1.0'),
  ...pages.flatMap((p) => LANGS.map((l) => entry(url(l, p), p, p === '/' ? '0.9' : SECTIONS.includes(p) ? '0.8' : '0.6'))),
  '</urlset>',
  '',
].join('\n');
writeFileSync(join(root, 'sitemap.xml'), out);
console.log(`sitemap.xml: ${pages.length * LANGS.length + 1} addresses`);
