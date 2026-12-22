// "Published" must be true. When an administrator marks a native app as published (or changes its address), its store
// page is requested once: the stores answer 404 for an app that is not public. A page that cannot be reached is refused
// as well, so the Download button never gets a link nobody has seen working. Only the fixed store addresses accepted by
// storeOf() (js/install/device.js) are ever requested, and redirects are not followed.
import { config } from './config.mjs';
import { PLATFORMS, storeOf } from '../js/install/device.js';

export async function storePageStatus(url, { fetchFn = fetch, timeoutMs = 8000 } = {}) {
  const target = config.storeCheckMock ? `${config.storeCheckMock}?u=${encodeURIComponent(url)}` : url;
  try {
    const res = await fetchFn(target, { redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': 'Mozilla/5.0 (compatible; link check)' } });
    res.body?.cancel?.().catch(() => {});
    return res.status >= 200 && res.status < 400 ? 'ok' : res.status === 404 || res.status === 410 ? 'missing' : 'unreachable';
  } catch { return 'unreachable'; }
}

export async function checkNewApps(P, before, after, opts) {
  await Promise.all(PLATFORMS.map(async (p) => {
    const a = after[p], b = before?.[p];
    if (!a.published || (b?.published && b.url === a.url) || !storeOf(p, a.url)) return;
    const s = await storePageStatus(a.url, opts);
    if (s === 'missing') P.add(`apps.${p}.url`, 'The store has no public app at this address. Publish the app first.');
    else if (s === 'unreachable') P.add(`apps.${p}.url`, 'The store page could not be checked. Try again in a moment.');
  }));
}
