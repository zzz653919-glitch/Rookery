import { h } from '../dom.js';
import { get, session } from '../api.js';
import { dataTable, badge, fmtDate } from '../ui.js';

// Admin access (read-only). Who may sign in is decided on the server by ADMIN_EMAIL, never in this panel.
export async function mount(host) {
  const table = dataTable({
    search: false,
    fetch: async () => { const r = await get('/api/admin/admins'); return { items: r.items, total: r.items.length, page: 1, pageSize: 100 }; },
    columns: [
      { label: 'Account', render: (a) => h('strong', null, a.email || a.username, a.id === session.admin.id ? badge('you', 'info') : null) },
      { label: 'Role', render: (a) => badge(a.role) },
      { label: 'Sign-in', render: (a) => (a.canSignIn ? badge('Google · allowed', 'good') : badge(a.email ? 'Not allowed' : 'Old password account · disabled', 'bad')) },
      { label: 'Last sign-in', render: (a) => (a.lastLoginAt ? fmtDate(a.lastLoginAt) : 'Never') },
    ],
  });
  host.append(
    h('div', { class: 'page-head' }, h('div', null, h('h2', null, 'Admin access'), h('p', null, 'Exactly one Google account can use the admin panel. It is checked on the server for every request.'))),
    h('section', { class: 'card stack', style: { marginBottom: '14px' } },
      h('h3', null, 'How access works'),
      h('ul', { style: { margin: 0, paddingLeft: '18px' } },
        h('li', null, 'The authorized address is the ADMIN_EMAIL environment variable on the server. It is not stored in the website code.'),
        h('li', null, 'Signing in with any other Google account is refused, and the attempt is written to the audit log.'),
        h('li', null, 'To hand over the admin panel, change ADMIN_EMAIL and restart or redeploy the server: existing sessions of the previous address stop working immediately.'),
        h('li', null, 'Accounts from the old username/password sign-in are kept for the audit history but can no longer sign in.'))),
    table);
}
