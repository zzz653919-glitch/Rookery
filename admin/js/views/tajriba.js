// "Tajriba" — the administrator's testing centre. Every module of the site is listed with its checklist; a test opens
// the real page (same-origin frame, real components, real server) at any screen width, and the result is saved on the
// server with the admin, the date, the width and the environment (test account / production) the server saw.
// Safety: pages that change the live site are announced before they open; test accounts are isolated by the server.
import { h, tr, icon, clear } from '../dom.js';
import { get, post, api, can } from '../api.js';
import { modal, confirmDialog, field, select, toast, badge, loadingState, errorState, emptyState, fmtDate, ago, fmtBytes } from '../ui.js';

const RESULT = { passed: ['Passed', 'good'], failed: ['Failed', 'bad'], review: ['Needs review', 'warn'], untested: ['Not tested', ''], 'in-progress': ['In progress', 'info'] };
const SCOPE = {
  test: ['Use a test account', 'info', 'Friends, invitations and profile changes should be tried with a test account: nothing real is touched.'],
  guest: ['Safe to browse', 'good', 'Looking around changes nothing. Progress made here stays in this browser.'],
  production: ['Live production', 'bad', 'This page changes the live website. Saving or switching something here is real.'],
};
const ISSUES = [['', 'No specific issue'], ['ui', 'UI problem'], ['broken', 'Broken button or feature'], ['data', 'Wrong data'], ['other', 'Other']];
const ENV = { test: ['Test account', 'good'], production: ['Production', 'warn'], guest: ['Guest (signed out)', 'info'] };
const statusBadge = (s) => badge(...(RESULT[s] || RESULT.untested));
const siteUrl = (route, extra = '') => {
  const admin = route.startsWith('/admin/');
  const [path, hash] = route.split('#');
  const base = new URL(admin ? path : '/', location.origin);
  if (!admin) base.searchParams.set('tajriba', '1');
  for (const [k, v] of new URLSearchParams(extra)) base.searchParams.set(k, v);
  return base.pathname + base.search + '#' + (hash || '/');
};
const VP_NAMES = { 320: 'Small phone', 375: 'Phone', 390: 'iPhone', 430: 'Large phone', 768: 'Tablet', 1024: 'Tablet landscape', 1280: 'Laptop', 1440: 'Desktop', 1920: 'Full HD' };

