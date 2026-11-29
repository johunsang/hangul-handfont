/*
 * app.js — 화면: 그리기 칸, 글자 목록, 미리보기, 내려받기.
 * 폰트 로직은 builder.js 에 있고 여기서는 부르기만 한다.
 */
(function () {
  'use strict';
  const HF = window.HF;
  const STORE_KEY = 'hangul-handfont:v1';
  const DEFAULT_TEXT = '다람쥐 헌 쳇바퀴에 타고파\n안녕하세요! 오늘도 좋은 하루 ♥\nㅋㅋㅋ 012';
  const ORDER = HF.ALL_KEYS;
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

  const st = { drawings: {}, sample: new Set(), settings: HF.defaultSettings(), current: ORDER[0], text: DEFAULT_TEXT };
  const $ = id => document.getElementById(id);
  const el = {
    pad: $('pad'), padLabel: $('padLabel'), padHint: $('padHint'), groups: $('groups'),
    meterFill: $('meterFill'), meterText: $('meterText'), banner: $('sampleBanner'),
    preview: $('previewText'), previewNote: $('previewNote'),
    pen: $('pen'), slant: $('slant'), wobble: $('wobble'), penOut: $('penOut'), slantOut: $('slantOut'), wobbleOut: $('wobbleOut'),
    smooth: $('smooth'), smoothOut: $('smoothOut'), spacing: $('spacing'), spacingOut: $('spacingOut'),
    fontName: $('fontName'), rangeKs: $('rangeKs'), rangeAll: $('rangeAll'),
    buildBtn: $('buildBtn'), progress: $('buildProgress'), fill: $('buildFill'),
    result: $('buildResult'), download: $('downloadLink'), info: $('buildInfo'), buildNote: $('buildNote'),
  };
  const padCtx = el.pad.getContext('2d');

  // ---------- 저장 (이 브라우저에만) ----------
  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        v: 1, drawings: st.drawings, sample: [...st.sample], settings: st.settings, text: st.text,
      }));
    } catch (e) { /* 저장 못 해도 화면은 그대로 동작 */ }
  }
  function restore() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return false;
      const obj = JSON.parse(raw);
      applyProject(HF.sanitizeProject(obj));
      if (typeof obj.text === 'string') st.text = obj.text.slice(0, 2000);
      return Object.keys(st.drawings).length > 0;
    } catch (e) { return false; }
  }
  function applyProject(p) {
    st.drawings = p.drawings; st.sample = new Set(p.sample); st.settings = p.settings;
  }
  function loadSample() {
    const d = HF.sampleDrawings(7);
    for (const k of Object.keys(d)) {
      if (!has(k) || st.sample.has(k)) { st.drawings[k] = d[k]; st.sample.add(k); }
    }
  }
  const has = k => HF.hasDrawing(st.drawings, k);
  const isImg = k => has(k) && !Array.isArray(st.drawings[k]);

  // 사진 비트맵 → 색 입힌 작은 캔버스(같은 그림·색이면 다시 씀)
  const imgCanvasCache = new Map();
  function imgCanvas(drawing, color) {
    // 비트맵 전체의 해시로 구분(끝부분만 보면 아래가 빈 칸들끼리 겹친다)
    const id = HF._builder.hashStr(drawing.img.b64) + ':' + drawing.img.b64.length + ':' + color;
    let cv = imgCanvasCache.get(id);
    if (cv) return cv;
    const im = HF.decodeImg(drawing.img);
    cv = document.createElement('canvas'); cv.width = im.w; cv.height = im.h;
    const ctx = cv.getContext('2d');
    ctx.fillStyle = color; ctx.fillRect(0, 0, 1, 1);
    const rgb = ctx.getImageData(0, 0, 1, 1).data;
    const data = ctx.createImageData(im.w, im.h);
    for (let i = 0; i < im.bits.length; i++) {
      if (!im.bits[i]) continue;
      data.data[i * 4] = rgb[0]; data.data[i * 4 + 1] = rgb[1]; data.data[i * 4 + 2] = rgb[2]; data.data[i * 4 + 3] = 255;
    }
    ctx.putImageData(data, 0, 0);
    if (imgCanvasCache.size > 120) imgCanvasCache.clear();
    imgCanvasCache.set(id, cv);
    return cv;
  }
  function drawDrawing(ctx, key, S, w, color, live) {
    const d = st.drawings[key];
    if (!d) return;
    ctx.strokeStyle = color; ctx.fillStyle = color;
    if (!Array.isArray(d)) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(imgCanvas(d, color), 0, 0, S, S);
      return;
    }
    const amt = st.settings.smooth / 100;
    drawStrokes(ctx, d.map(s => (s === live ? s : HF.smoothStroke(s, amt))), S, w);
  }

  // ---------- 색 ----------
  function colors() {
    const cs = getComputedStyle(document.documentElement);
    const v = n => cs.getPropertyValue(n).trim();
    return { ink: v('--ink'), sample: v('--sample'), grid: v('--grid'), ghost: v('--ghost'), accent: v('--accent') };
  }

  // ---------- 획 그리기 ----------
  function drawStrokes(ctx, strokes, S, w) {
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (s.length === 1) {
        ctx.beginPath(); ctx.arc(s[0][0] * S, s[0][1] * S, (w * (s[0][2] || 1)) / 2, 0, Math.PI * 2); ctx.fill();
        continue;
      }
      for (let i = 1; i < s.length; i++) {
        const a = s[i - 1], b = s[i];
        ctx.lineWidth = w * ((a[2] || 1) + (b[2] || 1)) / 2;
        ctx.beginPath(); ctx.moveTo(a[0] * S, a[1] * S); ctx.lineTo(b[0] * S, b[1] * S); ctx.stroke();
      }
    }
  }

  function drawPad() {
    const S = el.pad.width;
    if (!S) return;
    const c = colors(), ctx = padCtx, key = st.current, free = HF.KEY_KIND[key] === 'free';
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.strokeStyle = c.grid; ctx.globalAlpha = 0.55; ctx.lineWidth = Math.max(1, S / 360);
    ctx.setLineDash([S / 70, S / 70]);
    ctx.beginPath(); ctx.moveTo(S / 2, 0); ctx.lineTo(S / 2, S); ctx.moveTo(0, S / 2); ctx.lineTo(S, S / 2); ctx.stroke();
    ctx.setLineDash([]);
    if (free) {
      ctx.globalAlpha = 0.9; ctx.lineWidth = Math.max(1.5, S / 220);
      ctx.beginPath(); ctx.moveTo(0, S * 0.88); ctx.lineTo(S, S * 0.88); ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = c.ghost; ctx.textAlign = 'center';
    const face = '"IBM Plex Sans KR", "Malgun Gothic", sans-serif';
    if (free) { ctx.font = `500 ${S * 0.72}px ${face}`; ctx.textBaseline = 'alphabetic'; ctx.fillText(key, S / 2, S * 0.88); }
    else { ctx.font = `500 ${S * 0.8}px ${face}`; ctx.textBaseline = 'middle'; ctx.fillText(key, S / 2, S * 0.53); }
    const ink = st.sample.has(key) ? c.sample : c.ink;
    drawDrawing(ctx, key, S, S * 0.05 * (st.settings.pen / 58), ink, cur);
  }

  function sizePad() {
    const r = el.pad.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const px = Math.round(r.width * dpr);
    if (px > 0 && el.pad.width !== px) { el.pad.width = px; el.pad.height = px; }
    drawPad();
  }

  // ---------- 입력 ----------
  let cur = null;
  function ptOf(e) {
    const r = el.pad.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    const p = e.pointerType === 'pen' && e.pressure > 0 ? Math.min(1.6, Math.max(0.4, 0.4 + e.pressure * 1.2)) : 1;
    return [+x.toFixed(4), +y.toFixed(4), +p.toFixed(2)];
  }
  el.pad.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { el.pad.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
    const key = st.current;
    if (st.sample.has(key) || isImg(key)) { delete st.drawings[key]; st.sample.delete(key); }
    if (!st.drawings[key]) st.drawings[key] = [];
    if (st.drawings[key].length >= HF.LIMITS.strokesPerKey) return;
    cur = [ptOf(e)];
    st.drawings[key].push(cur);
    drawPad();
  });
  el.pad.addEventListener('pointermove', e => {
    if (!cur) return;
    const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [e];
    for (const ev of (evs.length ? evs : [e])) {
      const p = ptOf(ev), l = cur[cur.length - 1];
      const dx = p[0] - l[0], dy = p[1] - l[1];
      if (dx * dx + dy * dy < 0.0035 * 0.0035) continue;
      p[0] = +(l[0] * 0.3 + p[0] * 0.7).toFixed(4); // 약한 손떨림 거르기
      p[1] = +(l[1] * 0.3 + p[1] * 0.7).toFixed(4);
      if (cur.length < HF.LIMITS.pointsPerStroke) cur.push(p);
    }
    drawPad();
  });
  function endStroke() {
    if (!cur) return;
    cur = null;
    changed(st.current);
  }
  el.pad.addEventListener('pointerup', endStroke);
  el.pad.addEventListener('pointercancel', endStroke);
  el.pad.addEventListener('lostpointercapture', endStroke);

  function changed(key) {
    persist(); drawThumb(key); updateMeter(); drawPad(); schedulePreview();
  }

  // ---------- 글자 목록 ----------
  const tiles = {};
  function buildGroups() {
    el.groups.textContent = '';
    for (const g of HF.GROUPS) {
      const sec = document.createElement('section');
      sec.className = 'group';
      const h = document.createElement('h3');
      h.textContent = g.title + (g.required ? ' (필수)' : '');
      if (g.hint) { const s = document.createElement('small'); s.textContent = g.hint; h.appendChild(s); }
      const box = document.createElement('div');
      box.className = 'tiles';
      for (const k of g.keys) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'tile'; b.dataset.key = k;
        b.setAttribute('aria-label', `${k} 그리기`);
        const cv = document.createElement('canvas'); cv.width = 96; cv.height = 96;
        const lab = document.createElement('span'); lab.className = 'lab'; lab.textContent = k;
        b.append(cv, lab);
        b.addEventListener('click', () => select(k));
        box.appendChild(b);
        tiles[k] = { b, cv };
      }
      sec.append(h, box);
      el.groups.appendChild(sec);
    }
  }
  function drawThumb(k) {
    const t = tiles[k];
    if (!t) return;
    const ctx = t.cv.getContext('2d'), S = t.cv.width, c = colors();
    ctx.clearRect(0, 0, S, S);
    const drawn = has(k);
    t.b.classList.toggle('empty', !drawn);
    t.b.classList.toggle('mine', drawn && !st.sample.has(k));
    t.b.setAttribute('aria-label', `${k} 그리기${drawn ? (st.sample.has(k) ? ' (예시)' : ' (그림 있음)') : ''}`);
    if (!drawn) return;
    const ink = st.sample.has(k) ? c.sample : c.ink;
    ctx.save(); ctx.translate(S * 0.1, S * 0.1); ctx.scale(0.8, 0.8);
    drawDrawing(ctx, k, S, S * 0.07, ink, null);
    ctx.restore();
  }

  function select(k) {
    st.current = k;
    for (const [key, t] of Object.entries(tiles)) t.b.classList.toggle('active', key === k);
    el.padLabel.textContent = k;
    el.padHint.textContent = HF.KEY_KIND[k] === 'free'
      ? '아래 진한 기준선에 맞춰 써요. 그린 위치와 크기 그대로 들어가요.'
      : '칸을 가득 채우게 크게 그려요. 크기와 자리는 글자마다 알아서 맞춰져요.';
    drawPad();
    const t = tiles[k];
    if (t && t.b.scrollIntoView) t.b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function step(dir) {
    const i = ORDER.indexOf(st.current);
    select(ORDER[(i + dir + ORDER.length) % ORDER.length]);
  }

  function updateMeter() {
    const ready = HF.REQUIRED_KEYS.filter(has).length;
    const mine = HF.REQUIRED_KEYS.filter(k => has(k) && !st.sample.has(k)).length;
    const total = HF.REQUIRED_KEYS.length;
    el.meterFill.style.width = (mine / total * 100) + '%';
    el.meterText.textContent = `필수 ${total}자 중 내 글씨 ${mine}자` + (ready > mine ? ` · 예시 ${ready - mine}자` : '');
    el.banner.hidden = st.sample.size === 0;
    const ok = ready === total;
    if (!building) el.buildBtn.disabled = !ok;
    el.buildNote.textContent = ok ? '' : `필수 자모 ${total - ready}자를 더 그리면 만들 수 있어요.`;
  }

  // ---------- 미리보기 ----------
  let pvTimer = 0, pvSeq = 0, pvFace = null;
  function schedulePreview() { clearTimeout(pvTimer); pvTimer = setTimeout(runPreview, 280); }
  async function useFont(bytes, seq) {
    const fam = 'hf-preview-' + seq;
    const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const face = new FontFace(fam, buf);
    await face.load();
    if (seq !== pvSeq) return false;
    document.fonts.add(face);
    if (pvFace) document.fonts.delete(pvFace);
    pvFace = face;
    el.preview.style.fontFamily = `"${fam}", "IBM Plex Sans KR", sans-serif`;
    return true;
  }
  async function runPreview() {
    const seq = ++pvSeq;
    const text = el.preview.value.slice(0, 2000);
    const cps = [...new Set([...text].map(ch => ch.codePointAt(0)))];
    const missing = cps.filter(c => c >= 0xAC00 && c <= 0xD7A3 && !HF.canMake(c, st.drawings)).length;
    try {
      const res = await HF.buildFont({ drawings: st.drawings, chars: cps, ...st.settings });
      if (seq !== pvSeq) return;
      await useFont(res.bytes, seq);
      el.previewNote.textContent = missing
        ? `아직 안 그린 자모가 든 글자 ${missing}자는 기본 글꼴로 보여요.`
        : '그림을 고치면 미리보기도 바로 바뀌어요.';
    } catch (e) {
      console.error(e);
      el.previewNote.textContent = '미리보기를 만들지 못했어요. 새로 고침 후 다시 해 보세요. (' + e.message + ')';
    }
  }

  // ---------- 설정 ----------
  function showSettings() {
    const s = st.settings;
    el.pen.value = s.pen; el.slant.value = s.slant; el.wobble.value = s.wobble; el.smooth.value = s.smooth;
    el.penOut.textContent = s.pen; el.slantOut.textContent = s.slant + '°'; el.wobbleOut.textContent = s.wobble;
    el.smoothOut.textContent = s.smooth; el.spacing.value = s.spacing; el.spacingOut.textContent = s.spacing;
    el.fontName.value = s.name;
    (s.range === 'all' ? el.rangeAll : el.rangeKs).checked = true;
  }
  function setSetting(patch) {
    st.settings = HF.sanitizeProject({ settings: Object.assign({}, st.settings, patch) }).settings;
    showSettings(); persist();
  }
  el.pen.addEventListener('input', () => { setSetting({ pen: +el.pen.value }); drawPad(); schedulePreview(); });
  el.slant.addEventListener('input', () => { setSetting({ slant: +el.slant.value }); schedulePreview(); });
  el.wobble.addEventListener('input', () => { setSetting({ wobble: +el.wobble.value }); schedulePreview(); });
  el.spacing.addEventListener('input', () => { setSetting({ spacing: +el.spacing.value }); schedulePreview(); });
  el.smooth.addEventListener('input', () => {
    setSetting({ smooth: +el.smooth.value }); drawPad(); for (const k of ORDER) drawThumb(k); schedulePreview();
  });
  el.fontName.addEventListener('change', () => setSetting({ name: el.fontName.value }));
  el.rangeKs.addEventListener('change', () => setSetting({ range: 'ks' }));
  el.rangeAll.addEventListener('change', () => setSetting({ range: 'all' }));
  el.preview.addEventListener('input', () => { st.text = el.preview.value.slice(0, 2000); persist(); schedulePreview(); });

  // ---------- 폰트 만들기 ----------
  let building = false, lastUrl = '';
  el.buildBtn.addEventListener('click', async () => {
    if (building) return;
    building = true; el.buildBtn.disabled = true;
    el.progress.hidden = false; el.fill.style.width = '0%'; el.result.hidden = true; el.buildNote.textContent = '';
    setSetting({ name: el.fontName.value });
    const t0 = performance.now();
    try {
      const chars = HF.charList(st.settings.range);
      const res = await HF.buildFont({ drawings: st.drawings, chars, ...st.settings },
        f => { el.fill.style.width = (f * 100).toFixed(1) + '%'; });
      const blob = new Blob([res.bytes], { type: 'font/ttf' });
      if (lastUrl) URL.revokeObjectURL(lastUrl);
      lastUrl = URL.createObjectURL(blob);
      el.download.href = lastUrl;
      el.download.download = st.settings.name.replace(/\s+/g, '-') + '.ttf';
      el.download.textContent = `내려받기 · ${st.settings.name}.ttf`;
      const sec = ((performance.now() - t0) / 1000).toFixed(1);
      el.info.textContent = `${res.chars.toLocaleString('ko-KR')}자 · ${(res.bytes.length / 1024).toFixed(0)} KB · ${sec}초 걸림`;
      el.result.hidden = false;
      await useFont(res.bytes, ++pvSeq);
    } catch (e) {
      console.error(e);
      el.buildNote.textContent = '폰트를 만들지 못했어요: ' + e.message;
    } finally {
      building = false; el.progress.hidden = true; updateMeter();
    }
  });

  // ---------- 버튼들 ----------
  $('prevBtn').addEventListener('click', () => step(-1));
  $('nextBtn').addEventListener('click', () => step(1));
  $('undoBtn').addEventListener('click', undo);
  $('clearBtn').addEventListener('click', () => {
    const k = st.current;
    delete st.drawings[k]; st.sample.delete(k); changed(k);
  });
  function undo() {
    const k = st.current;
    if (!has(k)) return;
    if (st.sample.has(k) || isImg(k)) { delete st.drawings[k]; st.sample.delete(k); }
    else { st.drawings[k].pop(); if (!st.drawings[k].length) delete st.drawings[k]; }
    changed(k);
  }
  function refreshAll() {
    for (const k of ORDER) drawThumb(k);
    showSettings(); updateMeter(); drawPad(); schedulePreview();
  }
  $('startMine').addEventListener('click', () => {
    for (const k of st.sample) delete st.drawings[k];
    st.sample.clear(); persist(); refreshAll(); select(HF.REQUIRED_KEYS[0]);
  });
  $('sampleBtn').addEventListener('click', () => { loadSample(); persist(); refreshAll(); });
  $('resetBtn').addEventListener('click', () => {
    if (!window.confirm('그린 글씨를 모두 지울까요? 되돌릴 수 없어요. 먼저 ‘그림 백업’을 받아 두면 안전해요.')) return;
    st.drawings = {}; st.sample.clear(); persist(); refreshAll(); select(HF.REQUIRED_KEYS[0]);
  });
  $('exportBtn').addEventListener('click', () => {
    const data = JSON.stringify({ app: 'hangul-handfont', v: 1, drawings: st.drawings, sample: [...st.sample], settings: st.settings });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = `${st.settings.name.replace(/\s+/g, '-')}-그림백업.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });
  $('importInput').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) { el.buildNote.textContent = '백업 파일이 너무 커요(5MB 넘음).'; return; }
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const p = HF.sanitizeProject(JSON.parse(fr.result));
        if (!Object.keys(p.drawings).length) throw new Error('그림이 없어요');
        applyProject(p); persist(); refreshAll();
        el.buildNote.textContent = `백업에서 ${Object.keys(p.drawings).length}자를 불러왔어요.`;
      } catch (err) {
        el.buildNote.textContent = '이 파일은 손글씨 공방 백업이 아니에요. (' + err.message + ')';
      }
    };
    fr.readAsText(file);
  });

  document.addEventListener('keydown', e => {
    const tag = (e.target && e.target.tagName) || '';
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    else if (e.key === 'ArrowRight') step(1);
    else if (e.key === 'ArrowLeft') step(-1);
  });

  // ---------- 종이 사진 ----------
  const ph = { gray: null, rgba: null, W: 0, H: 0, img: null, quad: null, drag: -1, scale: 1, mode: 'tpl', boxes: {}, rect: null };
  const BOX_KEYS = HF.REQUIRED_KEYS.concat(HF.GROUPS.find(g => g.id === 'double').keys);
  const boxKey = $('boxKey'), dropRed = $('dropRed');
  for (const k of BOX_KEYS) { const o = document.createElement('option'); o.value = k; o.textContent = k; boxKey.appendChild(o); }
  const photoCv = $('photoCanvas'), photoCtx = photoCv.getContext('2d');
  const MAX_PHOTO_SIDE = 2000;

  $('templateBtn').addEventListener('click', () => {
    const cv = HF.drawTemplate(document.createElement('canvas'));
    cv.toBlob(blob => {
      if (!blob) return;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = '손글씨공방-종이양식.png';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, 'image/png');
  });

  $('photoInput').addEventListener('change', e => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\//.test(file.type) || file.size > 40 * 1024 * 1024) { $('photoNote').textContent = '사진 파일(40MB 이하)을 골라 주세요.'; return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const W = Math.max(1, Math.round(img.naturalWidth * k)), H = Math.max(1, Math.round(img.naturalHeight * k));
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      const ctx = cv.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, W, H);
      const rgba = ctx.getImageData(0, 0, W, H).data;
      const gray = HF.toGray(rgba, W, H, dropRed.checked);
      URL.revokeObjectURL(url);
      Object.assign(ph, { gray, rgba, W, H, img: cv, quad: HF.guessQuad(gray, W, H), boxes: {}, rect: null });
      $('photoWork').hidden = false;
      $('cellSheet').textContent = '';
      setPhotoMode(ph.mode);
      drawPhoto();
      $('photoWork').scrollIntoView({ block: 'nearest' });
    };
    img.onerror = () => { URL.revokeObjectURL(url); $('photoNote').textContent = '이 사진을 열지 못했어요. JPG나 PNG로 다시 올려 주세요.'; };
    img.src = url;
  });

  function drawPhoto() {
    if (!ph.img) return;
    const box = photoCv.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = Math.max(200, box.width);
    const s = cssW / ph.W;
    ph.scale = s;
    photoCv.width = Math.round(cssW * dpr); photoCv.height = Math.round(ph.H * s * dpr);
    photoCv.style.height = (ph.H * s) + 'px';
    const ctx = photoCtx;
    ctx.setTransform(dpr * s, 0, 0, dpr * s, 0, 0);
    ctx.drawImage(ph.img, 0, 0);
    const c = colors();
    if (ph.mode === 'box') {
      ctx.lineWidth = 2 / s; ctx.font = `${14 / s}px sans-serif`; ctx.textBaseline = 'bottom';
      const all = Object.entries(ph.boxes).concat(ph.rect ? [[boxKey.value, ph.rect]] : []);
      for (const [k, r] of all) {
        ctx.strokeStyle = r === ph.rect ? c.accent : '#12a05a'; ctx.fillStyle = ctx.strokeStyle;
        ctx.strokeRect(Math.min(r[0], r[2]), Math.min(r[1], r[3]), Math.abs(r[2] - r[0]), Math.abs(r[3] - r[1]));
        ctx.fillText(k, Math.min(r[0], r[2]), Math.min(r[1], r[3]) - 1 / s);
      }
      return;
    }
    const map = HF.homography(ph.quad);
    ctx.lineWidth = 2 / s; ctx.strokeStyle = c.accent;
    for (const cell of HF.templateCells()) {
      const [u0, v0, u1, v1] = cell.box;
      ctx.beginPath();
      [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].forEach(([u, v], i) => { const [x, y] = map(u, v); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.closePath(); ctx.stroke();
    }
    ctx.lineWidth = 3 / s;
    ctx.beginPath(); ph.quad.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath(); ctx.stroke();
    for (const [x, y] of ph.quad) {
      ctx.beginPath(); ctx.arc(x, y, 16 / s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(43,71,214,0.25)'; ctx.fill(); ctx.stroke();
    }
  }
  function photoPt(e) {
    const r = photoCv.getBoundingClientRect();
    return [(e.clientX - r.left) / ph.scale, (e.clientY - r.top) / ph.scale];
  }
  photoCv.addEventListener('pointerdown', e => {
    if (!ph.img) return;
    const p = photoPt(e);
    if (ph.mode === 'box') {
      e.preventDefault(); ph.rect = [p[0], p[1], p[0], p[1]];
      try { photoCv.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      return;
    }
    let best = -1, bd = (36 / ph.scale) ** 2;
    ph.quad.forEach((q, i) => { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < bd) { bd = d; best = i; } });
    if (best < 0) return;
    e.preventDefault(); ph.drag = best;
    try { photoCv.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
  });
  photoCv.addEventListener('pointermove', e => {
    if (ph.mode === 'box' && ph.rect) {
      const p = photoPt(e);
      ph.rect[2] = Math.min(ph.W, Math.max(0, p[0])); ph.rect[3] = Math.min(ph.H, Math.max(0, p[1]));
      drawPhoto(); return;
    }
    if (ph.drag < 0) return;
    const p = photoPt(e);
    ph.quad[ph.drag] = [Math.min(ph.W, Math.max(0, p[0])), Math.min(ph.H, Math.max(0, p[1]))];
    drawPhoto();
  });
  const endDrag = () => {
    ph.drag = -1;
    if (ph.mode !== 'box' || !ph.rect) return;
    const r = ph.rect; ph.rect = null;
    if (Math.abs(r[2] - r[0]) < 6 || Math.abs(r[3] - r[1]) < 6) { drawPhoto(); return; }
    const k = boxKey.value;
    ph.boxes[k] = r.map(Math.round);
    const ok = takeBox(k);
    showBoxSheet();
    $('photoNote').textContent = ok ? `${k}를 가져왔어요.` : `${k} 상자에서 글씨를 못 찾았어요. 글자를 조금 넉넉히 감싸 보세요.`;
    if (ok) {
      const next = BOX_KEYS.find(x => !ph.boxes[x]);
      if (next) boxKey.value = next;
    }
    drawPhoto();
  };
  function takeBox(k) {
    const res = HF.extractRegion(ph.gray, ph.W, ph.H, ph.boxes[k]);
    if (!res.bits) { delete ph.boxes[k]; return false; }
    st.drawings[k] = { img: HF.packBits(res.bits, res.n, res.n) };
    st.sample.delete(k);
    persist(); refreshAll();
    return true;
  }
  function showBoxSheet() {
    const sheet = $('cellSheet'), c = colors();
    sheet.textContent = '';
    for (const k of BOX_KEYS) {
      const fig = document.createElement('figure');
      const cv = document.createElement('canvas'); cv.width = 56; cv.height = 56;
      const cap = document.createElement('figcaption'); cap.textContent = k;
      fig.append(cv, cap);
      if (ph.boxes[k] && isImg(k)) cv.getContext('2d').drawImage(imgCanvas(st.drawings[k], c.ink), 0, 0, 56, 56);
      else fig.classList.add('miss');
      sheet.appendChild(fig);
    }
  }
  function setPhotoMode(mode) {
    ph.mode = mode;
    const box = mode === 'box';
    $('boxTools').hidden = !box;
    $('photoApply').hidden = box;
    $('pmodeBox').checked = box; $('pmodeTpl').checked = !box;
    $('photoNote').textContent = box
      ? '글자를 하나 고르고, 사진에서 그 글자를 끌어 상자로 감싸요.'
      : '동그라미를 끌어 검은 네모 가운데에 맞춰요. 파란 칸이 글자 칸과 겹치면 돼요.';
    if (box) showBoxSheet(); else $('cellSheet').textContent = '';
    drawPhoto();
  }
  $('pmodeTpl').addEventListener('change', () => setPhotoMode('tpl'));
  $('pmodeBox').addEventListener('change', () => setPhotoMode('box'));
  dropRed.addEventListener('change', () => {
    if (!ph.rgba) return;
    ph.gray = HF.toGray(ph.rgba, ph.W, ph.H, dropRed.checked);
    if (ph.mode === 'box') { for (const k of Object.keys(ph.boxes)) takeBox(k); showBoxSheet(); }
  });
  photoCv.addEventListener('pointerup', endDrag);
  photoCv.addEventListener('pointercancel', endDrag);

  $('photoApply').addEventListener('click', () => {
    if (!ph.gray) return;
    const cells = HF.extractCells(ph.gray, ph.W, ph.H, ph.quad);
    const sheet = $('cellSheet');
    sheet.textContent = '';
    const c = colors(), got = [], miss = [];
    for (const cell of cells) {
      const fig = document.createElement('figure');
      const cv = document.createElement('canvas'); cv.width = 56; cv.height = 56;
      const cap = document.createElement('figcaption'); cap.textContent = cell.key;
      fig.append(cv, cap);
      if (cell.bits) {
        st.drawings[cell.key] = { img: HF.packBits(cell.bits, cell.n, cell.n) };
        st.sample.delete(cell.key);
        cv.getContext('2d').drawImage(imgCanvas(st.drawings[cell.key], c.ink), 0, 0, 56, 56);
        got.push(cell.key);
      } else { fig.classList.add('miss'); miss.push(cell.key); }
      sheet.appendChild(fig);
    }
    persist(); refreshAll();
    $('photoNote').textContent = `24칸 중 ${got.length}칸을 가져왔어요.` +
      (miss.length ? ` 비어 보이는 칸: ${miss.join(' ')} — 귀퉁이를 다시 맞추거나 화면에서 그려 채워요.` : ' 아래 미리보기에서 확인해 보세요.');
  });
  window.addEventListener('resize', () => { if (ph.img) drawPhoto(); });

  // ---------- 시작 ----------
  buildGroups();
  const hadOwn = restore();
  if (!hadOwn) loadSample();
  el.preview.value = st.text;
  showSettings();
  for (const k of ORDER) drawThumb(k);
  select(HF.REQUIRED_KEYS.find(k => !has(k) || st.sample.has(k)) || HF.REQUIRED_KEYS[0]);
  updateMeter();
  if (window.ResizeObserver) new ResizeObserver(sizePad).observe(el.pad);
  window.addEventListener('resize', sizePad);
  sizePad();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { drawPad(); });
  const mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { for (const k of ORDER) drawThumb(k); drawPad(); });
  runPreview();

  // 시험용 손잡이(콘솔에서 상태 확인)
  window.__hf = { st, runPreview, select, ph, drawPhoto, setPhotoMode, takeBox, showBoxSheet };
})();
