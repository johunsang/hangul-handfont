/*
 * trace.js — 굵은 획(가운데 선 + 굵기)을 비트맵으로 칠한 뒤 윤곽선을 따 낸다.
 *
 * D3. 캔버스 대신 순수 JS 래스터: 브라우저마다 안티에일리어싱이 달라도 결과가 같고,
 *     Node 에서도 같은 코드로 폰트를 만들어 시험할 수 있다.
 *     비용: 아주 큰 해상도에서는 캔버스보다 느리다(부품 하나 수 ms 라 문제없음).
 *     탈출구: rasterize() 만 OffscreenCanvas 로 바꾸면 된다.
 * D4. 겹침 없는 윤곽: 한 부품의 획들은 한 비트맵에 함께 칠해서 따므로 획끼리 겹친
 *     윤곽이 생기지 않는다. 부품끼리(초성·중성·종성) 겹치는 건 같은 방향(시계방향)이라
 *     nonzero 채우기에서 문제없다.
 */
(function (root) {
  'use strict';
  const HF = root.HF = root.HF || {};

  // 가운데 선 a→b, 반지름 ar→br 인 둥근 막대를 칠한다(픽셀 중심 기준 거리 판정).
  function capsule(bits, w, h, ax, ay, ar, bx, by, br) {
    const x0 = Math.max(0, Math.floor(Math.min(ax - ar, bx - br)));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(ax + ar, bx + br)));
    const y0 = Math.max(0, Math.floor(Math.min(ay - ar, by - br)));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(ay + ar, by + br)));
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    for (let y = y0; y <= y1; y++) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        let t = L2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + dx * t - px, qy = ay + dy * t - py, r = ar + (br - ar) * t;
        if (qx * qx + qy * qy <= r * r) bits[y * w + x] = 1;
      }
    }
  }

  // 칠한 픽셀의 경계를 방향 있는 변으로 이어 닫힌 고리들을 만든다.
  // 화면 좌표(y 아래로)에서 바깥 고리는 시계방향, 구멍은 반시계방향이 된다.
  const DX = [1, 0, -1, 0], DY = [0, 1, 0, -1]; // 0=E 1=S 2=W 3=N
  function traceBits(bits, w, h) {
    const W = w + 1;
    const out = new Uint8Array(W * (h + 1));
    const on = (x, y) => x >= 0 && y >= 0 && x < w && y < h && bits[y * w + x] === 1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!bits[y * w + x]) continue;
        if (!on(x, y - 1)) out[y * W + x] |= 1;            // 윗변 E
        if (!on(x + 1, y)) out[y * W + x + 1] |= 2;        // 오른변 S
        if (!on(x, y + 1)) out[(y + 1) * W + x + 1] |= 4;  // 아랫변 W
        if (!on(x - 1, y)) out[(y + 1) * W + x] |= 8;      // 왼변 N
      }
    }
    const loops = [];
    for (let v = 0; v < out.length; v++) {
      while (out[v]) {
        let d = 0;
        while (!(out[v] & (1 << d))) d++;
        const start = v;
        let x = v % W, y = (v / W) | 0, cur = v;
        const pts = [];
        for (let guard = 0; guard < out.length * 4; guard++) {
          out[cur] &= ~(1 << d);
          pts.push(x, y);
          x += DX[d]; y += DY[d]; cur = y * W + x;
          if (cur === start) break;
          const m = out[cur];
          const r = (d + 1) & 3, l = (d + 3) & 3; // 오른쪽 돌기 우선
          if (m & (1 << r)) d = r;
          else if (m & (1 << d)) { /* 곧장 */ }
          else if (m & (1 << l)) d = l;
          else break; // 일어나면 안 됨(방어)
        }
        loops.push(pts);
      }
    }
    return loops;
  }

  function area(xs, ys) {
    let a = 0;
    for (let i = 0, n = xs.length; i < n; i++) {
      const j = (i + 1) % n;
      a += xs[i] * ys[j] - xs[j] * ys[i];
    }
    return a / 2;
  }

  // 계단 모양 고리 → 변 중점 → [1,2,1] 평균 3번 → 매끈한 고리
  function smoothLoop(pts) {
    const n = pts.length / 2;
    let xs = new Float64Array(n), ys = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      xs[i] = (pts[2 * i] + pts[2 * j]) / 2;
      ys[i] = (pts[2 * i + 1] + pts[2 * j + 1]) / 2;
    }
    for (let pass = 0; pass < 3; pass++) {
      const nx = new Float64Array(n), ny = new Float64Array(n);
      for (let i = 0; i < n; i++) {
        const a = (i - 1 + n) % n, b = (i + 1) % n;
        nx[i] = (xs[a] + 2 * xs[i] + xs[b]) / 4;
        ny[i] = (ys[a] + 2 * ys[i] + ys[b]) / 4;
      }
      xs = nx; ys = ny;
    }
    return { xs, ys };
  }

  // 열린 선 단순화(Ramer–Douglas–Peucker). idx 는 xs/ys 안의 순서 목록.
  function rdp(xs, ys, idx, tol) {
    if (idx.length < 3) return idx.slice();
    const keep = new Uint8Array(idx.length);
    keep[0] = 1; keep[idx.length - 1] = 1;
    const stack = [[0, idx.length - 1]];
    const tol2 = tol * tol;
    while (stack.length) {
      const [s, e] = stack.pop();
      const ax = xs[idx[s]], ay = ys[idx[s]], bx = xs[idx[e]], by = ys[idx[e]];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      let best = -1, bestD = tol2;
      for (let i = s + 1; i < e; i++) {
        const px = xs[idx[i]] - ax, py = ys[idx[i]] - ay;
        let d2;
        if (L2 === 0) d2 = px * px + py * py;
        else { const c = px * dy - py * dx; d2 = (c * c) / L2; }
        if (d2 > bestD) { bestD = d2; best = i; }
      }
      if (best > 0) { keep[best] = 1; stack.push([s, best], [best, e]); }
    }
    const res = [];
    for (let i = 0; i < idx.length; i++) if (keep[i]) res.push(idx[i]);
    return res;
  }

  function simplifyClosed(xs, ys, tol) {
    const n = xs.length;
    let far = 0, fd = -1;
    for (let i = 1; i < n; i++) {
      const d = (xs[i] - xs[0]) ** 2 + (ys[i] - ys[0]) ** 2;
      if (d > fd) { fd = d; far = i; }
    }
    const a = [], b = [];
    for (let i = 0; i <= far; i++) a.push(i);
    for (let i = far; i < n; i++) b.push(i);
    b.push(0);
    const ra = rdp(xs, ys, a, tol), rb = rdp(xs, ys, b, tol);
    return ra.slice(0, -1).concat(rb.slice(0, -1));
  }

  // 비트맵을 한 칸씩 넓히거나(+) 좁힌다(-). 사진 글씨의 굵기 조절용.
  function morph(bits, w, h, k) {
    const grow = k > 0;
    for (let pass = 0; pass < Math.abs(k); pass++) {
      const src = bits.slice();
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (src[i] === (grow ? 1 : 0)) continue;
        const n = (x > 0 && src[i - 1]) + (x < w - 1 && src[i + 1]) + (y > 0 && src[i - w]) + (y < h - 1 && src[i + w]);
        if (grow ? n > 0 : n < 4) bits[i] = grow ? 1 : 0;
      }
    }
  }

  // 사진 비트맵 조각: (u,v)∈[0,1]² → 글꼴 (X,Y) 가 아핀 M=[a,b,c,d,e,f] (X=a·u+b·v+c, Y=d·u+e·v+f), grow=굵기 보정
  function imageCorners(im) {
    const M = im.M;
    return [[0, 0], [1, 0], [0, 1], [1, 1]].map(([u, v]) => [M[0] * u + M[1] * v + M[2], M[3] * u + M[4] * v + M[5]]);
  }
  function paintImage(layer, w, h, im, ox, oy, S) {
    const [a, b, c, d, e, f] = im.M;
    const det = a * e - b * d;
    if (Math.abs(det) < 1e-9) return;
    const cs = imageCorners(im);
    const xs = cs.map(p => (p[0] - ox) * S), ys = cs.map(p => (oy - p[1]) * S);
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(w - 1, Math.ceil(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(h - 1, Math.ceil(Math.max(...ys)));
    const bw = im.w, bh = im.h, src = im.bits;
    const at = (ix, iy) => (ix < 0 || iy < 0 || ix >= bw || iy >= bh) ? 0 : src[iy * bw + ix];
    for (let py = y0; py <= y1; py++) {
      const Y = oy - (py + 0.5) / S - f;
      for (let px = x0; px <= x1; px++) {
        const X = ox + (px + 0.5) / S - c;
        const u = (e * X - b * Y) / det, v = (-d * X + a * Y) / det;
        if (u < 0 || v < 0 || u > 1 || v > 1) continue;
        const fx = u * bw - 0.5, fy = v * bh - 0.5;
        const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
        const val = at(ix, iy) * (1 - tx) * (1 - ty) + at(ix + 1, iy) * tx * (1 - ty) +
          at(ix, iy + 1) * (1 - tx) * ty + at(ix + 1, iy + 1) * tx * ty;
        if (val >= 0.5) layer[py * w + px] = 1;
      }
    }
  }

  /**
   * 획(가운데 선+굵기)과 사진 비트맵 조각을 함께 칠해 윤곽선으로.
   * @param {{strokes?:number[][][], images?:{bits:Uint8Array,w:number,h:number,M:number[],grow?:number}[]}} shapes
   * @param {number} [S=0.36]   글꼴 1단위당 픽셀
   * @returns {number[][][]}    닫힌 윤곽 목록 [[x,y], ...], 바깥=시계방향
   */
  function traceShapes(shapes, S) {
    S = S || 0.36;
    const strokes = shapes.strokes || [], images = shapes.images || [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, maxW = 0;
    const take = (x, y) => {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    };
    for (const st of strokes) for (const p of st) { take(p[0], p[1]); if (p[2] > maxW) maxW = p[2]; }
    for (const im of images) for (const p of imageCorners(im)) take(p[0], p[1]);
    if (!isFinite(minX)) return [];
    let g = 0;
    for (const im of images) g = Math.max(g, im.grow || 0);
    const pad = maxW / 2 + 6 + g;
    const ox = minX - pad, oy = maxY + pad;
    const w = Math.ceil((maxX - minX + 2 * pad) * S) + 2;
    const h = Math.ceil((maxY - minY + 2 * pad) * S) + 2;
    if (w * h > 4e6) return []; // 비정상적으로 큰 입력 방어
    const bits = new Uint8Array(w * h);
    for (const st of strokes) {
      const P = st.map(p => [(p[0] - ox) * S, (oy - p[1]) * S, Math.max(0.6, (p[2] / 2) * S)]);
      if (P.length === 1) capsule(bits, w, h, P[0][0], P[0][1], P[0][2], P[0][0], P[0][1], P[0][2]);
      for (let i = 0; i + 1 < P.length; i++) {
        const a = P[i], b = P[i + 1];
        capsule(bits, w, h, a[0], a[1], a[2], b[0], b[1], b[2]);
      }
    }
    if (images.length) {
      // 조각마다 따로 칠하고 굵기를 맞춘 뒤 합친다(im.grow: 글꼴 단위, 음수=가늘게)
      const layer = new Uint8Array(w * h);
      for (const im of images) {
        layer.fill(0);
        paintImage(layer, w, h, im, ox, oy, S);
        // 가는 부분이 사라지지 않게, 깎기는 원래 획 굵기의 35%까지만
        const maxCut = im.width ? Math.floor(im.width * S * 0.35) : 4;
        const k = Math.max(-maxCut, Math.min(10, Math.round((im.grow || 0) * S)));
        if (k) morph(layer, w, h, k);
        for (let i = 0; i < layer.length; i++) if (layer[i]) bits[i] = 1;
      }
    }
    const loops = traceBits(bits, w, h);
    const contours = [];
    for (const pts of loops) {
      if (pts.length < 8) continue;
      const { xs, ys } = smoothLoop(pts);
      if (Math.abs(area(xs, ys)) < 6) continue; // 티끌
      const keep = simplifyClosed(xs, ys, 0.45);
      if (keep.length < 3) continue;
      contours.push(keep.map(i => [ox + xs[i] / S, oy - ys[i] / S]));
    }
    // 바깥 고리가 시계방향(y 위로 좌표에서 넓이 음수)인지 확인하고, 아니면 전부 뒤집는다.
    let big = null, bigA = 0;
    for (const c of contours) {
      const a = area(c.map(p => p[0]), c.map(p => p[1]));
      if (Math.abs(a) > Math.abs(bigA)) { bigA = a; big = c; }
    }
    if (big && bigA > 0) contours.forEach(c => c.reverse());
    return contours;
  }

  function traceStrokes(strokes, S) { return traceShapes({ strokes }, S); }

  Object.assign(HF, { traceShapes, traceStrokes, _trace: { capsule, traceBits, area, morph } });
})(typeof window !== 'undefined' ? window : globalThis);
