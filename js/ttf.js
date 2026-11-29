/*
 * ttf.js — 아주 작은 TrueType(.ttf) 글꼴 쓰개. 외부 라이브러리 없음.
 *
 * D5. 겹글리프(composite) 사용: 완성형 11,172자는 부품 글리프(초성·중성·종성 칸별)
 *     2~3개를 가리키기만 한다. 이유: 파일이 작아진다(전체 한글 ≈ 1MB 안팎).
 *     비용: OpenType CFF 가 아닌 TrueType 전용. 탈출구: glyphs 배열은 그대로 두고
 *     writer 만 바꾸면 된다.
 * 만드는 표: OS/2 cmap glyf head hhea hmtx loca maxp name post
 */
(function (root) {
  'use strict';
  const HF = root.HF = root.HF || {};

  class Buf {
    constructor(n) { this.a = new Uint8Array(n || 1024); this.n = 0; }
    ensure(k) {
      if (this.n + k <= this.a.length) return;
      let m = this.a.length * 2;
      while (m < this.n + k) m *= 2;
      const b = new Uint8Array(m); b.set(this.a.subarray(0, this.n)); this.a = b;
    }
    u8(v) { this.ensure(1); this.a[this.n++] = v & 255; }
    i8(v) { this.u8(v < 0 ? v + 256 : v); }
    u16(v) { this.ensure(2); this.a[this.n++] = (v >> 8) & 255; this.a[this.n++] = v & 255; }
    i16(v) { this.u16(v < 0 ? v + 65536 : v); }
    u32(v) {
      this.ensure(4); v = v >>> 0;
      this.a[this.n++] = v >>> 24; this.a[this.n++] = (v >>> 16) & 255;
      this.a[this.n++] = (v >>> 8) & 255; this.a[this.n++] = v & 255;
    }
    i32(v) { this.u32(v >>> 0); }
    bytes(arr) { this.ensure(arr.length); this.a.set(arr, this.n); this.n += arr.length; }
    tag(s) { for (let i = 0; i < 4; i++) this.u8(s.charCodeAt(i)); }
    pad4() { while (this.n % 4) this.u8(0); }
    out() { return this.a.slice(0, this.n); }
  }

  function clampI16(v) { return Math.max(-32768, Math.min(32767, Math.round(v))); }

  function checksum(bytes) {
    let sum = 0;
    const n = bytes.length;
    for (let i = 0; i < n; i += 4) {
      const v = ((bytes[i] << 24) | ((bytes[i + 1] || 0) << 16) | ((bytes[i + 2] || 0) << 8) | (bytes[i + 3] || 0)) >>> 0;
      sum = (sum + v) >>> 0;
    }
    return sum;
  }

  function utf16be(s) {
    const b = new Buf(s.length * 2 + 2);
    for (let i = 0; i < s.length; i++) b.u16(s.charCodeAt(i));
    return b.out();
  }

  // 단순 글리프 한 개를 굽는다. 좌표는 정수.
  function encodeSimple(g, b) {
    const pts = [];
    for (const c of g.contours) for (const p of c) pts.push(p);
    b.i16(g.contours.length);
    b.i16(g.bbox[0]); b.i16(g.bbox[1]); b.i16(g.bbox[2]); b.i16(g.bbox[3]);
    let end = -1;
    for (const c of g.contours) { end += c.length; b.u16(end); }
    b.u16(0); // 명령어 없음
    const flags = new Buf(pts.length), xb = new Buf(pts.length * 2), yb = new Buf(pts.length * 2);
    let px = 0, py = 0;
    for (const p of pts) {
      let f = p.on ? 1 : 0;
      const dx = p.x - px, dy = p.y - py;
      if (dx === 0) f |= 0x10;
      else if (Math.abs(dx) < 256) { f |= 0x02; if (dx > 0) f |= 0x10; xb.u8(Math.abs(dx)); }
      else xb.i16(dx);
      if (dy === 0) f |= 0x20;
      else if (Math.abs(dy) < 256) { f |= 0x04; if (dy > 0) f |= 0x20; yb.u8(Math.abs(dy)); }
      else yb.i16(dy);
      flags.u8(f); px = p.x; py = p.y;
    }
    b.bytes(flags.out()); b.bytes(xb.out()); b.bytes(yb.out());
  }

  function encodeComposite(g, b) {
    b.i16(-1);
    b.i16(g.bbox[0]); b.i16(g.bbox[1]); b.i16(g.bbox[2]); b.i16(g.bbox[3]);
    g.components.forEach((gid, i) => {
      const more = i < g.components.length - 1;
      b.u16(0x0002 | 0x0004 | (more ? 0x0020 : 0)); // ARGS_ARE_XY_VALUES | ROUND_XY_TO_GRID | MORE
      b.u16(gid);
      b.i8(0); b.i8(0); // 부품이 이미 제자리에 있으므로 이동 0
    });
  }

  function cmapFormat4(map) {
    const codes = [...map.keys()].filter(c => c <= 0xFFFF && c !== 0xFFFF).sort((a, b) => a - b);
    const segs = [];
    for (const c of codes) {
      const g = map.get(c), last = segs[segs.length - 1];
      if (last && c === last.end + 1 && g === last.gEnd + 1) { last.end = c; last.gEnd = g; }
      else segs.push({ start: c, end: c, g0: g, gEnd: g });
    }
    segs.push({ start: 0xFFFF, end: 0xFFFF, g0: 0, gEnd: 0, last: true });
    const n = segs.length;
    const b = new Buf(16 + n * 8);
    const p2 = 1 << Math.floor(Math.log2(n));
    b.u16(4); b.u16(16 + n * 8); b.u16(0);
    b.u16(n * 2); b.u16(p2 * 2); b.u16(Math.log2(p2)); b.u16(n * 2 - p2 * 2);
    segs.forEach(s => b.u16(s.end));
    b.u16(0);
    segs.forEach(s => b.u16(s.start));
    segs.forEach(s => b.u16(s.last ? 1 : ((s.g0 - s.start) % 65536 + 65536) % 65536));
    segs.forEach(() => b.u16(0));
    return b.out();
  }

  /**
   * @param {object} f
   * @param {{contours?:{x,y,on}[][], components?:number[], advance:number}[]} f.glyphs  0번은 .notdef
   * @param {Map<number,number>} f.cmap 유니코드 → 글리프 번호
   * @param {string} f.familyName  @param {string} f.psName  @param {number} [f.italicAngle]
   * @returns {Uint8Array}
   */
  function writeTTF(f) {
    const glyphs = f.glyphs;
    const N = glyphs.length;
    if (N > 65535) throw new Error('글리프가 너무 많아요');
    // 상자·통계
    let maxPoints = 0, maxContours = 0, maxCompPoints = 0, maxCompContours = 0, maxComp = 0;
    for (const g of glyphs) {
      if (g.contours && g.contours.length) {
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, np = 0;
        for (const c of g.contours) for (const p of c) {
          p.x = clampI16(p.x); p.y = clampI16(p.y); np++;
          if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
        }
        g.bbox = [x0, y0, x1, y1]; g.np = np; g.nc = g.contours.length;
        maxPoints = Math.max(maxPoints, np); maxContours = Math.max(maxContours, g.nc);
      }
    }
    for (const g of glyphs) {
      if (!g.components || !g.components.length) continue;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, np = 0, nc = 0;
      for (const id of g.components) {
        const c = glyphs[id];
        if (!c || !c.bbox || c.components) throw new Error('부품 글리프가 잘못됐어요: ' + id);
        x0 = Math.min(x0, c.bbox[0]); y0 = Math.min(y0, c.bbox[1]);
        x1 = Math.max(x1, c.bbox[2]); y1 = Math.max(y1, c.bbox[3]);
        np += c.np; nc += c.nc;
      }
      g.bbox = [x0, y0, x1, y1];
      maxCompPoints = Math.max(maxCompPoints, np); maxCompContours = Math.max(maxCompContours, nc);
      maxComp = Math.max(maxComp, g.components.length);
    }
    let gx0 = 0, gy0 = 0, gx1 = 0, gy1 = 0, advMax = 0, minLsb = 0, minRsb = 0, xMaxExt = 0, first = true;
    let advSum = 0, advCount = 0;
    for (const g of glyphs) {
      advMax = Math.max(advMax, g.advance);
      if (g.advance > 0) { advSum += g.advance; advCount++; }
      if (!g.bbox) continue;
      const [a, b2, c, d] = g.bbox;
      if (first) { gx0 = a; gy0 = b2; gx1 = c; gy1 = d; minLsb = a; minRsb = g.advance - c; xMaxExt = c; first = false; }
      gx0 = Math.min(gx0, a); gy0 = Math.min(gy0, b2); gx1 = Math.max(gx1, c); gy1 = Math.max(gy1, d);
      minLsb = Math.min(minLsb, a); minRsb = Math.min(minRsb, g.advance - c); xMaxExt = Math.max(xMaxExt, c);
    }
    const winAscent = Math.max(900, gy1), winDescent = Math.max(150, -gy0);

    // glyf + loca
    const glyf = new Buf(1 << 16), loca = new Buf((N + 1) * 4);
    for (const g of glyphs) {
      loca.u32(glyf.n);
      if (g.components && g.components.length) encodeComposite(g, glyf);
      else if (g.contours && g.contours.length) encodeSimple(g, glyf);
      glyf.pad4();
    }
    loca.u32(glyf.n);

    // hmtx
    const hmtx = new Buf(N * 4);
    for (const g of glyphs) { hmtx.u16(Math.round(g.advance)); hmtx.i16(g.bbox ? g.bbox[0] : 0); }

    const now = Math.floor(Date.now() / 1000) + 2082844800; // 1904-01-01 기준 초
    const head = new Buf(54);
    head.u32(0x00010000); head.u32(0x00010000); head.u32(0); head.u32(0x5F0F3CF5);
    head.u16(0x000B); head.u16(1000);
    head.u32(Math.floor(now / 4294967296)); head.u32(now >>> 0);
    head.u32(Math.floor(now / 4294967296)); head.u32(now >>> 0);
    head.i16(gx0); head.i16(gy0); head.i16(gx1); head.i16(gy1);
    head.u16(0); head.u16(8); head.i16(2); head.i16(1); head.i16(0);

    const ital = f.italicAngle || 0;
    const hhea = new Buf(36);
    hhea.u32(0x00010000); hhea.i16(winAscent); hhea.i16(-winDescent); hhea.i16(0);
    hhea.u16(advMax); hhea.i16(minLsb); hhea.i16(minRsb); hhea.i16(xMaxExt);
    hhea.i16(1000); hhea.i16(Math.round(Math.tan(-ital * Math.PI / 180) * 1000)); hhea.i16(0);
    hhea.i16(0); hhea.i16(0); hhea.i16(0); hhea.i16(0); hhea.i16(0); hhea.u16(N);

    const maxp = new Buf(32);
    maxp.u32(0x00010000); maxp.u16(N); maxp.u16(maxPoints); maxp.u16(maxContours);
    maxp.u16(maxCompPoints); maxp.u16(maxCompContours); maxp.u16(2);
    for (let i = 0; i < 6; i++) maxp.u16(0);
    maxp.u16(maxComp); maxp.u16(maxComp ? 1 : 0);

    const codes = [...f.cmap.keys()].sort((a, b) => a - b);
    const hasCompat = codes.some(c => c >= 0x3131 && c <= 0x318F);
    const hasSyll = codes.some(c => c >= 0xAC00 && c <= 0xD7A3);
    const os2 = new Buf(96);
    os2.u16(4); os2.i16(advCount ? Math.round(advSum / advCount) : 500);
    os2.u16(400); os2.u16(5); os2.u16(0);
    [650, 600, 0, 75, 650, 600, 0, 350, 50, 300].forEach(v => os2.i16(v));
    os2.i16(0);
    for (let i = 0; i < 10; i++) os2.u8(0);
    os2.u32(1); // Basic Latin
    os2.u32((hasCompat ? 1 << 20 : 0) | (hasSyll ? 1 << 24 : 0));
    os2.u32(0); os2.u32(0);
    os2.tag('HHFM');
    os2.u16(0x0040); // REGULAR
    os2.u16(Math.min(codes[0] || 32, 0xFFFF)); os2.u16(Math.min(codes[codes.length - 1] || 32, 0xFFFF));
    os2.i16(880); os2.i16(-120); os2.i16(Math.max(0, winAscent + winDescent - 1000));
    os2.u16(winAscent); os2.u16(winDescent);
    os2.u32((1 | (1 << 19)) >>> 0); os2.u32(0); // Latin 1 + Korean Wansung
    os2.i16(500); os2.i16(700); os2.u16(0); os2.u16(32); os2.u16(0);

    // name
    const family = f.familyName, ps = f.psName;
    const ver = 'Version 1.000';
    const year = new Date().getFullYear();
    const recs = [];
    const add = (lang, id, s) => recs.push({ lang, id, data: utf16be(s) });
    for (const lang of [0x0409, 0x0412]) {
      if (lang === 0x0409) add(lang, 0, `Copyright (c) ${year} the author of ${family}. Made with hangul-handfont.`);
      add(lang, 1, family); add(lang, 2, 'Regular');
      if (lang === 0x0409) add(lang, 3, `${ps};${year}`);
      add(lang, 4, family);
      if (lang === 0x0409) { add(lang, 5, ver); add(lang, 6, ps); }
    }
    recs.sort((a, b) => a.lang - b.lang || a.id - b.id);
    const name = new Buf(512);
    name.u16(0); name.u16(recs.length); name.u16(6 + 12 * recs.length);
    let off = 0;
    for (const r of recs) { name.u16(3); name.u16(1); name.u16(r.lang); name.u16(r.id); name.u16(r.data.length); name.u16(off); off += r.data.length; }
    for (const r of recs) name.bytes(r.data);

    const post = new Buf(32);
    post.u32(0x00030000); post.i32(Math.round(ital * 65536)); post.i16(-100); post.i16(50);
    for (let i = 0; i < 5; i++) post.u32(0);

    const sub = cmapFormat4(f.cmap);
    const cmap = new Buf(20 + sub.length);
    cmap.u16(0); cmap.u16(2);
    cmap.u16(0); cmap.u16(3); cmap.u32(20);
    cmap.u16(3); cmap.u16(1); cmap.u32(20);
    cmap.bytes(sub);

    const tables = {
      'OS/2': os2.out(), cmap: cmap.out(), glyf: glyf.out(), head: head.out(), hhea: hhea.out(),
      hmtx: hmtx.out(), loca: loca.out(), maxp: maxp.out(), name: name.out(), post: post.out(),
    };
    const tags = Object.keys(tables).sort();
    const nt = tags.length, p2 = 1 << Math.floor(Math.log2(nt));
    let total = 12 + 16 * nt;
    for (const t of tags) total += (tables[t].length + 3) & ~3;
    const font = new Buf(total);
    font.u32(0x00010000); font.u16(nt); font.u16(p2 * 16); font.u16(Math.log2(p2)); font.u16(nt * 16 - p2 * 16);
    let offset = 12 + 16 * nt, headOffset = 0;
    for (const t of tags) {
      const data = tables[t];
      font.tag(t); font.u32(checksum(data)); font.u32(offset); font.u32(data.length);
      if (t === 'head') headOffset = offset;
      offset += (data.length + 3) & ~3;
    }
    for (const t of tags) { font.bytes(tables[t]); font.pad4(); }
    const bytes = font.out();
    const adj = (0xB1B0AFBA - checksum(bytes)) >>> 0;
    bytes[headOffset + 8] = adj >>> 24; bytes[headOffset + 9] = (adj >>> 16) & 255;
    bytes[headOffset + 10] = (adj >>> 8) & 255; bytes[headOffset + 11] = adj & 255;
    return bytes;
  }

  Object.assign(HF, { writeTTF });
})(typeof window !== 'undefined' ? window : globalThis);
