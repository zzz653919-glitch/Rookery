// Profile picture editor: choose a JPG / PNG / WebP (any size up to the limit set in the admin settings), check it,
// move and zoom it inside the circle, then upload a compressed 512 px picture and a 128 px thumbnail with a progress bar.
// The server checks both again; until it accepts them the previous picture stays.
import { icon, modal, toast } from './dom.js';
import { avatarHtml } from './user.js';
import { t } from '../i18n/core.js';
import { net, api, applySession } from '../net.js';

const TYPES = { 'image/jpeg': 'JPG', 'image/png': 'PNG', 'image/webp': 'WebP' };
export const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const maxBytes = () => net.limits?.avatarMaxBytes || 5 * 1024 * 1024;

// The file's first bytes decide what it is — not its name or the type the browser guessed.
async function sniff(file) {
  const b = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export async function checkFile(file) {
  if (!file) return { error: t('Choose a picture.') };
  if (!TYPES[file.type] && !/\.(jpe?g|png|webp)$/i.test(file.name)) return { error: t('Only JPG, PNG and WebP pictures are accepted.') };
  if (file.size > maxBytes()) return { error: t('This picture is {size}. The largest allowed size is {max}.', { size: fmtBytes(file.size), max: fmtBytes(maxBytes()) }) };
  if (!file.size) return { error: t('The file is empty.') };
  if (!(await sniff(file))) return { error: t('This file is not a JPG, PNG or WebP picture.') };
  try {
    const bmp = await createImageBitmap(file);
    if (bmp.width < 16 || bmp.height < 16) return { error: t('The picture is too small (at least 16 × 16 pixels).') };
    return { bmp };
  } catch { return { error: t('This picture is damaged and cannot be opened.') }; }
}

// Draw the chosen square of the picture into a size×size canvas, halving in steps for a sharp result.
function render(bmp, crop, size) {
  let src = bmp, sx = crop.x, sy = crop.y, ss = crop.size;
  while (ss / size > 2) {
    const half = Math.max(size, Math.round(ss / 2));
    const c = new OffscreenCanvasLike(half); c.ctx.drawImage(src, sx, sy, ss, ss, 0, 0, half, half);
    src = c.canvas; sx = 0; sy = 0; ss = half;
  }
  const out = new OffscreenCanvasLike(size);
  out.ctx.fillStyle = '#fff'; out.ctx.fillRect(0, 0, size, size); // a transparent PNG becomes a clean picture in JPEG too
  out.ctx.drawImage(src, sx, sy, ss, ss, 0, 0, size, size);
  return out.canvas;
}
function OffscreenCanvasLike(size) { const canvas = document.createElement('canvas'); canvas.width = canvas.height = size; const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high'; return { canvas, ctx }; }
const toBlob = (canvas, type, q) => new Promise((res) => canvas.toBlob(res, type, q));
async function encode(canvas) {
  const webp = await toBlob(canvas, 'image/webp', 0.86);
  if (webp && webp.type === 'image/webp') return webp;
  return toBlob(canvas, 'image/jpeg', 0.88); // browsers without WebP encoding
}

function upload(body, mainBytes, onProgress) {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('PUT', 'api/me/avatar');
    x.setRequestHeader('content-type', 'application/octet-stream');
    x.setRequestHeader('accept', 'application/json');
    x.setRequestHeader('x-avatar-main-bytes', String(mainBytes));
    if (net.csrf) x.setRequestHeader('x-csrf-token', net.csrf);
    x.upload.onprogress = (e) => { if (e.lengthComputable) onProgress(e.loaded / e.total); };
    x.onload = () => { let d = null; try { d = JSON.parse(x.responseText); } catch { /* not JSON */ } x.status >= 200 && x.status < 300 ? resolve(d) : reject(Object.assign(new Error(d?.error || t('Upload failed. Your previous picture was kept.')), { status: x.status })); };
    x.onerror = () => reject(new Error(t('Cannot reach the server.')));
    x.send(body);
  });
}

