{
const $ = id => document.getElementById(id), KEY = 'sticker-bleed-v1', WORK = 1600;
const fields = ['width', 'imgDpi', 'sizeBy', 'bleed', 'mode', 'soften', 'inset', 'offset', 'smooth', 'threshold', 'holes', 'showLine', 'spot', 'pdfColor', 'outDpi', 'customDpi', 'dx', 'dy'];
const get = i => $(i).type === 'checkbox' ? $(i).checked : $(i).value, set = (i, v) => $(i).type === 'checkbox' ? $(i).checked = v : $(i).value = v;
const defaults = Object.fromEntries(fields.map(i => [i, get(i)]));
const worker = new Worker(URL.createObjectURL(new Blob([`(${engine})()`], { type: 'text/javascript' })));
const make = (w, h) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const ctxOf = c => c.getContext('2d', { willReadFrequently: true });

let art = null, name = 'cat', res = null, tab = 'print', bleedOn = true, zoom = 1, pan = [0, 0], busy = false, dirty = false, seq = 0;
try { const s = JSON.parse(localStorage.getItem(KEY) || '{}'); for (const i of fields) if (i in s) set(i, s[i]); } catch {}

const num = i => parseFloat($(i).value) || 0;
// Size is set by width or by dpi, whichever was edited last. While a dpi is being typed, tiny values are ignored.
const byDpi = () => $('sizeBy').value === 'dpi' && num('imgDpi') >= 20;
const widthMm = () => Math.min(2000, Math.max(5, byDpi() && art ? sourcePx() / num('imgDpi') * 25.4 : num('width') || 80));
// Pixels across the artwork in the file itself, even if a huge image was reduced on loading.
const sourcePx = () => art.width / (art.scale || 1);
// Space around the artwork, in mm, that holds the bleed and any border.
const padding = () => num('bleed') + Math.max(0, num('offset')) + num('smooth') + .6;
const imageDpi = () => art.width / widthMm() * 25.4;
const outDpi = () => { const v = $('outDpi').value; return v === 'image' ? imageDpi() : v === 'custom' ? Math.min(2400, Math.max(36, num('customDpi') || 300)) : +v; };
// Browsers fail on very large canvases, so a chosen resolution is limited. Returns the highest usable dpi.
const MAXPX = 5e7, MAXSIDE = 12000;
const sheet = () => res ? [res.w / res.ppm, res.h / res.ppm] : [widthMm() + 2 * padding(), widthMm() * art.height / art.width + 2 * padding()];
const maxDpi = () => { const [w, h] = sheet(); return Math.floor(25.4 * Math.min(Math.sqrt(MAXPX / (w * h)), MAXSIDE / Math.max(w, h))); };
const tooBig = () => $('outDpi').value !== 'image' && outDpi() > maxDpi();
function outLabel() {
  $('customRow').hidden = $('outDpi').value !== 'custom';
  const d = outDpi(), own = imageDpi(), [w, h] = sheet().map(v => Math.round(v * d / 25.4));
  $('outInfo').textContent = tooBig() ? `Too large for a browser at this sticker size. Use ${maxDpi()} dpi or less.`
    : `${w} × ${h} pixels at ${Math.round(d)} dpi. ` + (d > own * 1.02 ? `Your image has ${Math.round(own)} dpi, so this enlarges it without adding detail.` : d < own * .98 ? `Reduced from the image's ${Math.round(own)} dpi.` : art.scale < 1 ? 'This is less than the DPI set above, because very large images are reduced on opening.' : 'No resampling.');
}
function labels() {
  for (const i of ['bleed', 'soften', 'inset', 'offset', 'smooth', 'dx', 'dy']) $(i + 'O').textContent = num(i).toFixed(1) + ' mm';
  $('thresholdO').textContent = num('threshold') + '%';
  if (!art) return;
  const dpi = Math.round(sourcePx() / widthMm() * 25.4);
  if ($('sizeBy').value === 'dpi') $('width').value = +widthMm().toFixed(1); else $('imgDpi').value = dpi;
  $('dpi').textContent = `Set either one and the other follows. ${+widthMm().toFixed(1)} × ${+(widthMm() * art.height / art.width).toFixed(1)} mm. ` + (dpi < 150 ? 'This will look soft in print. Use a larger image or a smaller sticker.' : dpi < 250 ? 'Good enough for most stickers. 300 dpi is ideal.' : 'Sharp enough for print.');
  outLabel();
}

// ---- Loading
function trim(c) {
  const { width: w, height: h } = c, d = ctxOf(c).getImageData(0, 0, w, h).data; let a = w, b = h, e = -1, f = -1, clear = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = d[(y * w + x) * 4 + 3]; if (v < 250) clear++; if (v > 4) { if (x < a) a = x; if (x > e) e = x; if (y < b) b = y; if (y > f) f = y; } }
  if (e < 0) return null;
  const t = make(e - a + 1, f - b + 1); ctxOf(t).drawImage(c, -a, -b);
  return { canvas: t, opaque: clear < w * h * .002 };
}
async function load(url, title) {
  const im = new Image(); im.src = url;
  try { await im.decode(); } catch { return say('That file could not be read as an image. Try a PNG or WebP.'); }
  let w = im.naturalWidth || 1000, h = im.naturalHeight || 1000;
  let k = Math.min(1, 8000 / Math.max(w, h), Math.sqrt(36e6 / (w * h)));
  if (/\.svg$/i.test(title)) k = 2400 / Math.max(w, h);
  const c = make(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); ctxOf(c).drawImage(im, 0, 0, c.width, c.height);
  use(c, title.replace(/\.[^.]+$/, '') || 'sticker', Math.min(1, k));
}
function use(c, title, scale = 1) {
  const t = trim(c); if (!t) return say('That image is completely transparent.');
  art = t.canvas; art.scale = scale; name = title; res = null; zoom = 1; pan = [0, 0]; say('');
  $('note').hidden = !t.opaque; $('noteText').textContent = 'This image has no transparent background, so the cut line follows its rectangle.';
  labels(); ask();
}
// Flood the background in from the borders, matching the corner color.
function knock() {
  const c = make(art.width, art.height), x = ctxOf(c); x.drawImage(art, 0, 0);
  const im = x.getImageData(0, 0, c.width, c.height), d = im.data, w = c.width, h = c.height, seen = new Uint8Array(w * h), st = [];
  const r = d[0], g = d[1], b = d[2], ok = i => Math.max(Math.abs(d[i * 4] - r), Math.abs(d[i * 4 + 1] - g), Math.abs(d[i * 4 + 2] - b)) < 26;
  const go = i => { if (!seen[i]) { seen[i] = 1; if (ok(i)) st.push(i); } };
  for (let i = 0; i < w; i++) { go(i); go((h - 1) * w + i); } for (let i = 0; i < h; i++) { go(i * w); go(i * w + w - 1); }
  while (st.length) { const i = st.pop(), px = i % w; d[i * 4 + 3] = 0; if (px) go(i - 1); if (px < w - 1) go(i + 1); if (i >= w) go(i - w); if (i < w * (h - 1)) go(i + w); }
  x.putImageData(im, 0, 0); use(c, name, art.scale);
}

