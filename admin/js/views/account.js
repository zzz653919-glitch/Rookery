import { h } from '../dom.js';
import { get, post, session } from '../api.js';
import { dataTable, toast, badge, fmtDate, confirmDialog } from '../ui.js';

// My account: who is signed in, the active sessions (devices) and "sign out everywhere".
export function mount(host) {
  const table = dataTable({
    search: false,
    fetch: async () => { const r = await get('/api/admin/sessions'); return { items: r.items, total: r.items.length, page: 1, pageSize: 100 }; },
    columns: [
      { label: 'Device', render: (s) => h('span', null, (s.userAgent || 'Unknown browser').slice(0, 90), s.current ? badge('this device', 'info') : null) },
      { label: 'Signed in', render: (s) => fmtDate(s.createdAt) },
      { label: 'Last active', render: (s) => fmtDate(s.lastSeenAt) },
      { label: 'Expires', render: (s) => fmtDate(s.expiresAt) },
    ],
  });
  const revoke = h('button', { class: 'btn danger', type: 'button', onclick: async () => {
    if (!(await confirmDialog({ title: 'Sign out everywhere?', message: 'All admin sessions, including this one, will end immediately.', ok: 'Sign out everywhere', danger: true }))) return;
    try { await post('/api/admin/sessions/revoke'); toast('All sessions were signed out.'); location.replace('/admin/'); }
    catch (err) { toast(err.message, 'bad'); }
  } }, 'Sign out everywhere');
  host.append(
    h('div', { class: 'page-head' }, h('div', null, h('h2', null, 'My account'), h('p', null, `Signed in with Google as ${session.admin.email || session.admin.username} (${session.admin.role}).`))),
    h('section', { class: 'card stack', style: { marginBottom: '14px' } },
      h('h3', null, 'Sign-in'),
      h('p', { class: 'muted', style: { margin: 0 } }, 'Administrators sign in with Google. Only the account set in the ADMIN_EMAIL variable on the server is allowed; there is no admin password to change here.'),
      h('div', { class: 'row' }, revoke)),
    h('h3', null, 'Active sessions'), table);
}
