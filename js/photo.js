/*
 * photo.js — 종이에 쓴 손글씨 사진 → 자모 비트맵.
 *  1) 종이 양식(A4, 굵은 테두리 + 24칸)을 그려 준다.
 *  2) 사진에서 테두리 네 귀퉁이를 잡으면(자동 추정 + 손으로 맞춤) 원근을 편다(호모그래피).
 *  3) 칸마다 잉크만 골라낸다(Otsu 문턱값, 티끌·칸 선 조각 제거).
 * 2·3 은 순수 함수라 Node 시험에서도 돈다.
 *
 * D10. 귀퉁이는 사람이 확인한다: 자동 추정은 첫 위치만 잡고, 화면에서 끌어 맞춘다.
 *      이유: 책상·그림자 때문에 자동 검출이 틀리기 쉽다. 비용: 한 번 끌어 주는 수고.
 */
(function (root) {
  'use strict';
  const HF = root.HF = root.HF || {};

  // 양식 크기(px, A4 세로 150dpi)와 굵은 테두리 위치
  const T = { W: 1240, H: 1754, fx: 80, fy: 200, fw: 1080, fh: 1480, cols: 4, rows: 6 };
  const CELL_N = 112;      // 칸 하나를 펴서 읽는 해상도
  const CELL_MARGIN = 0.09; // 칸 선을 피하려고 안쪽으로 들어가는 비율

  /** 양식의 칸 위치(테두리 안 비율 좌표) */
  function templateCells() {
    const keys = HF.REQUIRED_KEYS;
    const cw = T.fw / T.cols, ch = T.fh / T.rows;
    const size = Math.min(cw * 0.8, ch * 0.76);
    return keys.map((key, i) => {
      const col = i % T.cols, row = Math.floor(i / T.cols);
      const x0 = col * cw + (cw - size) / 2, y0 = row * ch + ch * 0.2;
      return { key, label: [(col + 0.5) * cw / T.fw, (row * ch + ch * 0.12) / T.fh], box: [x0 / T.fw, y0 / T.fh, (x0 + size) / T.fw, (y0 + size) / T.fh] };
    });
  }

  /** 단위 정사각형 (0,0)(1,0)(1,1)(0,1) → 사진 속 네 점(왼위, 오른위, 오른아래, 왼아래) */
  function homography(q) {
    const [x0, y0] = q[0], [x1, y1] = q[1], [x2, y2] = q[2], [x3, y3] = q[3];
    const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
    let a, b, c, d, e, f, g = 0, h = 0;
    const den = dx1 * dy2 - dx2 * dy1;
    if ((Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) || Math.abs(den) < 1e-12) {
      a = x1 - x0; b = x3 - x0; c = x0; d = y1 - y0; e = y3 - y0; f = y0;
    } else {
      g = (dx3 * dy2 - dx2 * dy3) / den;
      h = (dx1 * dy3 - dx3 * dy1) / den;
      a = x1 - x0 + g * x1; b = x3 - x0 + h * x3; c = x0;
      d = y1 - y0 + g * y1; e = y3 - y0 + h * y3; f = y0;
    }
    return (u, v) => { const w = g * u + h * v + 1; return [(a * u + b * v + c) / w, (d * u + e * v + f) / w]; };
  }

  function otsu(vals) {
    const hist = new Float64Array(256);
    for (let i = 0; i < vals.length; i++) hist[vals[i]]++;
    const total = vals.length;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumB = 0, wB = 0, best = 0, t = 127;
    for (let i = 0; i < 256; i++) {
      wB += hist[i];
      if (!wB) continue;
      const wF = total - wB;
      if (!wF) break;
      sumB += i * hist[i];
      const mB = sumB / wB, mF = (sum - sumB) / wF;
      const between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; t = i; }
    }
    return t;
  }

  // 8방향으로 이어진 덩어리 중 작거나(티끌) 한쪽 가장자리에만 붙은 얇은 것(칸 선 조각)을 지운다.
  function cleanBits(bits, n, trimBorder) {
    const comps = [];
    const seen = new Uint8Array(n * n);
    const stack = [];
    for (let s = 0; s < n * n; s++) {
      if (!bits[s] || seen[s]) continue;
      const comp = [];
      stack.push(s); seen[s] = 1;
      while (stack.length) {
        const i = stack.pop(); comp.push(i);
        const x = i % n, y = (i / n) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= n || ny >= n) continue;
          const j = ny * n + nx;
          if (bits[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
        }
      }
      let x0 = n, y0 = n, x1 = -1, y1 = -1;
      for (const i of comp) { const x = i % n, y = (i / n) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const band = 4;
      const edgeLine = (x1 < band) || (x0 >= n - band) || (y1 < band) || (y0 >= n - band);
      const touches = x0 === 0 || y0 === 0 || x1 === n - 1 || y1 === n - 1;
      if (comp.length < (trimBorder ? 25 : 10) || edgeLine) for (const i of comp) bits[i] = 0;
      else comps.push({ comp, touches });
    }
    if (trimBorder && comps.length > 1) {
      const big = Math.max(...comps.map(c => c.comp.length));
      for (const c of comps) if (c.touches && c.comp.length < big * 0.2) for (const i of c.comp) bits[i] = 0;
    }
  }

  function bilinear(gray, W, H) {
    return (x, y) => {
      if (x < 0 || y < 0 || x > W - 1 || y > H - 1) return 255;
      const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy;
      const i = iy * W + ix, r = ix + 1 < W ? 1 : 0, dn = iy + 1 < H ? W : 0;
      return gray[i] * (1 - tx) * (1 - ty) + gray[i + r] * tx * (1 - ty) + gray[i + dn] * (1 - tx) * ty + gray[i + dn + r] * tx * ty;
    };
  }

  /**
   * n×n 밝기 격자 → 잉크 비트맵. 잉크가 없거나 대비가 약하면 bits=null.
   * @param {Uint8Array} vals  n×n 밝기
   * @param {boolean} trimBorder  상자 가장자리에 걸친 작은 조각(옆 글자 끄트머리)도 지운다
   */
  function binarize(vals, n, trimBorder) {
    // 바탕(중앙값)과 가장 진한 잉크(하위 0.5%) 사이에서 문턱값을 잡는다.
    // 진한 펜이면 Otsu 가 잘 맞고, 흐린 칠판 마커처럼 대비가 약하면 '바탕에서 45% 내려간 곳'이 낫다 → 둘 중 진한 쪽.
    const sorted = Uint8Array.from(vals).sort();
    const paper = sorted[sorted.length >> 1], darkest = sorted[Math.floor(sorted.length * 0.005)];
    const contrast = paper - darkest;
    if (contrast < 18) return { bits: null, n, ink: 0 };
    const t = Math.min(otsu(vals), Math.round(paper - contrast * 0.45));
    let fg = 0;
    for (let i = 0; i < vals.length; i++) if (vals[i] <= t) fg++;
    const frac = fg / vals.length;
    if (frac < 0.004 || frac > 0.6) return { bits: null, n, ink: 0 }; // 60% 넘으면 그림자·얼룩
    const bits = new Uint8Array(n * n);
    for (let i = 0; i < vals.length; i++) bits[i] = vals[i] <= t ? 1 : 0;
    cleanBits(bits, n, trimBorder);
    let ink = 0;
    for (let i = 0; i < bits.length; i++) ink += bits[i];
    return { bits: ink >= 12 ? bits : null, n, ink };
  }

  /**
   * 사진(회색조) + 테두리 네 귀퉁이 → 양식 칸별 비트맵.
   * @param {Uint8Array|Uint8ClampedArray} gray  W×H 밝기(0=검정)
   * @param {number[][]} quad  [[x,y] 왼위, 오른위, 오른아래, 왼아래] 사진 픽셀 좌표
   * @returns {{key:string, bits:Uint8Array|null, n:number, ink:number}[]}
   */
  function extractCells(gray, W, H, quad) {
    const map = homography(quad), sample = bilinear(gray, W, H);
    const n = CELL_N, m = CELL_MARGIN;
    return templateCells().map(cell => {
      const [u0, v0, u1, v1] = cell.box;
      const vals = new Uint8Array(n * n);
      for (let j = 0; j < n; j++) {
        const v = v0 + (v1 - v0) * (m + (1 - 2 * m) * (j + 0.5) / n);
        for (let i = 0; i < n; i++) {
          const u = u0 + (u1 - u0) * (m + (1 - 2 * m) * (i + 0.5) / n);
          const [x, y] = map(u, v);
          vals[j * n + i] = Math.max(0, Math.min(255, Math.round(sample(x, y))));
        }
      }
      return Object.assign({ key: cell.key }, binarize(vals, n, false));
    });
  }

  /**
   * 사진의 아무 사각형(글자 하나를 감싼 상자) → 비트맵. 가로세로 비율을 지키려고
   * 긴 변 기준 정사각형에 놓고, 상자 밖은 흰 종이로 본다.
   * @param {number[]} rect [x0, y0, x1, y1] 사진 픽셀
   */
  function extractRegion(gray, W, H, rect) {
    const n = CELL_N, sample = bilinear(gray, W, H);
    const x0 = Math.min(rect[0], rect[2]), x1 = Math.max(rect[0], rect[2]);
    const y0 = Math.min(rect[1], rect[3]), y1 = Math.max(rect[1], rect[3]);
    const L = Math.max(x1 - x0, y1 - y0, 4);
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const vals = new Uint8Array(n * n), inside = new Uint8Array(n * n), hist = new Uint32Array(256);
    let count = 0;
    for (let j = 0; j < n; j++) {
      const y = cy - L / 2 + L * (j + 0.5) / n;
      for (let i = 0; i < n; i++) {
        const x = cx - L / 2 + L * (i + 0.5) / n;
        if (x < x0 || x > x1 || y < y0 || y > y1) continue;
        const v = Math.max(0, Math.min(255, Math.round(sample(x, y))));
        vals[j * n + i] = v; inside[j * n + i] = 1; hist[v]++; count++;
      }
    }
    // 상자 밖은 순백이 아니라 '그 상자의 바탕색'(중앙값)으로 채운다.
    // 순백으로 채우면 회색 칠판·누런 종이와 흰 여백 사이에서 문턱값이 잡혀 바탕 전체가 잉크가 된다.
    let acc = 0, paper = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc * 2 >= count) { paper = v; break; } }
    for (let i = 0; i < vals.length; i++) if (!inside[i]) vals[i] = paper;
    return binarize(vals, n, true);
  }

  /** RGBA → 밝기. dropRed 면 빨간 펜 표시(번호·밑줄)를 종이로 본다. */
  function toGray(rgba, W, H, dropRed) {
    const gray = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      // 흐린 분홍까지: 빨강이 초록·파랑보다 18 넘게 밝으면 빨간 펜으로 본다(검정·파랑 펜, 회색 종이는 해당 없음)
      gray[i] = dropRed && r - Math.max(g, b) > 18 ? 255 : (r * 0.299 + g * 0.587 + b * 0.114) | 0;
    }
    return gray;
  }

  /** 첫 귀퉁이 추정: 가장 바깥 어두운 점들(종이가 사진을 꽉 채울 때 잘 맞음). 실패하면 안쪽 8% 사각형. */
  function guessQuad(gray, W, H) {
    const fallback = [[W * 0.08, H * 0.08], [W * 0.92, H * 0.08], [W * 0.92, H * 0.92], [W * 0.08, H * 0.92]];
    const step = Math.max(1, Math.floor(Math.max(W, H) / 500));
    const vals = [];
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) vals.push(gray[y * W + x]);
    const t = Math.min(otsu(Uint8Array.from(vals)), 110);
    const bx = W * 0.015, by = H * 0.015;
    let tl = null, tr = null, br = null, bl = null, sTl = Infinity, sTr = -Infinity, sBr = -Infinity, sBl = -Infinity;
    for (let y = by; y < H - by; y += step) {
      for (let x = bx; x < W - bx; x += step) {
        const xi = Math.floor(x), yi = Math.floor(y);
        if (gray[yi * W + xi] > t) continue;
        if (xi + yi < sTl) { sTl = xi + yi; tl = [xi, yi]; }
        if (xi - yi > sTr) { sTr = xi - yi; tr = [xi, yi]; }
        if (xi + yi > sBr) { sBr = xi + yi; br = [xi, yi]; }
        if (yi - xi > sBl) { sBl = yi - xi; bl = [xi, yi]; }
      }
    }
    if (!tl || !tr || !br || !bl) return fallback;
    const q = [tl, tr, br, bl];
    let a = 0;
    for (let i = 0; i < 4; i++) { const p = q[i], r = q[(i + 1) % 4]; a += p[0] * r[1] - r[0] * p[1]; }
    return Math.abs(a / 2) > W * H * 0.15 ? q : fallback;
  }

  /** 브라우저: 양식 PNG 를 캔버스에 그린다 */
  function drawTemplate(canvas) {
    canvas.width = T.W; canvas.height = T.H;
    const ctx = canvas.getContext('2d');
    const face = '"IBM Plex Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, T.W, T.H);
    ctx.fillStyle = '#111'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    ctx.font = `700 44px ${face}`; ctx.fillText('손글씨 공방 · 종이 양식', T.fx, 92);
    ctx.font = `400 24px ${face}`; ctx.fillStyle = '#444';
    ctx.fillText('검은 펜으로 칸 안에 크게 쓰세요. 굵은 테두리 네 귀퉁이가 모두 나오게 위에서 찍으세요.', T.fx, 140);
    ctx.fillText('칸 위 회색 글자를 따라 한 칸에 한 글자씩. 칸 선에 닿지 않게.', T.fx, 172);
    ctx.lineWidth = 10; ctx.strokeStyle = '#000';
    ctx.strokeRect(T.fx, T.fy, T.fw, T.fh);
    ctx.fillStyle = '#000';
    for (const [x, y] of [[0, 0], [1, 0], [1, 1], [0, 1]]) ctx.fillRect(T.fx + x * T.fw - 15, T.fy + y * T.fh - 15, 30, 30);
    ctx.textAlign = 'center';
    for (const c of templateCells()) {
      const [u0, v0, u1, v1] = c.box;
      ctx.strokeStyle = '#c4c4c4'; ctx.lineWidth = 2;
      ctx.strokeRect(T.fx + u0 * T.fw, T.fy + v0 * T.fh, (u1 - u0) * T.fw, (v1 - v0) * T.fh);
      ctx.fillStyle = '#9a9a9a'; ctx.font = `500 28px ${face}`;
      ctx.fillText(c.key, T.fx + c.label[0] * T.fw, T.fy + c.label[1] * T.fh + 10);
    }
    ctx.fillStyle = '#888'; ctx.font = `400 20px ${face}`; ctx.textAlign = 'right';
    ctx.fillText('johunsang.github.io/hangul-handfont', T.fx + T.fw, T.fy + T.fh + 48);
    return canvas;
  }

  Object.assign(HF, { TEMPLATE: T, CELL_N, templateCells, homography, extractCells, extractRegion, toGray, guessQuad, drawTemplate, _photo: { otsu, cleanBits } });
})(typeof window !== 'undefined' ? window : globalThis);