// ---- Compute
let timer;
const ask = () => { clearTimeout(timer); timer = setTimeout(compute, 40); };
function compute() {
  if (!art) return; if (busy) { dirty = true; return; }
  const mm = widthMm(), bleed = num('bleed'), offset = num('offset'), smooth = num('smooth');
  const padMm = padding(), longest = Math.max(art.width, art.height);
  const s = Math.min(1, WORK / (longest * (1 + 2 * padMm / mm))), aw = Math.max(1, Math.round(art.width * s)), ah = Math.max(1, Math.round(art.height * s));
  const ppm = aw / mm, pad = Math.ceil(padMm * ppm) + 3, w = aw + 2 * pad, h = ah + 2 * pad;
  const c = make(w, h), x = ctxOf(c); x.imageSmoothingQuality = 'high'; x.drawImage(art, pad, pad, aw, ah);
  const px = x.getImageData(0, 0, w, h).data.buffer;
  busy = true; dirty = false;
  if (!res) { $('status').className = ''; $('status').textContent = 'Working…'; }
  worker.postMessage({ id: ++seq, px, w, h, o: { threshold: Math.round(num('threshold') * 2.55), bleed: bleed * ppm, offset: offset * ppm, smooth: smooth * ppm, inset: num('inset') * ppm, soften: num('soften') * ppm, mode: $('mode').value, holes: $('holes').value } }, [px]);
  pending = { art, ppm, pad, aw, ah, s: aw / art.width, bleedMm: bleed };
}
let pending;
worker.onmessage = ({ data: r }) => {
  busy = false; const p = pending;
  if (dirty || p.art !== art) { compute(); if (p.art !== art) return; }
  if (r.error || r.empty) { res = null; $('status').textContent = r.empty ? 'Nothing is solid enough to cut. Lower “Ignore pixels fainter than”.' : 'Something went wrong: ' + r.error; return draw(); }
  const layer = a => { const c = make(r.w, r.h); ctxOf(c).putImageData(new ImageData(a, r.w, r.h), 0, 0); return c; };
  res = { ...r, ...p, bleedC: layer(r.bleed), keepC: layer(r.keep) };
  res.line = new Path2D(r.paths.map(q => 'M' + q.map(v => v[0].toFixed(2) + ' ' + v[1].toFixed(2)).join('L') + 'Z').join(''));
  res.full = compose(1); res.plain = compose(1, false);
  const alpha = c => { const d = ctxOf(c).getImageData(0, 0, r.w, r.h).data, a = new Uint8Array(r.w * r.h); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] > 127 || r.skip[i]; return a; };
  res.cover = [alpha(res.plain), alpha(res.full)];
  outLabel();
  draw();
};
// Artwork over bleed, at k times the working resolution.
function compose(k, bleed = true) {
  const R = res, w = Math.round(R.w * k), h = Math.round(R.h * k), a = make(w, h), x = ctxOf(a);
  x.imageSmoothingQuality = 'high';
  x.drawImage(R.art, R.pad * k, R.pad * k, R.aw * k, R.ah * k);
  if (bleed) {
    x.globalCompositeOperation = 'destination-in'; x.drawImage(R.keepC, 0, 0, w, h);
    x.globalCompositeOperation = 'destination-over'; x.drawImage(R.bleedC, 0, 0, w, h);
  }
  return a;
}

