// node tests/photo_test.js dump   → tests/out/template.json (양식 자리, make_photo.py 가 읽음)
// node tests/photo_test.js        → tests/out/photo.pgm 을 읽어 칸을 오리고 폰트를 만든다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

for (const f of ['hangul', 'trace', 'ttf', 'builder', 'photo']) require(path.join(__dirname, '..', 'js', f + '.js'));
const HF = globalThis.HF;
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

function readPGM(file) {
  const buf = fs.readFileSync(file);
  // P5\n<w> <h>\n<max>\n<data>
  let pos = 0, fields = [];
  while (fields.length < 4) {
    while (/\s/.test(String.fromCharCode(buf[pos]))) pos++;
    let s = '';
    while (!/\s/.test(String.fromCharCode(buf[pos]))) s += String.fromCharCode(buf[pos++]);
    fields.push(s);
  }
  pos++;
  return { W: +fields[1], H: +fields[2], gray: buf.subarray(pos) };
}

(async () => {
  if (process.argv[2] === 'dump') {
    fs.writeFileSync(path.join(OUT, 'template.json'), JSON.stringify({ T: HF.TEMPLATE, cells: HF.templateCells() }));
    console.log('template.json 저장');
    return;
  }
  const NAME = process.argv[2] || 'photo';
  const { W, H, gray } = readPGM(path.join(OUT, NAME + '.pgm'));
  const truth = JSON.parse(fs.readFileSync(path.join(OUT, NAME + '-quad.json'), 'utf8'));

  const guess = HF.guessQuad(gray, W, H);
  const err = Math.max(...guess.map((p, i) => Math.hypot(p[0] - truth[i][0], p[1] - truth[i][1])));
  console.log(`귀퉁이 자동 추정 오차 최대 ${err.toFixed(1)}px (사진 ${W}×${H})`);

  for (const [label, quad] of [['정답 귀퉁이', truth], ['자동 추정 귀퉁이', guess]]) {
    const cells = HF.extractCells(gray, W, H, quad);
    const got = cells.filter(c => c.bits);
    console.log(`${label}: 24칸 중 ${got.length}칸 읽음` + (got.length < 24 ? ` · 빈 칸 ${cells.filter(c => !c.bits).map(c => c.key).join(' ')}` : ''));
    if (label === (process.argv[3] === 'auto' ? '자동 추정 귀퉁이' : '정답 귀퉁이')) {
      assert.strictEqual(got.length, 24, label + '로 24칸을 모두 읽어야 함');
      // 칸 그림을 한 장으로 모아 눈으로 확인(PGM)
      const n = HF.CELL_N, cols = 6, rows = 4, sheet = Buffer.alloc(cols * n * rows * n, 255);
      cells.forEach((c, i) => {
        const ox = (i % cols) * n, oy = Math.floor(i / cols) * n;
        for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (c.bits && c.bits[y * n + x]) sheet[(oy + y) * cols * n + ox + x] = 0;
      });
      fs.writeFileSync(path.join(OUT, NAME + '-cells.pgm'), Buffer.concat([Buffer.from(`P5\n${cols * n} ${rows * n}\n255\n`), sheet]));
      const drawings = {};
      for (const c of cells) drawings[c.key] = { img: HF.packBits(c.bits, n, n) };
      const proj = HF.sanitizeProject({ drawings });
      assert.strictEqual(Object.keys(proj.drawings).length, 24, '비트맵 24개가 검사를 통과해야 함');
      const res = await HF.buildFont({ drawings: proj.drawings, chars: HF.charList('ks'), name: '사진손글씨 ' + NAME });
      fs.writeFileSync(path.join(OUT, NAME + '-font.ttf'), res.bytes);
      console.log(`사진 폰트: ${res.chars}자 · ${(res.bytes.length / 1024).toFixed(0)} KB`);
      assert.strictEqual(res.chars, 2350 + 51 + 2);
    }
  }
})().catch(e => { console.error(e); process.exitCode = 1; });