export function openAvatarEditor({ onSaved } = {}) {
  const me = net.user;
  const m = modal(`<div class="av-editor">
    <h2>${t('Profile picture')}</h2>
    <div class="ave-pick" id="ave-pick">
      <div class="ave-current">${avatarHtml(me, 96)}</div>
      <label class="ave-drop" for="ave-file" id="ave-drop">${icon('upload', 26)}<b>${t('Choose a picture')}</b><small>${t('or drop it here')} · JPG, PNG, WebP · ${t('up to {max}', { max: fmtBytes(maxBytes()) })}</small></label>
      <input type="file" id="ave-file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp" class="sr-only">
      ${me.avatar === 'upload' ? `<button class="btn ghost sm danger-text" id="ave-remove" type="button">${icon('trash', 16)} ${t('Remove picture')}</button>` : ''}
    </div>
    <div class="ave-crop" id="ave-crop" hidden>
      <div class="ave-stage" id="ave-stage" tabindex="0" aria-label="${t('Drag to move the picture, use the slider or the mouse wheel to zoom')}"><canvas id="ave-canvas"></canvas><div class="ave-mask" aria-hidden="true"></div></div>
      <div class="ave-side">
        <div class="ave-previews"><canvas width="192" height="192" class="ave-pv big"></canvas><canvas width="80" height="80" class="ave-pv small"></canvas></div>
        <small class="muted">${t('Preview')}</small>
        <label class="ave-zoom">${icon('eye', 16)}<input type="range" id="ave-zoom" min="1" max="4" step="0.01" value="1" aria-label="${t('Zoom')}"></label>
        <small class="muted" id="ave-info"></small>
        <button class="btn ghost sm" id="ave-other" type="button">${icon('refresh', 15)} ${t('Choose another')}</button>
      </div>
    </div>
    <div class="ave-progress" id="ave-progress" hidden><i></i><span></span></div>
    <div class="notice bad" id="ave-err" role="alert" hidden></div>
    <div class="actions"><button class="btn primary" id="ave-save" type="button" disabled>${t('Save picture')}</button><button class="btn ghost" data-x type="button">${t('Cancel')}</button></div>
  </div>`);
  const $ = (s) => m.el.querySelector(s);
  const err = $('#ave-err'), save = $('#ave-save'), stage = $('#ave-stage'), canvas = $('#ave-canvas'), zoomEl = $('#ave-zoom');
  const showErr = (msg) => { err.hidden = !msg; err.textContent = msg || ''; };
  let bmp = null, V = 280, zoom = 1, ox = 0, oy = 0, busy = false;

  const base = () => V / Math.min(bmp.width, bmp.height);
  const scale = () => base() * zoom;
  function clamp() { const s = scale(); ox = Math.min(0, Math.max(V - bmp.width * s, ox)); oy = Math.min(0, Math.max(V - bmp.height * s, oy)); }
  const crop = () => { const s = scale(); return { x: -ox / s, y: -oy / s, size: V / s }; };
  function draw() {
    const dpr = Math.min(2, devicePixelRatio || 1), s = scale();
    canvas.width = canvas.height = Math.round(V * dpr); canvas.style.width = canvas.style.height = V + 'px';
    const c = canvas.getContext('2d'); c.imageSmoothingQuality = 'high';
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, V, V); c.drawImage(bmp, ox, oy, bmp.width * s, bmp.height * s);
    const cr = crop();
    for (const pv of m.el.querySelectorAll('.ave-pv')) { const p = pv.getContext('2d'); p.imageSmoothingQuality = 'high'; p.clearRect(0, 0, pv.width, pv.height); p.drawImage(bmp, cr.x, cr.y, cr.size, cr.size, 0, 0, pv.width, pv.height); }
  }
  function setZoom(z, cx = V / 2, cy = V / 2) {
    const old = scale(); zoom = Math.max(1, Math.min(4, z)); const s = scale();
    ox = cx - (cx - ox) * (s / old); oy = cy - (cy - oy) * (s / old); clamp(); zoomEl.value = zoom; draw();
  }
  async function choose(f) {
    showErr('');
    const r = await checkFile(f);
    if (r.error) { showErr(r.error); return; }
    bmp = r.bmp;
    $('#ave-pick').hidden = true; $('#ave-crop').hidden = false;
    const w = m.el.querySelector('.av-editor').clientWidth; V = w > 560 ? 300 : Math.max(200, Math.min(300, w - 8));
    stage.style.width = stage.style.height = V + 'px';
    zoom = 1; const s = scale(); ox = (V - bmp.width * s) / 2; oy = (V - bmp.height * s) / 2; zoomEl.value = 1; draw();
    $('#ave-info').textContent = `${TYPES[await sniff(f)]} · ${bmp.width}×${bmp.height} · ${fmtBytes(f.size)}`;
    save.disabled = false; stage.focus();
  }
  $('#ave-file').onchange = (e) => choose(e.target.files[0]);
  const drop = $('#ave-drop');
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); choose(e.dataTransfer.files[0]); };
  $('#ave-other').onclick = () => { $('#ave-file').value = ''; $('#ave-file').click(); };
  zoomEl.oninput = () => setZoom(+zoomEl.value);
  stage.onwheel = (e) => { e.preventDefault(); const r = stage.getBoundingClientRect(); setZoom(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), e.clientX - r.left, e.clientY - r.top); };
  stage.onkeydown = (e) => {
    const k = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (k) { e.preventDefault(); ox += k[0]; oy += k[1]; clamp(); draw(); } else if (e.key === '+' || e.key === '=') setZoom(zoom * 1.1); else if (e.key === '-') setZoom(zoom / 1.1);
  };
  // drag with a mouse or one finger; pinch with two fingers
  const pts = new Map(); let pinch = null;
  stage.onpointerdown = (e) => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: zoom }; } };
  stage.onpointermove = (e) => {
    if (!pts.has(e.pointerId) || !bmp) return;
    const [px, py] = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; const r = stage.getBoundingClientRect(); setZoom(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top); return; }
    ox += e.clientX - px; oy += e.clientY - py; clamp(); draw();
  };
  stage.onpointerup = stage.onpointercancel = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };

  const progress = $('#ave-progress');
  const setProgress = (p, label) => { progress.hidden = false; progress.querySelector('i').style.width = Math.round(p * 100) + '%'; progress.querySelector('span').textContent = label; };
  save.onclick = async () => {
    if (!bmp || busy) return;
    busy = true; save.disabled = true; showErr('');
    try {
      setProgress(0.02, t('Optimising…'));
      const cr = crop(), outSize = Math.max(128, Math.min(512, Math.round(cr.size)));
      const main = await encode(render(bmp, cr, outSize)), thumb = await encode(render(bmp, cr, 128));
      if (!main || !thumb) throw new Error(t('This picture is damaged and cannot be opened.'));
      const s = await upload(new Blob([main, thumb]), main.size, (p) => setProgress(p, t('Uploading… {n}%', { n: Math.round(p * 100) })));
      setProgress(1, t('Done'));
      applySession(s);
      toast(t('Picture updated'), 'good'); m.close(); onSaved?.();
    } catch (ex) {
      progress.hidden = true; showErr(t(ex.message)); save.disabled = false;
    }
    busy = false;
  };
  $('#ave-remove') && ($('#ave-remove').onclick = async (e) => {
    const b = e.currentTarget; b.disabled = true;
    try { applySession(await api('DELETE', '/api/me/avatar')); toast(t('Picture removed'), 'good'); m.close(); onSaved?.(); }
    catch (ex) { b.disabled = false; showErr(t(ex.message)); }
  });
  m.el.querySelector('[data-x]').onclick = () => m.close();
  return m;
}