// ---- Preview
const cv = $('view'), cx = cv.getContext('2d');
let geo = { s: 1 };
function draw() {
  const W = cv.clientWidth, H = cv.clientHeight, q = devicePixelRatio || 1; if (!W) return;
  if (cv.width !== Math.round(W * q) || cv.height !== Math.round(H * q)) { cv.width = Math.round(W * q); cv.height = Math.round(H * q); }
  cx.setTransform(q, 0, 0, q, 0, 0); cx.clearRect(0, 0, W, H);
  if (!res) return;
  const R = res, top = 72, bot = 76, base = Math.min((W - 32) / R.w, (H - top - bot) / R.h), s = Math.max(.02, base * zoom);
  const x0 = W / 2 - R.w * s / 2 + pan[0], y0 = top + (H - top - bot) / 2 - R.h * s / 2 + pan[1], cm = R.ppm * 10 * s;
  geo = { s, x0, y0 };
  cx.strokeStyle = getComputedStyle($('stage')).color; cx.lineWidth = 1; cx.beginPath();
  const step = cm < 14 ? cm * 5 : cm;
  if (step > 6) { for (let x = x0 % step; x < W; x += step) { cx.moveTo(x, 0); cx.lineTo(x, H); } for (let y = y0 % step; y < H; y += step) { cx.moveTo(0, y); cx.lineTo(W, y); } cx.stroke(); }
  cx.save(); cx.translate(x0, y0); cx.scale(s, s); cx.imageSmoothingEnabled = s * q < 3; cx.imageSmoothingQuality = 'high';
  const img = bleedOn ? R.full : R.plain, st = $('status');
  if (tab === 'print') {
    cx.fillStyle = '#fff'; cx.fillRect(0, 0, R.w, R.h); cx.drawImage(img, 0, 0);
    if ($('showLine').checked) { cx.lineJoin = 'round'; cx.strokeStyle = '#fff'; cx.lineWidth = 3.5 / s; cx.stroke(R.line); cx.strokeStyle = '#ec008c'; cx.lineWidth = 1.75 / s; cx.stroke(R.line); }
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of R.paths) for (const [x, y] of p) { a = Math.min(a, x); c = Math.max(c, x); b = Math.min(b, y); d = Math.max(d, y); }
    st.className = ''; st.textContent = R.paths.length ? `Cut size ${((c - a) / R.ppm).toFixed(1)} × ${((d - b) / R.ppm).toFixed(1)} mm` : 'The cut line has vanished. Move it outward or reduce smoothing.';
  } else {
    const dx = num('dx') * R.ppm, dy = num('dy') * R.ppm;
    cx.save(); cx.translate(dx + .5 * R.ppm, dy + .8 * R.ppm); cx.fillStyle = '#15172b55'; cx.fill(R.line, 'evenodd'); cx.restore();
    cx.translate(dx, dy); cx.clip(R.line, 'evenodd'); cx.translate(-dx, -dy);
    cx.fillStyle = '#fff'; cx.fillRect(dx - 9, dy - 9, R.w + 18, R.h + 18); cx.drawImage(img, 0, 0);
    const area = bare(Math.round(dx), Math.round(dy)), mm = Math.hypot(num('dx'), num('dy')).toFixed(1);
    st.className = area < .05 ? '' : 'bad';
    st.textContent = area < .05 ? `Cut is off by ${mm} mm and no white shows` : `Cut is off by ${mm} mm: ${area.toFixed(1)} mm² of white shows`;
  }
  cx.restore();
}
function bare(dx, dy) {
  const { w, h, cut, cover, ppm } = res, c = cover[+bleedOn]; let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (cut[y * w + x]) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h || !c[Y * w + X]) n++; }
  return n / (ppm * ppm);
}
let queued = false; const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
const ro = new ResizeObserver(redraw); ro.observe(cv);
new MutationObserver(redraw).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

