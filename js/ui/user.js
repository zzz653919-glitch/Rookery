// Player avatars, flags, rating badges.
import { pieceSvg } from './pieces.js';
import { esc } from './dom.js';
import { frameWrap, hasFrame, avatarInFrame } from './frames.js';

const PRESETS = [
  ['k', 'w', 152], ['q', 'w', 330], ['r', 'b', 28], ['b', 'w', 200], ['n', 'b', 262], ['p', 'w', 96],
  ['k', 'b', 18], ['q', 'b', 290], ['r', 'w', 172], ['b', 'b', 48], ['n', 'w', 220], ['p', 'b', 340],
];
export const PRESET_COUNT = PRESETS.length;

// With a profile frame (user.frame, set by the server) the picture shrinks into the frame's inner circle and the
// whole thing keeps the requested size, so lists do not move.
export function avatarHtml(user, size = 40, { frame = true } = {}) {
  const u = user || {};
  if (frame && hasFrame(u.frame)) return frameWrap(avatarHtml(u, Math.round(size * avatarInFrame(u.frame)), { frame: false }), u.frame, size);
  if (u.avatar === 'upload' && u.username) {
    // the versioned address changes with every new picture, so a replaced picture shows at once everywhere;
    // lists and small sizes use the thumbnail
    const src = ((size <= 64 && u.avatarThumb) || u.avatarUrl || `/api/users/${encodeURIComponent(u.username)}/avatar`).replace(/^\//, '');
    return `<span class="avatar-img" style="--s:${size}px"><img src="${esc(src)}" alt="" width="${size}" height="${size}" loading="lazy" decoding="async"></span>`;
  }
  const n = Math.min(PRESETS.length, Math.max(1, parseInt(String(u.avatar || 'preset:1').split(':')[1], 10) || 1));
  const [type, color, hue] = PRESETS[n - 1];
  return `<span class="avatar-img preset" style="--s:${size}px;--h:${hue}">${pieceSvg(type, color, undefined, null)}</span>`;
}
export function presetAvatar(n, size = 44) { return avatarHtml({ avatar: 'preset:' + n }, size); }

// Country code → flag emoji (regional indicator letters); empty when unknown.
export const flag = (cc) => (/^[A-Z]{2}$/.test(cc || '') ? String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)) : '');
export const ratingText = (r, provisional) => `${Math.round(r)}${provisional ? '?' : ''}`;
export const userLink = (name) => `<a class="ulink" href="#/profile/${encodeURIComponent(name)}">${esc(name)}</a>`;
export const COUNTRIES = [['UZ', "O'zbekiston"], ['RU', 'Россия'], ['KZ', 'Қазақстан'], ['KG', 'Кыргызстан'], ['TJ', 'Тоҷикистон'], ['TM', 'Türkmenistan'], ['AZ', 'Azərbaycan'], ['TR', 'Türkiye'], ['UA', 'Україна'], ['BY', 'Беларусь'], ['GB', 'United Kingdom'], ['US', 'United States'], ['DE', 'Deutschland'], ['FR', 'France'], ['IN', 'India'], ['CN', '中国'], ['AM', 'Հայաստան'], ['GE', 'საქართველო']];
