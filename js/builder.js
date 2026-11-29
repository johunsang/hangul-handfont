/*
 * builder.js — 그림(획·사진 비트맵) → 글리프 → .ttf. 화면(UI)과 떨어진 순수 로직이라 Node 에서도 돈다.
 *
 * D6. 입력은 믿지 않는다: 저장소·백업 파일에서 읽은 그림과 설정은 sanitizeProject() 로
 *     범위를 자르고(clamp) 이상한 값은 버린 뒤에만 쓴다.
 * D7. 부품 단위 '삐뚤빼뚤': 부품마다 고정 씨앗(seed)으로 위치·크기·각도를 조금씩 흔든다.
 *     같은 설정이면 언제나 같은 폰트가 나온다(재현 가능).
 * D8. 손떨림 보정: 마우스·손가락 획은 떨림이 커서, 만들 때 일정 간격으로 다시 찍고
 *     이동 평균으로 매끈하게 한다(끝점은 고정). 비용: 꺾인 모서리가 조금 둥글어진다.
 *     탈출구: '손떨림 보정' 0 이면 그린 그대로.
 * D9. 종이 사진 글씨는 비트맵으로 칸에 넣는다(가운데 선을 뽑지 않음). 이유: 펜 질감이
 *     그대로 남는 게 '실제 손글씨'에 가깝다. 비용: 칸에 맞춰 키우면 획도 굵어진다 →
 *     가로세로 비율을 거의 지키고(IMG_MAX_RATIO), 칸마다 획 굵기를 재서 펜 굵기에
 *     맞게 넓히거나 좁힌다(grow).
 */