// ---- Zoom, pan, drift
function zoomAt(f, x = cv.clientWidth / 2, y = 72 + (cv.clientHeight - 148) / 2) {
  const z = Math.min(24, Math.max(.5, zoom * f)), k = z / zoom, mx = cv.clientWidth / 2, my = 72 + (cv.clientHeight - 148) / 2;
  pan = [(pan[0] + mx - x) * k + x - mx, (pan[1] + my - y) * k + y - my]; zoom = z; redraw();
}
cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * .002), e.offsetX, e.offsetY); }, { passive: false });
const ptr = new Map(); let from;
cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); ptr.set(e.pointerId, [e.offsetX, e.offsetY]); from = [num('dx'), num('dy'), e.offsetX, e.offsetY]; });
cv.addEventListener('pointermove', e => {
  const o = ptr.get(e.pointerId); if (!o) return; const p = [e.offsetX, e.offsetY];
  if (ptr.size === 2) {
    const other = [...ptr].find(([i]) => i !== e.pointerId)[1], d = q => Math.hypot(q[0] - other[0], q[1] - other[1]) || 1;
    pan = [pan[0] + (p[0] - o[0]) / 2, pan[1] + (p[1] - o[1]) / 2]; zoomAt(d(p) / d(o), (p[0] + other[0]) / 2, (p[1] + other[1]) / 2); from = null;
  } else if (tab === 'cut' && res && from) { const k = geo.s * res.ppm; set('dx', from[0] + (p[0] - from[2]) / k); set('dy', from[1] + (p[1] - from[3]) / k); labels(); save(); }
  else if (tab === 'print') pan = [pan[0] + p[0] - o[0], pan[1] + p[1] - o[1]];
  ptr.set(e.pointerId, p); redraw();
});
for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => ptr.delete(e.pointerId));
$('zIn').onclick = () => zoomAt(1.5); $('zOut').onclick = () => zoomAt(1 / 1.5); $('fit').onclick = () => { zoom = 1; pan = [0, 0]; redraw(); };
function show(t) { tab = t; $('vPrint').setAttribute('aria-pressed', t === 'print'); $('vCut').setAttribute('aria-pressed', t === 'cut'); $('blade').hidden = t !== 'cut'; if (t === 'cut') document.querySelector('aside').scrollTop = 0; redraw(); }
$('vPrint').onclick = () => show('print'); $('vCut').onclick = () => show('cut');
$('bleedOn').onclick = () => { bleedOn = !bleedOn; $('bleedOn').setAttribute('aria-pressed', bleedOn); redraw(); };

