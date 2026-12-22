// Bleed engine. Runs inside a Web Worker (built from this function's source), pure pixel work.
function engine() {
  const INF = 1e12;

  // Exact Euclidean distance to the nearest pixel where src[i] === want, plus the index of that pixel.
  function edt(src, want, w, h) {
    const n = w * h, dist = new Float32Array(n), feat = new Int32Array(n), row = new Int32Array(n).fill(-1);
    for (let x = 0; x < w; x++) {
      let last = -1;
      for (let y = 0; y < h; y++) { const i = y * w + x; if (src[i] === want) last = y; row[i] = last; }
      last = -1;
      for (let y = h - 1; y >= 0; y--) {
        const i = y * w + x; if (src[i] === want) last = y;
        if (last >= 0 && (row[i] < 0 || last - y < y - row[i])) row[i] = last;
      }
    }
    const v = new Int32Array(w), z = new Float64Array(w + 1), g = new Float64Array(w);
    for (let y = 0; y < h; y++) {
      const o = y * w; let k = -1;
      for (let x = 0; x < w; x++) {
        if (row[o + x] < 0) continue;
        g[x] = (row[o + x] - y) ** 2;
        let s = -INF;
        while (k >= 0) {
          const p = v[k]; s = (g[x] + x * x - g[p] - p * p) / (2 * (x - p));
          if (s <= z[k]) k--; else break;
        }
        if (k < 0) s = -INF;
        v[++k] = x; z[k] = s; z[k + 1] = INF;
      }
      if (k < 0) { for (let x = 0; x < w; x++) { dist[o + x] = 1e6; feat[o + x] = -1; } continue; }
      k = 0;
      for (let x = 0; x < w; x++) {
        while (z[k + 1] < x) k++;
        const p = v[k]; dist[o + x] = Math.sqrt((x - p) ** 2 + g[p]); feat[o + x] = row[o + p] * w + p;
      }
    }
    return { dist, feat };
  }

  // Three box passes, close to a Gaussian of the given sigma.
  function blur(a, w, h, sigma) {
    const r = Math.max(1, Math.round((Math.sqrt(4 * sigma * sigma + 1) - 1) / 2));
    const line = new Float32Array(Math.max(w, h)), k = 1 / (2 * r + 1);
    const pass = (start, step, len) => {
      for (let i = 0; i < len; i++) line[i] = a[start + i * step];
      const at = i => line[i < 0 ? 0 : i >= len ? len - 1 : i];
      let s = 0; for (let i = -r; i <= r; i++) s += at(i);
      for (let i = 0; i < len; i++) { a[start + i * step] = s * k; s += at(i + r + 1) - at(i - r); }
    };
    for (let n = 0; n < 3; n++) {
      for (let y = 0; y < h; y++) pass(y * w, 1, w);
      for (let x = 0; x < w; x++) pass(x, w, h);
    }
    return a;
  }

  // Visit 4-connected regions where m === val; returns [{pixels, border}].
  function regions(m, val, w, h) {
    const seen = new Uint8Array(m.length), stack = new Int32Array(m.length), out = [];
    for (let s = 0; s < m.length; s++) {
      if (seen[s] || m[s] !== val) continue;
      let top = 0, n = 0, border = false; const list = [];
      stack[top++] = s; seen[s] = 1;
      while (top) {
        const i = stack[--top], x = i % w, y = (i / w) | 0; n++; list.push(i);
        if (!x || !y || x === w - 1 || y === h - 1) border = true;
        const go = j => { if (!seen[j] && m[j] === val) { seen[j] = 1; stack[top++] = j; } };
        if (x) go(i - 1); if (x < w - 1) go(i + 1); if (y) go(i - w); if (y < h - 1) go(i + w);
      }
      out.push({ list, n, border });
    }
    return out;
  }

  // Marching squares on field < 0, interpolated. Directed, so every edge has one successor.
  function trace(f, w, h) {
    const next = new Int32Array(w * h * 2).fill(-1), loops = [];
    const pairs = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
      [[2, 3]], [[2, 0]], [[0, 1], [2, 3]], [[2, 1]], [[1, 3]], [[1, 0]], [[0, 3]], []];
    for (let y = 0; y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
      const i = y * w + x, c = (f[i] < 0) | (f[i + 1] < 0) << 1 | (f[i + w + 1] < 0) << 2 | (f[i + w] < 0) << 3;
      if (!c || c === 15) continue;
      const id = [2 * i, 2 * (i + 1) + 1, 2 * (i + w), 2 * i + 1];
      for (const [a, b] of pairs[c]) next[id[a]] = id[b];
    }
    const pt = e => {
      const i = e >> 1, j = e & 1 ? i + w : i + 1, t = f[i] / (f[i] - f[j]), x = i % w, y = (i / w) | 0;
      return e & 1 ? [x + .5, y + t + .5] : [x + t + .5, y + .5];
    };
    for (let s = 0; s < next.length; s++) {
      if (next[s] < 0) continue;
      const loop = []; let e = s;
      while (e >= 0 && next[e] >= 0) { loop.push(pt(e)); const n = next[e]; next[e] = -1; e = n; }
      if (loop.length > 5) loops.push(loop);
    }
    return loops;
  }

  function simplify(p, tol) {
    const n = p.length, keep = new Uint8Array(n); let far = 0, best = -1;
    for (let i = 1; i < n; i++) { const d = (p[i][0] - p[0][0]) ** 2 + (p[i][1] - p[0][1]) ** 2; if (d > best) { best = d; far = i; } }
    keep[0] = keep[far] = 1;
    const stack = [[0, far], [far, n]];
    while (stack.length) {
      const [a, b] = stack.pop(), A = p[a], B = p[b % n], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
      let m = tol, k = -1;
      for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (p[i][0] - A[0]) - dx * (p[i][1] - A[1])) / L; if (d > m) { m = d; k = i; } }
      if (k > 0) { keep[k] = 1; stack.push([a, k], [k, b]); }
    }
    return p.filter((_, i) => keep[i]);
  }

  // px: RGBA of the padded artwork. All lengths in o are in pixels of that grid.
  function run(px, w, h, o) {
    const n = w * h, art = new Uint8Array(n);
    for (let i = 0; i < n; i++) art[i] = px[i * 4 + 3] >= o.threshold ? 1 : 0;

    // Stray specks are not worth a cut; pinholes are closed.
    const parts = regions(art, 1, w, h), total = parts.reduce((s, r) => s + r.n, 0);
    if (!total) return { empty: true };
    const speck = Math.max(6, total * 2e-4);
    for (const r of parts) if (r.n < speck) for (const i of r.list) art[i] = 0;
    const shape = art.slice(), skip = new Uint8Array(n); let holes = 0;
    for (const r of regions(art, 0, w, h)) {
      if (r.border) continue;
      const tiny = r.n < speck; if (!tiny) holes++;
      if (tiny || o.holes !== 'cut') for (const i of r.list) { shape[i] = 1; if (o.holes === 'leave') skip[i] = 1; }
    }

    const near = edt(art, 1, w, h), inner = edt(art, 0, w, h).dist;
    const sIn = edt(shape, 0, w, h).dist, sOut = edt(shape, 1, w, h).dist;
    const field = new Float32Array(n), f = new Float32Array(n);
    for (let i = 0; i < n; i++) f[i] = field[i] = shape[i] ? .5 - sIn[i] : sOut[i] - .5;

    // Cut line: smoothed signed distance, offset.
    blur(f, w, h, Math.max(.8, o.smooth));
    const cut = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = i % w, y = (i / w) | 0;
      f[i] = !x || !y || x === w - 1 || y === h - 1 ? 1 : f[i] - o.offset || 1e-6;
      cut[i] = f[i] < 0 ? 1 : 0;
    }
    const paths = trace(f, w, h).map(p => simplify(p, .3)).filter(p => {
      let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; });
      return Math.abs(a / 2) > speck;
    });
    const fromCut = edt(cut, 1, w, h).dist;

    // Walk inward from an edge pixel until it is `inset` deep, so fringes and outlines are not sampled.
    const deep = Math.max(2.5, o.inset);
    const climb = i => {
      for (let s = 0; s < deep + 4 && inner[i] < deep; s++) {
        let b = i;
        for (const d of [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1]) if (inner[i + d] > inner[b]) b = i + d;
        if (b === i) break; i = b;
      }
      return i;
    };
    // Colour of every edge pixel, optionally averaged along the edge.
    const R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), W = new Float32Array(n), edge = [];
    for (let i = 0; i < n; i++) if (art[i] && inner[i] < 1.5) {
      const c = climb(i) * 4; edge.push(i); R[i] = px[c]; G[i] = px[c + 1]; B[i] = px[c + 2]; W[i] = 1;
    }
    if (o.soften > .5) {
      for (const a of [R, G, B, W]) blur(a, w, h, o.soften);
      for (const i of edge) { R[i] /= W[i]; G[i] /= W[i]; B[i] /= W[i]; }
    }

    const bleed = new Uint8ClampedArray(n * 4), keep = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      // Drop the outermost art pixels: they often carry a white fringe. The bleed layer sits underneath with clean colour.
      keep[i * 4 + 3] = 255 * Math.min(1, Math.max(0, -.7 - field[i]));
      if (skip[i]) continue;
      const a = Math.min(1, Math.max(0, o.bleed - fromCut[i] + 1));
      if (!a) continue;
      let r, g, b;
      if (art[i]) {
        if (field[i] < -4) continue;
        const c = climb(i) * 4; r = px[c]; g = px[c + 1]; b = px[c + 2];
      } else {
        const e = near.feat[i]; r = R[e]; g = G[e]; b = B[e];
        if (o.mode === 'mirror') {
          const x = 2 * (e % w) - i % w, y = 2 * ((e / w) | 0) - ((i / w) | 0), q = y * w + x;
          if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && art[q]) { const c = climb(q) * 4; r = px[c]; g = px[c + 1]; b = px[c + 2]; }
        }
      }
      const c = i * 4; bleed[c] = r; bleed[c + 1] = g; bleed[c + 2] = b; bleed[c + 3] = 255 * a;
    }
    return { bleed, keep, cut, skip, paths, holes, w, h };
  }

  self.onmessage = ({ data: d }) => {
    try {
      const r = run(new Uint8ClampedArray(d.px), d.w, d.h, d.o);
      postMessage({ id: d.id, ...r }, r.empty ? [] : [r.bleed.buffer, r.keep.buffer, r.cut.buffer, r.skip.buffer]);
    } catch (e) { postMessage({ id: d.id, error: String(e) }); }
  };
}
