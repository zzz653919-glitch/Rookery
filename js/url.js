// Page addresses. Every page has a real address with the language in front: /uz/play, /ru/learn/b-board, /en/.
// Search engines only see real addresses (they ignore everything after #), so each page can be found on its own.
// The bare root (/) is the home page in the visitor's own language.
// The app used to use #/page addresses; old links (shared games, bookmarks, the admin panel) still open: they are
// turned into the new form on arrival. Templates may keep writing href="#/page": those links are rewritten to the
// real address as they appear, and clicks on them are handled without reloading the page.
import { LANG_IDS, getLang, isLang } from './i18n/core.js';

const LANG_RE = new RegExp(`^/(${LANG_IDS.join('|')})(?=/|$)`);
const ROUTE_EVENT = 'mateo:route';
let router = null;

// Language written in the address, or null (root, old index.html address).
export function urlLanguage(pathname = location.pathname) {
  const m = LANG_RE.exec(pathname);
  return m && isLang(m[1]) ? m[1] : null;
}

// The page inside the app, without the language: "/", "/play/online", "/friends?tab=requests".
export function appPath(loc = location) {
  let p = loc.pathname.replace(LANG_RE, '').replace(/^\/index\.html$/, '/');
  if (!p.startsWith('/')) p = '/' + p;
  return p + (loc.search || '');
}

// The real address of an app page in a language. "/home" and "/" are the same page.
export function pageUrl(path, lang = getLang()) {
  let p = String(path || '/').replace(/^#/, '');
  if (!p.startsWith('/')) p = '/' + p;
  p = p.replace(/^\/home(?=$|[?])/, '/');
  return '/' + lang + (p === '/' ? '/' : p);
}

// True on the bare root address (mateo.uz/), which stays as it is until the visitor moves to another page.
export const atRoot = () => !urlLanguage() && /^\/(index\.html)?$/.test(location.pathname);

const here = () => location.pathname + location.search;

// Move to an app page. Same address: the page is drawn again (e.g. after signing in).
export function go(path, { replace = false } = {}) {
  const url = pageUrl(path);
  if (url !== here()) history[replace ? 'replaceState' : 'pushState'](null, '', url);
  changed();
}

// Change the address without drawing the page again (e.g. a tab inside a page).
export function replaceUrl(path) {
  const url = pageUrl(path);
  if (url !== here()) history.replaceState(null, '', url);
}

export const onRoute = (fn) => { addEventListener(ROUTE_EVENT, fn); return () => removeEventListener(ROUTE_EVENT, fn); };
function changed() { dispatchEvent(new Event(ROUTE_EVENT)); router?.(); }

// "#/play" and "/play" links in templates → the real address.
function fixLink(a) {
  const h = a.getAttribute('href');
  if (h && h.startsWith('#/')) a.setAttribute('href', pageUrl(h.slice(1)));
}
function fixLinks(node) {
  if (node.nodeType !== 1) return;
  if (node.tagName === 'A') fixLink(node);
  node.querySelectorAll?.('a[href^="#/"]').forEach(fixLink);
}

// Old #/page address, an address in another language than the one shown, or /index.html → the right address.
export function normaliseAddress() {
  if (location.hash.startsWith('#/')) { history.replaceState(null, '', pageUrl(location.hash.slice(1))); return; }
  const shown = urlLanguage();
  if (shown && shown !== getLang()) history.replaceState(null, '', pageUrl(appPath()));
  else if (location.pathname === '/index.html') history.replaceState(null, '', pageUrl(appPath()));
}

// Start handling links, Back/Forward and old addresses typed into the address bar.
export function startRouter(fn) {
  router = fn;
  normaliseAddress();
  fixLinks(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'attributes') fixLink(m.target);
      else m.addedNodes.forEach(fixLinks);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    const href = a.getAttribute('href');
    if (href.startsWith('#/')) { e.preventDefault(); go(href.slice(1)); return; }
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || !urlLanguage(u.pathname) || u.hash) return;
    e.preventDefault();
    if (urlLanguage(u.pathname) !== getLang()) { location.href = u.href; return; } // another language: full load
    go(appPath(u));
  });
  addEventListener('popstate', changed);
  addEventListener('hashchange', () => { if (location.hash.startsWith('#/')) { normaliseAddress(); changed(); } });
}