(function (root) {
  'use strict';
  const HF = root.HF = root.HF || {};

  // 한글 네모 칸(글꼴 단위, em=1000, 기준선 y=0)
  const BOX = { x0: 60, y1: 820, size: 880 };
  const SLANT_CENTER = 380;
  const TRACE_SCALE = 0.36;
  const IMG_MAX_RATIO = 1.15;

  const LIMITS = {
    pen: [30, 110, 58], slant: [-12, 15, 0], wobble: [0, 100, 20], smooth: [0, 100, 60], spacing: [0, 100, 40],
    strokesPerKey: 60, pointsPerStroke: 3000, nameLen: 40, imgMin: 8, imgMax: 256,
  };

  function clamp(v, lo, hi, dflt) {
    const n = typeof v === 'number' ? v : parseFloat(v);
    if (!Number.isFinite(n)) return dflt;
    return Math.min(hi, Math.max(lo, n));
  }

  function cleanName(s) {
    if (typeof s !== 'string') return '내손글씨';
    // 제어 문자·따옴표·경로 문자 제거, 공백 정리
    const t = s.replace(/[\u0000-\u001f\u007f"'`\\/<>:*?|]/g, '').replace(/\s+/g, ' ').trim().slice(0, LIMITS.nameLen);
    return t || '내손글씨';
  }

  // PostScript 이름: ASCII 영문·숫자·하이픈, 63자 이하
  function psNameOf(name) {
    const ascii = name.replace(/[^A-Za-z0-9-]/g, '');
    if (ascii.length >= 3 && ascii.length === name.replace(/\s/g, '').length) return ascii.slice(0, 50);
    return 'HandFont-' + hashStr(name).toString(16).padStart(8, '0');
  }

  function b64ToBytes(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }
  function bytesToB64(bytes) {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return btoa(s);
  }
  /** 0/1 비트맵 → 저장용 {w,h,b64} (1비트씩 묶음) */
  function packBits(bits, w, h) {
    const bytes = new Uint8Array(Math.ceil(w * h / 8));
    for (let i = 0; i < w * h; i++) if (bits[i]) bytes[i >> 3] |= 128 >> (i & 7);
    return { w, h, b64: bytesToB64(bytes) };
  }

  function cleanImage(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || !v.img || typeof v.img !== 'object') return null;
    const w = Math.floor(Number(v.img.w)), h = Math.floor(Number(v.img.h)), b64 = v.img.b64;
    if (!(w >= LIMITS.imgMin && h >= LIMITS.imgMin && w <= LIMITS.imgMax && h <= LIMITS.imgMax)) return null;
    if (typeof b64 !== 'string' || b64.length > 12000 || !/^[A-Za-z0-9+/]+=*$/.test(b64)) return null;
    let bytes;
    try { bytes = b64ToBytes(b64); } catch (e) { return null; }
    if (bytes.length !== Math.ceil(w * h / 8) || !bytes.some(x => x)) return null;
    return { img: { w, h, b64 } };
  }

  function cleanStrokes(arr) {
    const strokes = [];
    for (const st of arr.slice(0, LIMITS.strokesPerKey)) {
      if (!Array.isArray(st)) continue;
      const pts = [];
      for (const p of st.slice(0, LIMITS.pointsPerStroke)) {
        if (!Array.isArray(p) || p.length < 2) continue;
        const x = clamp(p[0], 0, 1, NaN), y = clamp(p[1], 0, 1, NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        pts.push([x, y, clamp(p[2], 0.3, 1.8, 1)]);
      }
      if (pts.length) strokes.push(pts);
    }
    return strokes;
  }

  /**
   * 저장된/불러온 작업을 믿을 수 있는 모양으로 다듬는다.
   * @returns {{drawings:object, sample:string[], settings:object}}
   */
  function sanitizeProject(raw) {
    const out = { drawings: {}, sample: [], settings: defaultSettings() };
    if (!raw || typeof raw !== 'object') return out;
    const allowed = new Set(HF.ALL_KEYS);
    const d = raw.drawings && typeof raw.drawings === 'object' ? raw.drawings : {};
    for (const k of Object.keys(d)) {
      if (!allowed.has(k)) continue;
      if (Array.isArray(d[k])) {
        const strokes = cleanStrokes(d[k]);
        if (strokes.length) out.drawings[k] = strokes;
      } else if (HF.KEY_KIND[k] === 'jamo') {
        const im = cleanImage(d[k]);
        if (im) out.drawings[k] = im;
      }
    }
    if (Array.isArray(raw.sample)) out.sample = raw.sample.filter(k => typeof k === 'string' && out.drawings[k]);
    const s = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
    const L = LIMITS;
    out.settings = {
      name: cleanName(s.name),
      pen: Math.round(clamp(s.pen, L.pen[0], L.pen[1], L.pen[2])),
      slant: Math.round(clamp(s.slant, L.slant[0], L.slant[1], L.slant[2])),
      wobble: Math.round(clamp(s.wobble, L.wobble[0], L.wobble[1], L.wobble[2])),
      smooth: Math.round(clamp(s.smooth, L.smooth[0], L.smooth[1], L.smooth[2])),
      spacing: Math.round(clamp(s.spacing, L.spacing[0], L.spacing[1], L.spacing[2])),
      range: s.range === 'all' ? 'all' : 'ks',
    };
    return out;
  }

  function defaultSettings() {
    const L = LIMITS;
    return { name: '내손글씨', pen: L.pen[2], slant: L.slant[2], wobble: L.wobble[2], smooth: L.smooth[2], spacing: L.spacing[2], range: 'ks' };
  }

  function hashStr(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 손떨림 보정: 0.006 간격으로 다시 찍고 이동 평균 2번(끝점 고정). amt 0..1 */
  function smoothStroke(st, amt) {
    if (st.length < 3 || !(amt > 0)) return st;
    const step = 0.006;
    const pts = [[st[0][0], st[0][1], st[0][2] || 1]];
    for (let i = 1; i < st.length; i++) {
      const a = st[i - 1], b = st[i];
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      const pa = a[2] || 1, pb = b[2] || 1;
      for (let j = 1; j <= n; j++) {
        const t = j / n;
        pts.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, pa + (pb - pa) * t]);
      }
    }
    const R = Math.round(1 + amt * 6);
    let cur = pts;
    for (let pass = 0; pass < 2; pass++) {
      cur = cur.map((p, i) => {
        const r = Math.min(R, i, cur.length - 1 - i);
        if (r <= 0) return p;
        let sx = 0, sy = 0, sp = 0;
        for (let k = -r; k <= r; k++) { const q = cur[i + k]; sx += q[0]; sy += q[1]; sp += q[2]; }
        const n = 2 * r + 1;
        return [sx / n, sy / n, sp / n];
      });
    }
    // 너무 촘촘한 점은 솎는다(모양 유지)
    const out = [cur[0]];
    for (let i = 1; i < cur.length - 1; i++) {
      const l = out[out.length - 1];
      if (Math.hypot(cur[i][0] - l[0], cur[i][1] - l[1]) >= 0.004) out.push(cur[i]);
    }
    out.push(cur[cur.length - 1]);
    return out;
  }

  const imgCache = new Map();
  function decodeImg(img) {
    const hit = imgCache.get(img.b64);
    if (hit && hit.w === img.w && hit.h === img.h) return hit;
    const bytes = b64ToBytes(img.b64), w = img.w, h = img.h;
    const bits = new Uint8Array(w * h);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let i = 0; i < w * h; i++) {
      if (!((bytes[i >> 3] >> (7 - (i & 7))) & 1)) continue;
      bits[i] = 1;
      const x = i % w, y = (i / w) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    // 획 굵기 추정(픽셀): 넓이 ÷ (테두리 길이/2). 길이 L·굵기 w 인 선이면 ≈ w
    let area = 0, edge = 0;
    for (let i = 0; i < w * h; i++) {
      if (!bits[i]) continue;
      area++;
      const x = i % w;
      if (x === 0 || !bits[i - 1] || x === w - 1 || !bits[i + 1] || i < w || !bits[i - w] || i >= w * (h - 1) || !bits[i + w]) edge++;
    }
    const strokeW = area / Math.max(1, edge / 2);
    const res = { w, h, bits, strokeW, bbox: { x: x0 / w, y: y0 / h, w: (x1 + 1 - x0) / w, h: (y1 + 1 - y0) / h } };
    if (imgCache.size > 200) imgCache.clear();
    imgCache.set(img.b64, res);
    return res;
  }

  function bboxOf(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const st of strokes) for (const p of st) {
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  // 조각 하나: 그림의 테두리 상자를 칸 안에 맞춰 넣는다(획은 굵기 그대로, 사진은 비트맵째).
  function placePiece(drawing, rect, maxR, pen, rand, wobble, out, x0) {
    const bx0 = x0 === undefined ? BOX.x0 : x0;
    const isImg = !Array.isArray(drawing);
    const im = isImg ? decodeImg(drawing.img) : null;
    const bb = isImg ? im.bbox : bboxOf(drawing);
    const bw = Math.max(bb.w, 0.02), bh = Math.max(bb.h, 0.02);
    const r = isImg ? 0.01 : (pen / 2) / BOX.size;
    const [u0, v0, u1, v1] = rect;
    const iw = Math.max(u1 - u0 - 2 * r, 0.04), ih = Math.max(v1 - v0 - 2 * r, 0.04);
    let sx = iw / bw, sy = ih / bh;
    // 사진 글씨는 늘리면 획까지 굵어지므로 가로세로 비율을 거의 지킨다
    const mr = isImg ? Math.min(maxR, IMG_MAX_RATIO) : maxR;
    if (sx > sy * mr) sx = sy * mr;
    else if (sy > sx * mr) sy = sx * mr;
    const k = wobble;
    const s = 1 - rand() * 0.10 * k;           // 줄이기만 해서 칸을 넘지 않게
    const ang = (rand() - 0.5) * 0.10 * k;      // 라디안, 최대 ±약 3°
    const du = (rand() - 0.5) * 0.04 * k, dv = (rand() - 0.5) * 0.04 * k;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const cu = (u0 + u1) / 2 + du, cv = (v0 + v1) / 2 + dv;
    const bcx = bb.x + bb.w / 2, bcy = bb.y + bb.h / 2;
    const fwd = (x, y) => {
      const lu = (x - bcx) * sx * s, lv = (y - bcy) * sy * s;
      const U = cu + lu * ca - lv * sa, V = cv + lu * sa + lv * ca;
      return [bx0 + U * BOX.size, BOX.y1 - V * BOX.size];
    };
    if (isImg) {
      const o = fwd(0, 0), ex = fwd(1, 0), ey = fwd(0, 1);
      // 놓인 뒤의 획 굵기(글꼴 단위)를 펜 굵기에 맞추도록 넓히거나 좁힐 양
      const unit = Math.sqrt((sx * s * BOX.size / im.w) * (sy * s * BOX.size / im.h));
      out.images.push({
        bits: im.bits, w: im.w, h: im.h,
        M: [ex[0] - o[0], ey[0] - o[0], o[0], ex[1] - o[1], ey[1] - o[1], o[1]],
        grow: (pen * 0.9 - im.strokeW * unit) / 2,
        width: im.strokeW * unit, // 놓인 뒤 원래 획 굵기(글꼴 단위) — 깎을 수 있는 한도 계산용
      });
      return;
    }
    for (const st of drawing) out.strokes.push(st.map(p => fwd(p[0], p[1]).concat(pen * (p[2] || 1))));
  }

  function applySlant(shapes, tanS) {
    if (!tanS) return;
    for (const st of shapes.strokes) for (const p of st) p[0] += (p[1] - SLANT_CENTER) * tanS;
    for (const im of shapes.images || []) {
      const M = im.M;
      M[0] += M[3] * tanS; M[1] += M[4] * tanS; M[2] += (M[5] - SLANT_CENTER) * tanS;
    }
  }

  // 외곽 꼭짓점 → TrueType 점(꼭짓점은 곡선 조절점, 그 사이 중점은 곡선 위 점) = 매끈한 2차 곡선
  function toTT(contours) {
    return contours.map(c => {
      const pts = [];
      for (let i = 0; i < c.length; i++) {
        const a = c[i], b = c[(i + 1) % c.length];
        pts.push({ x: Math.round(a[0]), y: Math.round(a[1]), on: false });
        pts.push({ x: Math.round((a[0] + b[0]) / 2), y: Math.round((a[1] + b[1]) / 2), on: true });
      }
      return pts;
    });
  }

  function notdef() {
    const sq = (x0, y0, x1, y1, cw) => {
      const p = [[x0, y0], [x0, y1], [x1, y1], [x1, y0]];
      return (cw ? p : p.reverse()).map(([x, y]) => ({ x, y, on: true }));
    };
    return { contours: [sq(100, 0, 500, 700, true), sq(150, 50, 450, 650, false)], advance: 600 };
  }

  // 그린 위치 그대로 쓰는 글자(숫자·영문·부호): 캔버스 정사각형 = 글꼴 0..1000, 기준선 v=0.88
  function placeFree(strokes, pen, tanS) {
    const shapes = { strokes: strokes.map(st => st.map(p => [p[0] * 1000, 880 - p[1] * 1000, pen * (p[2] || 1)])), images: [] };
    applySlant(shapes, tanS);
    const out = shapes.strokes;
    let x0 = Infinity, x1 = -Infinity;
    for (const st of out) for (const p of st) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); }
    const side = 55, shift = side + pen / 2 - x0;
    for (const st of out) for (const p of st) p[0] += shift;
    return { strokes: out, advance: Math.max(220, Math.round(x1 + shift + pen / 2 + side)) };
  }

  /** 이 그림으로 만들 수 있는지(필요한 자모를 다 그렸는지) */
  function canMake(cp, d) {
    if (cp >= 0xAC00 && cp <= 0xD7A3) return !!HF.syllableParts(cp, d);
    if (cp >= HF.COMPAT_FIRST && cp <= HF.COMPAT_LAST) return !!HF.compatParts(cp, d);
    const ch = String.fromCodePoint(cp);
    return HF.KEY_KIND[ch] === 'free' && Array.isArray(d[ch]) && d[ch].length > 0;
  }

  function charList(range) {
    const hangul = range === 'all' ? HF.allHangul() : (HF.ksHangul() || HF.allHangul());
    const compat = [];
    for (let c = HF.COMPAT_FIRST; c <= HF.COMPAT_LAST; c++) compat.push(c);
    const free = HF.ALL_KEYS.filter(k => HF.KEY_KIND[k] === 'free').map(k => k.codePointAt(0));
    return hangul.concat(compat, free);
  }

  /** 화면 표시에도 쓰는 보정된 그림 */
  function smoothedDrawings(d, smooth) {
    const amt = smooth / 100, out = {};
    for (const k of Object.keys(d)) out[k] = Array.isArray(d[k]) ? d[k].map(s => smoothStroke(s, amt)) : d[k];
    return out;
  }

  /**
   * @param {object} o
   * @param {object} o.drawings  {키: 획[] | {img}}, 획 = [[x(0..1), y(0..1), 굵기배율], ...]
   * @param {number[]} o.chars   넣을 유니코드 목록
   * @param {(frac:number)=>void} [onProgress]
   * @returns {Promise<{bytes:Uint8Array, chars:number, glyphs:number, skipped:number}>}
   */
  async function buildFont(o, onProgress) {
    const proj = sanitizeProject({ drawings: o.drawings, settings: o });
    const set = proj.settings, d = smoothedDrawings(proj.drawings, set.smooth);
    const pen = set.pen, wobble = set.wobble / 100, tanS = Math.tan(set.slant * Math.PI / 180);
    // 자간: 한글 글자 폭 1000 → 최소 880, 글자는 가운데로 옮긴다
    const adv = Math.round(1000 - set.spacing * 1.2), x0 = BOX.x0 - (1000 - adv) / 2;
    const glyphs = [notdef(), { advance: 330 }];
    const cmap = new Map([[32, 1], [0xA0, 1]]);
    const cache = new Map();
    let work = 0, skipped = 0;
    const tick = async (i, n) => {
      if (++work % 32 === 0) {
        if (onProgress) onProgress(i / n);
        await new Promise(r => setTimeout(r, 0));
      }
    };
    function component(key, pieces) {
      if (cache.has(key)) return cache.get(key);
      const rand = rng(hashStr(key + '|' + set.wobble));
      const shapes = { strokes: [], images: [] };
      for (const pc of pieces) placePiece(d[pc.key], pc.rect, pc.maxR, pen, rand, wobble, shapes, x0);
      applySlant(shapes, tanS);
      const contours = HF.traceShapes(shapes, TRACE_SCALE);
      let gid = -1;
      if (contours.length) { gid = glyphs.length; glyphs.push({ contours: toTT(contours), advance: adv }); }
      cache.set(key, gid);
      return gid;
    }
    const chars = [...new Set(o.chars || [])].filter(c => Number.isInteger(c) && c > 32 && c <= 0xFFFF && c !== 0xA0);
    for (let i = 0; i < chars.length; i++) {
      const cp = chars[i];
      if (cp >= 0xAC00 && cp <= 0xD7A3) {
        const parts = HF.syllableParts(cp, d);
        if (!parts) { skipped++; continue; }
        const comps = [];
        for (const p of parts) {
          const g = component(p.key, p.pieces);
          if (g >= 0) comps.push(g);
        }
        if (!comps.length) { skipped++; continue; }
        cmap.set(cp, glyphs.length);
        glyphs.push({ components: comps, advance: adv });
      } else if (cp >= HF.COMPAT_FIRST && cp <= HF.COMPAT_LAST) {
        const parts = HF.compatParts(cp, d);
        if (!parts) { skipped++; continue; }
        const g = component(parts[0].key, parts[0].pieces);
        if (g >= 0) cmap.set(cp, g); else skipped++;
      } else {
        const ch = String.fromCodePoint(cp);
        if (!canMake(cp, d)) { skipped++; continue; }
        const pf = placeFree(d[ch], pen, tanS);
        const contours = HF.traceShapes({ strokes: pf.strokes }, TRACE_SCALE);
        if (!contours.length) { skipped++; continue; }
        cmap.set(cp, glyphs.length);
        glyphs.push({ contours: toTT(contours), advance: pf.advance });
      }
      await tick(i, chars.length);
    }
    if (onProgress) onProgress(1);
    const family = set.name;
    const bytes = HF.writeTTF({ glyphs, cmap, familyName: family, psName: psNameOf(family), italicAngle: -set.slant });
    return { bytes, chars: cmap.size, glyphs: glyphs.length, skipped };
  }

  Object.assign(HF, {
    BOX, LIMITS, sanitizeProject, defaultSettings, cleanName, psNameOf, canMake, charList, buildFont,
    smoothStroke, smoothedDrawings, packBits, decodeImg,
    _builder: { placePiece, toTT, hashStr, rng, b64ToBytes, bytesToB64 },
  });
})(typeof window !== 'undefined' ? window : globalThis);