// ---- Settings
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(fields.map(i => [i, get(i)])))); } catch {} };
$('width').addEventListener('input', () => set('sizeBy', 'width'));
$('imgDpi').addEventListener('input', () => set('sizeBy', 'dpi'));
// On leaving a field, show the size really in use if the entry was empty or out of range.
for (const i of ['width', 'imgDpi']) $(i).addEventListener('change', () => { if (!art) return; const mm = widthMm(); set('width', +mm.toFixed(1)); if (!byDpi() || mm === 5 || mm === 2000) set('imgDpi', Math.round(sourcePx() / mm * 25.4)); save(); });
for (const i of fields) $(i).addEventListener('input', () => { labels(); save(); if (i === 'showLine' || i === 'dx' || i === 'dy') redraw(); else if (!['spot', 'pdfColor', 'outDpi', 'customDpi'].includes(i)) ask(); });
$('reset').onclick = () => { for (const i of fields) set(i, defaults[i]); labels(); save(); ask(); };

// ---- Files in
const take = f => { if (!f) return; const u = URL.createObjectURL(f); load(u, f.name || 'sticker.png').finally(() => URL.revokeObjectURL(u)); };
$('open').onclick = () => $('file').click(); $('file').onchange = e => { take(e.target.files[0]); e.target.value = ''; }; $('knock').onclick = knock;
addEventListener('dragover', e => { e.preventDefault(); $('stage').classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) $('stage').classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); $('stage').classList.remove('over'); take(e.dataTransfer.files[0]); });
addEventListener('paste', e => take([...e.clipboardData.files].find(f => f.type.startsWith('image/'))));

// ---- Files out
const say = t => { $('msg').textContent = t; };
const dl = window.claude?.use ? window.claude.use('downloads') : null;
async function out(ext, build, kind = 'bleed') {
  if (!res || busy || dirty) return say('Still working. Try again in a moment.');
  if (!res.paths.length) return say('There is no cut line to save.');
  const all = ['sPdf', 'sPng', 'sSvg', 'sCut']; all.forEach(i => $(i).disabled = true); say('Preparing file…');
  try {
    if (ext === 'pdf' && $('pdfColor').value === 'cmyk') kind = 'bleed-cmyk';
    const filename = `${name}-${kind}.${ext}`;
    await new Promise(r => setTimeout(r, 30)); // let the message paint before the heavy work
    const data = await build();
    if (dl) { const d = await dl; if (!d) throw new Error('saving is not available in this view. Open the page signed in to Claude'); await d.save({ filename, data }); }
    else { const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(data), download: filename }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
    say(`${filename} is ready.`);
  } catch (e) { say('Not saved: ' + (e?.message || 'the download was declined') + '.'); }
  all.forEach(i => $(i).disabled = false);
}
const spot = () => $('spot').value.trim() || 'CutContour';
// Scale from the working grid to the chosen resolution.
const raster = () => {
  if (tooBig()) throw new Error(`${Math.round(outDpi())} dpi is too large at this size. Use ${maxDpi()} dpi or less`);
  const own = 1 / res.s, k = $('outDpi').value === 'image' ? own : outDpi() / 25.4 / res.ppm;
  if (k <= own) return compose(k);
  // Enlarge the finished image, so fringe pixels are already gone before anything is interpolated.
  const c = make(Math.round(res.w * k), Math.round(res.h * k)), x = ctxOf(c); x.imageSmoothingQuality = 'high'; x.drawImage(compose(own), 0, 0, c.width, c.height);
  return c;
};
const pngFile = async () => Export.png(raster(), outDpi() / 25.4);
$('sPng').onclick = () => out('png', pngFile);
$('sPdf').onclick = () => out('pdf', async () => Export.pdf(raster(), res.paths, res.w, res.h, 1 / res.ppm, spot(), $('pdfColor').value === 'cmyk'));
const svgFile = bitmap => Export.svg(res.paths, res.w, res.h, 1 / res.ppm, spot(), bitmap);
$('sSvg').onclick = () => out('svg', async () => svgFile(await pngFile()));
$('sCut').onclick = () => out('svg', () => svgFile(), 'cutline');

labels(); load(window.SAMPLE, 'cat.png');
}
