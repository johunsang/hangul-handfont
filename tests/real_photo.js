// node tests/real_photo.js — 실제 손글씨 사진(칠판) → 글자마다 상자 → 폰트.
// 입력: tests/out/whiteboard.ppm (experiment_real.py 가 JPEG 을 바꿔 둠), tests/fixtures/whiteboard-boxes.json
// 출력: tests/out/whiteboard-font.ttf, whiteboard-cells.pgm, whiteboard-syllables.json(사진 속 음절 비트맵)
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

for (const f of ['hangul', 'trace', 'ttf', 'builder', 'photo']) require(path.join(__dirname, '..', 'js', f + '.js'));
const HF = globalThis.HF;
const OUT = path.join(__dirname, 'out');

function readPPM(file) {
  const buf = fs.readFileSync(file);
  let pos = 0;
  const fields = [];
  while (fields.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    let s = '';
    while (!/\s/.test(String.fromCharCode(buf[pos]))) s += String.fromCharCode(buf[pos++]);
    fields.push(s);
  }
  pos++;
  const W = +fields[1], H = +fields[2], rgb = buf.subarray(pos);
  const rgba = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { rgba[i * 4] = rgb[i * 3]; rgba[i * 4 + 1] = rgb[i * 3 + 1]; rgba[i * 4 + 2] = rgb[i * 3 + 2]; rgba[i * 4 + 3] = 255; }
  return { W, H, rgba };
}

(async () => {
  const boxes = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'whiteboard-boxes.json'), 'utf8'));
  const { W, H, rgba } = readPPM(path.join(OUT, 'whiteboard.ppm'));
  const gray = HF.toGray(rgba, W, H, true); // 빨간 번호 표시는 빼고
  const drawings = {}, sheet = [], miss = [];
  for (const [key, rect] of Object.entries(boxes.jamo)) {
    const r = HF.extractRegion(gray, W, H, rect);
    sheet.push([key, r.bits]);
    if (r.bits) drawings[key] = { img: HF.packBits(r.bits, r.n, r.n) };
    else miss.push(key);
  }
  console.log(`자모 ${Object.keys(boxes.jamo).length}개 중 ${Object.keys(drawings).length}개 읽음` + (miss.length ? ` · 못 읽음: ${miss.join(' ')}` : ''));
  // 칸 그림 한 장(6열)
  const n = HF.CELL_N, cols = 6, rows = Math.ceil(sheet.length / cols), img = Buffer.alloc(cols * n * rows * n, 255);
  sheet.forEach(([, bits], i) => {
    const ox = (i % cols) * n, oy = Math.floor(i / cols) * n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (bits && bits[y * n + x]) img[(oy + y) * cols * n + ox + x] = 0;
  });
  fs.writeFileSync(path.join(OUT, 'whiteboard-cells.pgm'), Buffer.concat([Buffer.from(`P5\n${cols * n} ${rows * n}\n255\n`), img]));
  // 사진 속 음절(아·야…) 비트맵 — 결과 폰트와 모양 비교용
  const syl = {};
  for (const [ch, rect] of Object.entries(boxes.syllables)) {
    const r = HF.extractRegion(gray, W, H, rect);
    if (r.bits) syl[ch] = Array.from(r.bits).join('');
  }
  fs.writeFileSync(path.join(OUT, 'whiteboard-syllables.json'), JSON.stringify({ n, syl }));

  const proj = HF.sanitizeProject({ drawings });
  assert.strictEqual(Object.keys(proj.drawings).length, Object.keys(drawings).length, '읽은 비트맵이 모두 검사를 통과해야 함');
  const res = await HF.buildFont({ drawings: proj.drawings, chars: HF.charList('ks'), name: '칠판손글씨', pen: 50 });
  fs.writeFileSync(path.join(OUT, 'whiteboard-font.ttf'), res.bytes);
  console.log(`칠판 폰트: ${res.chars}자 · ${(res.bytes.length / 1024).toFixed(0)} KB`);
})().catch(e => { console.error(e); process.exitCode = 1; });