export async function mount(host, ctx) {
  let D, tab = 'dashboard', ws = null; // ws: open workspace { cat, mode }
  let checkSlot = null, ro = null;     // the checklist beside the preview (redrawn alone, so the preview keeps its state)
  const warned = new Set();            // production pages confirmed in this visit
  host.replaceChildren(loadingState(8));
  const load = async () => { D = await get('/api/admin/tajriba'); };
  try { await load(); } catch (e) { host.replaceChildren(errorState(e, () => mount(host, ctx))); return; }
  const cat = (id) => D.categories.find((c) => c.id === id);
  const refresh = async () => { try { await load(); } catch (e) { toast(e.message, 'bad'); } draw(); };

  // ------------------------------------------------------------------ the environment of this browser
  function envBar() {
    const s = D.session;
    const [label, kind] = ENV[s.environment];
    const msg = s.environment === 'test' ? `The player site in this browser uses the test account ${s.user.username}. Friend requests, invitations and games stay among test accounts.`
      : s.environment === 'production' ? `The player site in this browser is signed in with the real account ${s.user.username}. Anything done in a preview happens to that real account. Sign in as a test account for safe testing.`
        : 'The player site in this browser is signed out. Browsing is safe; for friends, invitations and profiles sign in as a test account.';
    return h('div', { class: 'tj-env ' + s.environment, role: 'status' },
      h('span', { class: 'tj-env-ic' }, icon(s.environment === 'test' ? 'check' : 'alert')),
      h('div', { class: 'grow' }, h('strong', null, tr('Environment') + ': ' + tr(label)), h('div', { class: 'small' }, msg)),
      h('div', { class: 'row' },
        s.environment === 'test' ? h('button', { class: 'btn sm', type: 'button', onclick: signOut }, s.canReturn ? 'Return to my account' : 'Leave test account') : null,
        h('button', { class: 'btn sm' + (s.environment === 'test' ? '' : ' primary'), type: 'button', onclick: () => { tab = 'accounts'; ws = null; draw(); } }, 'Test accounts')));
  }
  async function signOut() {
    try { const r = await post('/api/admin/tajriba/sign-out', {}); toast(r.restored ? `Back on your account ${r.restored.username}.` : 'Signed out of the test account.'); }
    catch (e) { toast(e.message, 'bad'); }
    await refresh(); reloadFrames();
  }
  const reloadFrames = () => host.querySelectorAll('iframe.tj-frame').forEach((f) => { try { f.contentWindow.location.reload(); } catch { f.src = f.src; } });

  // ------------------------------------------------------------------ summary + tabs
  function summary() {
    const S = D.summary;
    const tested = S.total - S.untested;
    const pct = S.total ? Math.round((tested / S.total) * 100) : 0;
    const stat = (v, l, ic, kind) => h('div', { class: 'card stat tj-stat ' + (kind || '') }, h('div', { class: 'ic' }, icon(ic)), h('div', { class: 'v' }, String(v)), h('div', { class: 'l' }, l));
    return h('div', { class: 'stack tight' },
      h('div', { class: 'grid tj-stats' },
        stat(S.total, 'Total tests', 'target'), stat(S.passed, 'Passed', 'check', 'good'), stat(S.failed, 'Failed', 'x', 'bad'),
        stat(S.review, 'Awaiting review', 'eye', 'warn'), stat(S.untested, 'Not tested yet', 'clock')),
      h('div', { class: 'tj-progress', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': 'Tested' },
        h('span', { class: 'p', style: { width: (S.total ? (S.passed / S.total) * 100 : 0) + '%' } }),
        h('span', { class: 'r', style: { width: (S.total ? (S.review / S.total) * 100 : 0) + '%' } }),
        h('span', { class: 'f', style: { width: (S.total ? (S.failed / S.total) * 100 : 0) + '%' } })),
      h('div', { class: 'small muted' }, `${pct}% tested · ${S.runs} results recorded`));
  }
  function tabs() {
    const T = [['dashboard', 'Modules'], ['history', 'History'], ['accounts', 'Test accounts']];
    return h('div', { class: 'tabs', role: 'tablist' }, T.map(([id, l]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; ws = null; draw(); } }, l)));
  }

  // ------------------------------------------------------------------ module cards
  function card(c) {
    const tested = c.tests.length - c.counts.untested;
    return h('article', { class: 'card tj-card ' + c.status, dataset: { cat: c.id } },
      h('div', { class: 'row spread', style: { alignItems: 'flex-start', flexWrap: 'nowrap' } },
        h('div', { class: 'row', style: { flexWrap: 'nowrap', minWidth: 0 } }, h('span', { class: 'tj-ic' }, icon(c.icon)), h('h3', null, c.name)),
        statusBadge(c.status)),
      h('div', { class: 'row tj-meta' }, badge(SCOPE[c.scope][0], SCOPE[c.scope][1]),
        h('span', { class: 'small muted' }, `${tested}/${c.tests.length} tested`),
        c.lastTestedAt ? h('span', { class: 'small faint' }, ago(c.lastTestedAt)) : null),
      h('div', { class: 'tj-dots', 'aria-hidden': 'true' }, c.tests.map((t) => h('span', { class: 'd ' + (t.latest?.result || 'untested'), title: t.name }))),
      h('div', { class: 'row tj-actions' },
        h('button', { class: 'btn sm primary', type: 'button', onclick: () => open(c.id, 'test') }, icon('play', 15), 'Start Testing'),
        h('button', { class: 'btn sm', type: 'button', onclick: () => open(c.id, 'preview') }, icon('eye', 15), 'Open Preview'),
        h('button', { class: 'btn sm ghost', type: 'button', onclick: () => details(c.id) }, 'View Details')));
  }
  function dashboard() {
    let filter = 'all';
    const grid = h('div', { class: 'tj-grid' });
    const fill = () => clear(grid).append(...D.categories.filter((c) => filter === 'all' || c.status === filter || (filter === 'untested' && c.counts.untested)).map(card));
    const F = [['all', 'All'], ['failed', 'Failed'], ['review', 'Needs review'], ['untested', 'Not tested'], ['passed', 'Passed']];
    const bar = h('div', { class: 'row tj-filter', role: 'group', 'aria-label': 'Filter' }, F.map(([id, l]) => h('button', { type: 'button', class: 'btn sm' + (id === filter ? ' on' : ''), 'aria-pressed': String(id === filter), onclick: (e) => { filter = id; bar.querySelectorAll('button').forEach((b) => { b.classList.toggle('on', b === e.currentTarget); b.setAttribute('aria-pressed', String(b === e.currentTarget)); }); fill(); } }, l)));
    fill();
    return h('div', { class: 'stack' }, bar, grid);
  }

  async function open(id, mode) {
    const c = cat(id);
    if (c.scope === 'production' && !warned.has(id)) {
      const ok = await confirmDialog({ title: 'This page works on the live website', message: `“${c.name}”: the preview is the real page, and its buttons change the live website for every visitor. Opening it changes nothing; only what you save there does.`, ok: 'Open anyway' });
      if (!ok) return;
      warned.add(id);
    }
    ws = { cat: id, mode, route: c.route, width: 390, theme: '' };
    draw();
    window.scrollTo({ top: 0 });
  }

  // ------------------------------------------------------------------ workspace: live preview + checklist
  function workspace() {
    const c = cat(ws.cat);
    const frameBox = h('div', { class: 'tj-stage' });
    let frame;
    const url = () => siteUrl(ws.route, ws.theme ? 'site-theme-preview=' + encodeURIComponent(ws.theme) : '');
    const vpBtns = h('div', { class: 'tj-vp', role: 'group', 'aria-label': 'Screen width' }, D.viewports.map((w) => h('button', { type: 'button', class: w === ws.width ? 'on' : '', 'aria-pressed': String(w === ws.width), title: `${tr(VP_NAMES[w])} · ${w}px`, onclick: () => { ws.width = w; vpBtns.querySelectorAll('button').forEach((b) => { const on = +b.dataset.w === w; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }); fit(); }, dataset: { w } }, String(w))));
    const sizeLbl = h('span', { class: 'small muted tj-size' });
    function fit() {
      if (!frame) return;
      const avail = Math.max(240, frameBox.clientWidth - 24);
      const scale = Math.min(1, avail / ws.width);
      const hgt = Math.round(Math.min(900, Math.max(560, window.innerHeight - 260)) / scale);
      frame.style.width = ws.width + 'px'; frame.style.height = hgt + 'px'; frame.style.transform = `scale(${scale})`;
      frame.parentElement.style.width = Math.round(ws.width * scale) + 'px'; frame.parentElement.style.height = Math.round(hgt * scale) + 'px';
      sizeLbl.textContent = `${ws.width}px · ${tr(VP_NAMES[ws.width])}` + (scale < 1 ? ` · ${Math.round(scale * 100)}%` : '');
    }
    function loadFrame() {
      frame = h('iframe', { class: 'tj-frame', src: url(), title: tr('Preview') + ': ' + tr(c.name), loading: 'eager' });
      clear(frameBox).append(h('div', { class: 'tj-device' }, frame));
      requestAnimationFrame(fit);
    }
    ro?.disconnect(); ro = new ResizeObserver(() => fit()); ro.observe(frameBox);
    const pages = c.pages || [[c.name, c.route]];
    const pageSel = pages.length > 1 ? select(pages.map(([l, r]) => [r, tr(l)]), ws.route, { 'aria-label': 'Page', onchange: () => { ws.route = pageSel.value; loadFrame(); } }) : null;
    let themeSel = null;
    if (c.themes) {
      themeSel = select([['', tr('Current theme (as visitors see it)')]], '', { 'aria-label': 'Theme', onchange: () => { ws.theme = themeSel.value; loadFrame(); } });
      if (can('themes:read')) get('/api/admin/site-themes').then((T) => { for (const t of T.themes) themeSel.append(h('option', { value: t.id }, t.builtin ? tr(t.name) : t.name)); themeSel.append(h('option', { value: 'standard' }, tr('Standard theme'))); }).catch(() => {});
    }
    const scope = SCOPE[c.scope];
    const warn = c.scope === 'test' && D.session.environment !== 'test'
      ? h('div', { class: 'tj-note warn' }, icon('alert'), h('div', null, h('strong', null, 'Sign in as a test account first.'), ' ', tr('This module sends friend requests, invitations or changes a profile.'), ' ', h('button', { class: 'linkish', type: 'button', onclick: () => { tab = 'accounts'; ws = null; draw(); } }, 'Choose a test account')))
      : c.scope === 'production' ? h('div', { class: 'tj-note bad' }, icon('alert'), h('div', null, h('strong', null, 'Live production page.'), ' ', tr(scope[2]), ' ', tr('Changes ask for confirmation there as usual.')))
        : h('div', { class: 'tj-note' }, icon('info'), h('div', null, tr(scope[2])));
    const toolbar = h('div', { class: 'tj-toolbar' },
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { const back = ws.cat; ws = null; draw(); host.querySelector(`[data-cat="${back}"]`)?.scrollIntoView({ block: 'center' }); } }, icon('back', 15), 'All modules'),
      h('div', { class: 'row', style: { flexWrap: 'nowrap', minWidth: 0 } }, h('span', { class: 'tj-ic' }, icon(c.icon)), h('h2', { class: 'tj-title' }, c.name), statusBadge(c.status)),
      h('span', { class: 'grow' }),
      badge(...ENV[D.session.environment]));
    const controls = h('div', { class: 'tj-controls' }, vpBtns,
      h('div', { class: 'row' }, pageSel, themeSel,
        h('button', { class: 'btn sm', type: 'button', onclick: () => { try { frame.contentWindow.location.reload(); } catch { loadFrame(); } } }, icon('refresh', 15), 'Reload'),
        h('a', { class: 'btn sm ghost', href: url(), target: '_blank', rel: 'noopener', onclick: (e) => { e.currentTarget.href = url(); } }, icon('link', 15), 'New tab')), sizeLbl);
    loadFrame();
    checkSlot = checklist(c);
    return h('div', { class: 'stack tj-ws' + (ws.mode === 'test' ? ' testing' : '') }, toolbar, warn, controls,
      h('div', { class: 'tj-split' }, frameBox, checkSlot));
  }

  function checklist(c) {
    const box = h('aside', { class: 'card tj-check', 'aria-label': 'Checklist' });
    const head = h('div', { class: 'row spread' }, h('h3', { style: { margin: 0 } }, 'Checklist'),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => details(c.id) }, 'History'));
    box.append(head, h('p', { class: 'small muted', style: { margin: '4px 0 10px' } }, 'Try each item in the preview, then record what you saw. Every result is kept with your name, the date and the screen width.'));
    for (const t of c.tests) box.append(testRow(c, t));
    return box;
  }

  function testRow(c, t) {
    const row = h('div', { class: 'tj-test' });
    const st = t.latest?.result || 'untested';
    const form = h('div', { class: 'tj-form', hidden: true });
    let chosen = null;
    const btn = (res, label, kind) => h('button', { type: 'button', class: `btn sm tj-res ${kind}`, 'aria-pressed': 'false', onclick: (e) => { chosen = res; row.querySelectorAll('.tj-res').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); form.hidden = false; notes.placeholder = tr(res === 'failed' ? 'What went wrong? (required)' : 'Notes (optional)'); notes.focus(); } }, label);
    const notes = h('textarea', { rows: 3, maxlength: 4000, 'aria-label': 'Notes' });
    const issue = select(ISSUES.map(([v, l]) => [v, tr(l)]), '', { 'aria-label': 'Issue type' });
    const shots = [];
    const shotList = h('div', { class: 'tj-shots' });
    const addFiles = (files) => {
      for (const f of files) {
        if (!/^image\/(png|jpeg|webp)$/.test(f.type)) { toast(tr('Only PNG, JPEG and WebP screenshots.'), 'bad'); continue; }
        if (f.size > 5 * 1024 * 1024) { toast(tr('The screenshot is larger than 5 MB.'), 'bad'); continue; }
        if (shots.length >= 4) { toast(tr('At most 4 screenshots per result.'), 'bad'); break; }
        shots.push(f);
        const url = URL.createObjectURL(f);
        const chip = h('span', { class: 'tj-shot' }, h('img', { src: url, alt: '' }), h('button', { type: 'button', 'aria-label': 'Remove screenshot', onclick: () => { shots.splice(shots.indexOf(f), 1); chip.remove(); URL.revokeObjectURL(url); } }, '×'));
        shotList.append(chip);
      }
    };
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', multiple: true, class: 'sr-only', onchange: () => { addFiles([...file.files]); file.value = ''; } });
    notes.addEventListener('paste', (e) => { const imgs = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/')); if (imgs.length) { e.preventDefault(); addFiles(imgs); } });
    const save = h('button', { class: 'btn sm primary', type: 'button', onclick: async () => {
      if (!chosen) return;
      if (chosen === 'failed' && !notes.value.trim()) { toast(tr('Describe what went wrong.'), 'bad'); notes.focus(); return; }
      save.disabled = true;
      try {
        const r = await post('/api/admin/tajriba/results', { category: c.id, test: t.key, result: chosen, notes: notes.value, issueKind: issue.value, viewport: ws?.width });
        let failedShots = 0;
        for (const f of shots) { try { await api('POST', `/api/admin/tajriba/results/${r.id}/shots`, new Uint8Array(await f.arrayBuffer())); } catch { failedShots++; } }
        toast(failedShots ? tr('Result saved; some screenshots were not accepted.') : tr('Result saved.'), failedShots ? 'bad' : 'good');
        await load();
        if (ws && checkSlot?.isConnected) { const fresh = checklist(cat(ws.cat)); checkSlot.replaceWith(fresh); checkSlot = fresh; } else draw();
      } catch (e) { toast(e.message, 'bad'); save.disabled = false; }
    } }, 'Save result');
    form.append(
      field('Notes', notes, { hint: 'You can paste a screenshot here.' }),
      h('div', { class: 'row' }, field('Issue type', issue), h('label', { class: 'btn sm', style: { alignSelf: 'flex-end' } }, icon('upload', 15), tr('Attach screenshot'), file)),
      shotList,
      h('div', { class: 'row' }, save, h('button', { class: 'btn sm ghost', type: 'button', onclick: () => { form.hidden = true; chosen = null; row.querySelectorAll('.tj-res').forEach((b) => b.setAttribute('aria-pressed', 'false')); } }, 'Cancel')));
    row.append(
      h('div', { class: 'row spread', style: { flexWrap: 'nowrap', alignItems: 'flex-start' } },
        h('div', { style: { minWidth: 0 } }, h('div', { class: 'tj-tname' }, t.name),
          t.latest ? h('div', { class: 'small faint' }, `${tr(RESULT[st][0])} · ${t.latest.admin} · ${fmtDate(t.latest.createdAt)}`) : h('div', { class: 'small faint' }, 'Not tested yet')),
        statusBadge(st)),
      h('div', { class: 'row tj-resbar' }, btn('passed', 'Pass', 'good'), btn('failed', 'Fail', 'bad'), btn('review', 'Needs review', 'warn')),
      form);
    return row;
  }

  // ------------------------------------------------------------------ details (per module) and history
  async function details(id) {
    const c = cat(id);
    const body = h('div', { class: 'stack' }, loadingState(5));
    const m = modal({ title: tr(c.name), wide: true, body, footer: [h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, 'Close'), ws?.cat === id ? null : h('button', { class: 'btn primary', type: 'button', onclick: () => { m.close(); open(id, 'test'); } }, 'Start Testing')] });
    try {
      const H = await get('/api/admin/tajriba/results', { category: id, pageSize: 100 });
      const scope = SCOPE[c.scope];
      clear(body).append(
        h('div', { class: 'row' }, statusBadge(c.status), badge(scope[0], scope[1]), h('span', { class: 'small muted' }, tr(scope[2]))),
        h('table', { class: 'data tj-detail' }, h('thead', null, h('tr', null, h('th', null, 'Test'), h('th', null, 'Status'), h('th', null, 'Last checked'))),
          h('tbody', null, c.tests.map((t) => h('tr', null, h('td', null, t.name), h('td', null, statusBadge(t.latest?.result || 'untested')), h('td', { class: 'small' }, t.latest ? `${fmtDate(t.latest.createdAt)} · ${t.latest.admin}` : '—'))))),
        h('h3', null, 'Previous results'),
        H.items.length ? historyList(H.items) : emptyState('No results yet', 'Results appear here after the first test.'));
    } catch (e) { clear(body).append(errorState(e)); }
  }
  function historyList(items) {
    return h('ol', { class: 'tj-hist' }, items.map((r) => h('li', { class: 'tj-hitem' },
      h('div', { class: 'row spread' }, h('div', null, h('strong', null, tr(r.testName)), h('span', { class: 'small muted' }, ' · ' + tr(r.categoryName))), statusBadge(r.result)),
      h('div', { class: 'small muted' }, [fmtDate(r.createdAt), r.admin, r.viewport ? r.viewport + 'px' : null, tr(ENV[r.environment]?.[0] || r.environment) + (r.testAccount ? ` (${r.testAccount})` : ''), r.issueKind ? tr(ISSUES.find((i) => i[0] === r.issueKind)?.[1]) : null].filter(Boolean).join(' · ')),
      r.notes ? h('p', { class: 'tj-notes' }, r.notes) : null,
      r.shots.length ? h('div', { class: 'tj-shots' }, r.shots.map((s) => h('a', { href: `/api/admin/tajriba/shots/${s.id}`, target: '_blank', rel: 'noopener', class: 'tj-shot', title: fmtBytes(s.bytes) }, h('img', { src: `/api/admin/tajriba/shots/${s.id}`, alt: tr('Screenshot'), loading: 'lazy' })))) : null)));
  }
  function history() {
    const st = { category: '', result: '', page: 1 };
    const list = h('div');
    const pager = h('div', { class: 'pager' });
    const go = async () => {
      clear(list).append(loadingState(5));
      try {
        const H = await get('/api/admin/tajriba/results', { category: st.category, result: st.result, page: st.page, pageSize: 20 });
        clear(list).append(H.items.length ? historyList(H.items) : emptyState(st.category || st.result ? 'No matches' : 'No results yet', st.category || st.result ? 'Try a different filter.' : 'Open a module and record the first result.'));
        const pages = Math.max(1, Math.ceil(H.total / H.pageSize));
        clear(pager).append(h('span', null, `${H.total} results`), h('div', { class: 'row' },
          h('button', { class: 'btn sm', type: 'button', disabled: H.page <= 1, onclick: () => { st.page--; go(); } }, 'Previous'), h('span', null, `${H.page} / ${pages}`),
          h('button', { class: 'btn sm', type: 'button', disabled: H.page >= pages, onclick: () => { st.page++; go(); } }, 'Next')));
      } catch (e) { clear(list).append(errorState(e, go)); }
    };
    const catSel = select([['', tr('All modules')], ...D.categories.map((c) => [c.id, tr(c.name)])], '', { 'aria-label': 'Module', onchange: () => { st.category = catSel.value; st.page = 1; go(); } });
    const resSel = select([['', tr('All results')], ['passed', tr('Passed')], ['failed', tr('Failed')], ['review', tr('Needs review')]], '', { 'aria-label': 'Result', onchange: () => { st.result = resSel.value; st.page = 1; go(); } });
    go();
    return h('div', { class: 'card flush' }, h('div', { class: 'toolbar' }, h('div', { class: 'field' }, catSel), h('div', { class: 'field' }, resSel)), h('div', { style: { padding: '6px 16px' } }, list), pager);
  }

  // ------------------------------------------------------------------ test accounts
  function accounts() {
    const wrap = h('div', { class: 'stack' }, loadingState(5));
    (async () => {
      let A;
      try { A = await get('/api/admin/tajriba/accounts'); } catch (e) { clear(wrap).append(errorState(e, () => { tab = 'accounts'; draw(); })); return; }
      const act = async (fn, msg) => { try { await fn(); if (msg) toast(msg); } catch (e) { toast(e.message, 'bad'); } await load(); tab = 'accounts'; draw(); };
      const signIn = async (a) => {
        const real = D.session.environment === 'production';
        const ok = await confirmDialog({ title: `Use the test account ${a.username}?`, message: real
          ? `The player site in this browser (all its tabs) switches to this test account. Your account ${D.session.user.username} is kept and comes back with “Return to my account”.`
          : 'The player site in this browser (all its tabs) switches to this test account until you leave it.', ok: 'Use test account' });
        if (!ok) return;
        act(() => post(`/api/admin/tajriba/accounts/${a.id}/sign-in`, {}), `Signed in as ${a.username}.`);
        reloadFrames();
      };
      const rows = A.accounts.map((a) => {
        const using = D.session.user?.id === a.id;
        const best = Math.max(...['bullet', 'blitz', 'rapid', 'classical'].map((k) => a.ratings[k]?.games ? a.ratings[k].rating : 0));
        return h('tr', { class: using ? 'tj-using' : '' },
          h('td', null, h('strong', null, a.username), using ? h('span', null, ' ', badge('In use', 'good')) : null, h('div', { class: 'sub' }, tr(a.role))),
          h('td', null, a.level ? tr(a.level[0].toUpperCase() + a.level.slice(1)) : h('span', { class: 'faint' }, 'No level yet')),
          h('td', null, best ? String(best) : h('span', { class: 'faint' }, '—')),
          h('td', null, `${a.friends} / ${a.pendingRequests}`),
          h('td', null, a.online ? badge(a.simulatedOnlineUntil ? 'Online (simulated)' : 'Online', 'good') : badge('Offline')),
          h('td', { class: 'actions' }, h('div', { class: 'row', style: { justifyContent: 'flex-end' } },
            h('button', { class: 'btn sm', type: 'button', onclick: () => act(() => post(`/api/admin/tajriba/accounts/${a.id}/online`, { on: !a.simulatedOnlineUntil }), a.simulatedOnlineUntil ? 'No longer simulated online.' : `Online for ${D.simMinutes} minutes.`) }, a.simulatedOnlineUntil ? 'Stop online' : 'Simulate online'),
            using ? h('button', { class: 'btn sm', type: 'button', onclick: signOut }, 'Leave') : h('button', { class: 'btn sm primary', type: 'button', onclick: () => signIn(a) }, 'Sign in as'))));
      });
      clear(wrap).append(
        h('div', { class: 'tj-note' }, icon('shield'), h('div', null, h('strong', null, 'Isolated test accounts.'), ' ',
          tr('Names start with “tajriba_”. They can only befriend, invite and play other test accounts, never join real tournaments, and never appear in leaderboards, online lists or profiles that real players see. Resetting deletes test accounts only.'))),
        h('div', { class: 'card flush' },
          h('div', { class: 'toolbar' },
            h('button', { class: 'btn sm primary', type: 'button', onclick: () => act(async () => { const r = await post('/api/admin/tajriba/accounts/setup', {}); if (!r.created.length) toast(tr('All test accounts already exist.')); }, null) }, icon('plus', 15), 'Create test accounts'),
            A.accounts.length ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => {
              const ok = await confirmDialog({ title: 'Reset test accounts?', message: tr('Every test account is deleted with its games, friends, invitations and progress, then the ready-made accounts are created again. Real players are not touched.'), ok: 'Reset', danger: true, typeToConfirm: 'RESET' });
              if (ok) act(() => post('/api/admin/tajriba/accounts/reset', { confirm: 'reset-test-accounts' }), tr('Test accounts were reset.'));
            } }, 'Reset test accounts') : null,
            h('span', { class: 'grow' }),
            D.session.environment === 'test' ? h('button', { class: 'btn sm', type: 'button', onclick: signOut }, D.session.canReturn ? 'Return to my account' : 'Leave test account') : null),
          A.accounts.length
            ? h('div', { class: 'table-wrap' }, h('table', { class: 'data' }, h('thead', null, h('tr', null, ['Account', 'Level', 'Best rating', 'Friends / requests', 'Status', ''].map((x) => h('th', { scope: 'col' }, x)))), h('tbody', null, rows)))
            : emptyState('No test accounts yet', 'Create the ready-made accounts: a new user, a returning user, a strong player and two friends.')));
    })();
    return wrap;
  }

  // ------------------------------------------------------------------ page
  function draw() {
    if (!ws) { ro?.disconnect(); ro = null; checkSlot = null; }
    const head = h('section', { class: 'card tj-hero' },
      h('div', { class: 'row spread' }, h('div', null, h('div', { class: 'eyebrow' }, 'Admins only'), h('h2', { style: { margin: '2px 0 4px' } }, 'Tajriba — testing centre'),
        h('p', { class: 'muted small', style: { margin: 0 } }, 'Open the real pages of the site at any screen size, test them, and keep a record of what works.'))),
      summary());
    const body = ws ? workspace() : tab === 'history' ? history() : tab === 'accounts' ? accounts() : dashboard();
    host.replaceChildren(h('div', { class: 'stack tj' }, envBar(), ws ? null : head, ws ? null : tabs(), body));
  }
  draw();
  return () => { ro?.disconnect(); };
}
