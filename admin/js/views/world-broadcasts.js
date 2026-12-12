import { h } from '../dom.js';
import { get, post, put, del, can } from '../api.js';
import { dataTable, toast, badge, fmtDate, confirmDialog, modal, emptyState } from '../ui.js';
import { formModal } from '../world-form.js';

const PROVIDERS = [['youtube_live', 'YouTube channel (its current live stream)'], ['youtube_video', 'YouTube video or recording'], ['twitch', 'Twitch channel'], ['lichess', 'Lichess broadcast round (link only)'], ['link', 'Official web page (link only)']];
const CATEGORIES = [['', 'No category'], ['tournament', 'Tournament'], ['commentary', 'Commentary'], ['lesson', 'Lesson'], ['games', 'Mateo games']];
const STATUSES = [['', 'Automatic (from the times)'], ['upcoming', 'Upcoming'], ['live', 'Live'], ['completed', 'Completed']];

export async function mount(host) {
  const writable = can('content:write');
  const table = dataTable({
    search: false,
    fetch: async () => { const r = await get('/api/admin/world/broadcasts'); return { items: r.items, total: r.items.length, page: 1, pageSize: 200 }; },
    toolbarExtra: writable ? h('button', { class: 'btn primary', type: 'button', style: { marginLeft: 'auto' }, onclick: () => edit(null) }, 'New broadcast') : null,
    columns: [
      { label: 'Broadcast', render: (b) => h('div', null, h('strong', null, b.title), h('div', { class: 'sub' }, [b.channel_name, b.language].filter(Boolean).join(' · '))) },
      { label: 'Status', render: (b) => [badge(b.status === 'live' ? 'Live' : b.status === 'completed' ? 'Completed' : 'Upcoming', b.status === 'live' ? 'bad' : b.status === 'completed' ? '' : 'good'), b.featured ? badge('Featured', 'info') : null, b.official ? null : badge('Not official', 'warn')] },
      { label: 'Time', render: (b) => `${fmtDate(b.starts_at)} → ${fmtDate(b.ends_at)}` },
      { label: 'Provider', render: (b) => PROVIDERS.find((p) => p[0] === b.provider)?.[1] || b.provider },
      { label: '', class: 'actions', render: (b) => h('div', { class: 'row', style: { justifyContent: 'flex-end' } }, h('button', { class: 'btn sm', type: 'button', onclick: () => chat(b) }, 'Chat'), h('button', { class: 'btn sm', type: 'button', onclick: () => edit(b.id) }, writable ? 'Edit' : 'View'),
        writable ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { if (await confirmDialog({ title: 'Delete broadcast?', message: 'The broadcast will be removed.', ok: 'Delete', danger: true })) { try { await del(`/api/admin/world/broadcasts/${b.id}?confirm=${b.id}`); toast('Deleted'); table.reload(); } catch (x) { toast(x.message, 'bad'); } } } }, 'Delete') : null) },
    ],
    empty: { title: 'No broadcasts yet', body: 'Add only streams that the organisers publish themselves. The Live broadcasts page shows a clear message while there are none.' },
  });
  host.append(h('div', { class: 'page-head' }, h('div', null, h('h2', null, 'Live broadcasts'), h('p', null, 'Official streams shown on the Live broadcasts page and on the Chess World page. The live status follows the start and end times unless you set it by hand.'))), table);

  // the stream chat: newest first; a hidden message disappears from the stream page at the next refresh
  async function chat(b) {
    const list = h('div', { class: 'stack' });
    const close = modal({ title: `Chat · ${b.title}`, body: list, wide: true });
    async function load() {
      list.replaceChildren(h('p', { class: 'sub' }, 'Loading'));
      let r; try { r = await get(`/api/admin/streams/${b.id}/chat`); } catch (x) { list.replaceChildren(h('p', null, x.message)); return; }
      if (!r.items.length) { list.replaceChildren(emptyState('No messages yet', 'Messages written on the stream page appear here.')); return; }
      list.replaceChildren(...r.items.map((m) => h('div', { class: 'row', style: { justifyContent: 'space-between', gap: '12px', opacity: m.hidden ? 0.5 : 1 } },
        h('div', null, h('strong', null, m.username), m.test ? badge('Test', 'warn') : null, ' ', h('span', { class: 'sub' }, fmtDate(m.ts)), h('div', null, m.text)),
        m.hidden ? badge('Hidden') : writable ? h('button', { class: 'btn sm danger', type: 'button', onclick: async () => { try { await post(`/api/admin/streams/${b.id}/chat/${m.id}/hide`, {}); toast('Hidden'); load(); } catch (x) { toast(x.message, 'bad'); } } }, 'Hide') : null)));
    }
    load(); return close;
  }

  async function edit(id) {
    let b = { provider: 'youtube_live', official: 1 };
    if (id) { try { b = (await get('/api/admin/world/broadcasts')).items.find((x) => x.id === id) || b; } catch (x) { toast(x.message, 'bad'); return; } }
    formModal({
      title: id ? 'Edit broadcast' : 'New broadcast', values: b, history: id ? { entity: 'world_broadcast', id } : null,
      fields: [
        { key: 'title', label: 'Title', maxlength: 160 }, { key: 'provider', label: 'Where it is streamed', type: 'select', options: PROVIDERS },
        { key: 'ref', label: 'Channel id, video, channel name or link', hint: 'YouTube channel ids start with UC. A video link or id works for recordings.' },
        { key: 'channel_name', label: 'Channel name' }, { key: 'official_url', label: 'Official page (https)' }, { key: 'language', label: 'Language' },
        { key: 'starts_at', label: 'Starts', type: 'datetime' }, { key: 'ends_at', label: 'Ends', type: 'datetime' },
        { key: 'event_id', label: 'Tournament number (optional)', type: 'number', hint: 'The live boards of this tournament are shown next to the video.' },
        { key: 'streamer', label: 'Streamer (Mateo username, optional)', hint: 'Their profile is shown on the stream page and their Mateo games appear on the board while they play.' },
        { key: 'category', label: 'Category', type: 'select', options: CATEGORIES },
        { key: 'description', label: 'Description', type: 'textarea', rows: 2 }, { key: 'commentary', label: 'Live commentary (optional)', type: 'textarea', rows: 3 },
        { key: 'official', label: 'This is an official stream of the organisers', type: 'toggle' }, { key: 'featured', label: 'Feature on the Chess World page', type: 'toggle' },
        { key: 'status_override', label: 'Status', type: 'select', options: STATUSES },
      ].map((f) => (writable ? f : { ...f, readonly: true })),
      save: async (p) => { id ? await put(`/api/admin/world/broadcasts/${id}`, p) : await post('/api/admin/world/broadcasts', p); toast('Saved'); table.reload(); },
    });
  }
}
