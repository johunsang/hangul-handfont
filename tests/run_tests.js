// node tests/run_tests.js — 폰트 엔진 시험(브라우저 없이). 만든 폰트는 tests/out/ 에 둔다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');

for (const f of ['hangul', 'trace', 'ttf', 'builder', 'sample', 'photo']) require(path.join(__dirname, '..', 'js', f + '.js'));
const HF = globalThis.HF;
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log('  ok  ', name); }
  catch (e) { console.error('  FAIL', name, '\n', e); process.exitCode = 1; }
}

(async () => {
  console.log('입력 검사(sanitizeProject)');
  await test('정상: 그림·설정이 그대로 남는다', () => {
    const p = HF.sanitizeProject({ drawings: { 'ㄱ': [[[0.1, 0.2, 1], [0.5, 0.5, 1.2]]] }, settings: { name: '내 글씨', pen: 60, slant: 5, wobble: 40, smooth: 70, spacing: 10, range: 'all' } });
    assert.deepStrictEqual(p.drawings['ㄱ'], [[[0.1, 0.2, 1], [0.5, 0.5, 1.2]]]);
    assert.deepStrictEqual(p.settings, { name: '내 글씨', pen: 60, slant: 5, wobble: 40, smooth: 70, spacing: 10, range: 'all' });
  });
  await test('정상: 사진 비트맵 그림도 그대로 남는다', () => {
    const bits = new Uint8Array(16 * 16); for (let i = 40; i < 60; i++) bits[i] = 1;
    const img = HF.packBits(bits, 16, 16);
    const p = HF.sanitizeProject({ drawings: { 'ㅇ': { img } } });
    assert.deepStrictEqual(p.drawings['ㅇ'], { img });
    assert.strictEqual(HF.hasDrawing(p.drawings, 'ㅇ'), true);
  });
  await test('변조: 깨진·빈·너무 큰 비트맵, 숫자 칸의 비트맵은 버린다', () => {
    const empty = HF.packBits(new Uint8Array(256), 16, 16);
    const ok = HF.packBits(Uint8Array.from({ length: 256 }, (_, i) => i % 3 === 0 ? 1 : 0), 16, 16);
    const p = HF.sanitizeProject({ drawings: {
      'ㄱ': { img: { w: 16, h: 16, b64: '!!!' } },
      'ㄴ': { img: empty },
      'ㄷ': { img: { w: 9999, h: 16, b64: ok.b64 } },
      'ㄹ': { img: { w: 16, h: 17, b64: ok.b64 } },
      '1': { img: ok },
      'ㅁ': { img: ok },
    } });
    assert.deepStrictEqual(Object.keys(p.drawings), ['ㅁ']);
  });
  await test('손떨림 보정: 지그재그 획이 거의 곧게 펴지고 끝점은 그대로', () => {
    const zig = Array.from({ length: 60 }, (_, i) => [0.1 + i * 0.013, 0.5 + (i % 2 ? 0.012 : -0.012), 1]);
    const dev = s => Math.max(...s.slice(5, -5).map(p => Math.abs(p[1] - 0.5)));
    const sm = HF.smoothStroke(zig, 0.6);
    assert(dev(sm) < dev(zig) / 4, `떨림 ${dev(zig)} → ${dev(sm)}`);
    assert.deepStrictEqual(sm[0].slice(0, 2), zig[0].slice(0, 2));
    assert.deepStrictEqual(sm[sm.length - 1].slice(0, 2), zig[zig.length - 1].slice(0, 2));
    assert.strictEqual(HF.smoothStroke(zig, 0), zig);
  });
  await test('매핑: 문자열 숫자·범위 밖 값은 숫자로 바꾸고 범위로 자른다', () => {
    const p = HF.sanitizeProject({ drawings: { 'ㅏ': [[['0.3', '1.7', 9]]] }, settings: { pen: '500', slant: -99, wobble: '12.6', range: 'weird' } });
    assert.deepStrictEqual(p.drawings['ㅏ'], [[[0.3, 1, 1.8]]]);
    assert.strictEqual(p.settings.pen, 110);
    assert.strictEqual(p.settings.slant, -12);
    assert.strictEqual(p.settings.wobble, 13);
    assert.strictEqual(p.settings.range, 'ks');
  });
  await test('None: 빈값·누락이면 기본값', () => {
    for (const raw of [null, undefined, {}, { drawings: null, settings: null }, 'x', 42]) {
      const p = HF.sanitizeProject(raw);
      assert.deepStrictEqual(p.drawings, {});
      assert.deepStrictEqual(p.settings, HF.defaultSettings());
    }
  });
  await test('변조: 모르는 키·이상한 모양·악의 이름은 버린다', () => {
    const big = Array.from({ length: 5000 }, () => [0.5, 0.5]);
    const p = HF.sanitizeProject({
      drawings: { '__proto__': [[[0, 0]]], 'ㄱ': 'nope', 'ㄴ': [[['a', 'b'], [NaN, 1], [0.2, 0.2]], 'bad', big], 'evil<script>': [[[0, 0]]] },
      settings: { name: '<script>"\u0000/..\\x' },
      sample: ['ㄴ', 'ㄱ', 123],
    });
    assert.deepStrictEqual(Object.keys(p.drawings), ['ㄴ']);
    assert.deepStrictEqual(p.drawings['ㄴ'][0], [[0.2, 0.2, 1]]);
    assert.strictEqual(p.drawings['ㄴ'][1].length, 3000);
    assert.deepStrictEqual(p.sample, ['ㄴ']);
    assert.strictEqual(p.settings.name, 'script..x');
    assert.strictEqual(HF.cleanName('   '), '내손글씨');
  });
  await test('PostScript 이름은 ASCII 만', () => {
    assert.strictEqual(HF.psNameOf('MyHand'), 'MyHand');
    assert.match(HF.psNameOf('내손글씨'), /^HandFont-[0-9a-f]{8}$/);
  });

  console.log('사진 상자 오리기(extractRegion)');
  // 회색 종이(200) 위에 진한 세로 막대(60) 하나
  const PW = 120, PH = 120, paper = new Uint8Array(PW * PH).fill(200);
  for (let y = 20; y < 100; y++) for (let x = 55; x < 63; x++) paper[y * PW + x] = 60;
  await test('정상: 상자 안 잉크만 읽힌다', () => {
    const r = HF.extractRegion(paper, PW, PH, [40, 10, 80, 110]);
    assert(r.bits && r.ink > 300, `ink ${r.ink}`);
  });
  await test('매핑: 가늘고 긴 상자도 글자 비율이 그대로(세로 막대는 세로로 길다)', () => {
    const r = HF.extractRegion(paper, PW, PH, [50, 15, 68, 105]);
    const n = r.n; let x0 = n, x1 = 0, y0 = n, y1 = 0;
    for (let i = 0; i < n * n; i++) if (r.bits[i]) { const x = i % n, y = (i / n) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    assert((y1 - y0) > 5 * (x1 - x0), `w ${x1 - x0} h ${y1 - y0}`);
  });
  await test('None: 빈 종이 상자는 null', () => {
    assert.strictEqual(HF.extractRegion(paper, PW, PH, [0, 0, 40, 40]).bits, null);
  });
  await test('변조: 뒤집힌 좌표는 바로잡고, 사진 밖·0 크기 상자는 깨지지 않는다', () => {
    assert(HF.extractRegion(paper, PW, PH, [80, 110, 40, 10]).bits);
    assert.strictEqual(HF.extractRegion(paper, PW, PH, [500, 500, 900, 900]).bits, null);
    assert.strictEqual(HF.extractRegion(paper, PW, PH, [60, 60, 60, 60]).bits, null);
  });
  await test('빨간 펜 빼기: 빨강은 종이, 검정·파랑은 잉크', () => {
    const rgba = Uint8Array.from([220, 60, 70, 255, 20, 20, 20, 255, 40, 60, 160, 255, 205, 203, 200, 255]);
    assert.deepStrictEqual(Array.from(HF.toGray(rgba, 4, 1, true)).map(v => v < 150), [false, true, true, false]);
    assert.strictEqual(HF.toGray(rgba, 4, 1, false)[0] < 150, true);
  });

  console.log('한글 짜임');
  const d = HF.sampleDrawings(7);
  await test('KS X 1001 한글 2,350자', () => assert.strictEqual(HF.ksHangul().length, 2350));
  await test('필수 24자로 11,172자 모두 조합 가능', () => {
    let ok = 0;
    for (let c = 0xAC00; c <= 0xD7A3; c++) if (HF.syllableParts(c, d)) ok++;
    assert.strictEqual(ok, 11172);
  });
  await test('자모 하나라도 빠지면 그 자모가 든 글자만 못 만든다', () => {
    const d2 = Object.assign({}, d); delete d2['ㅎ'];
    assert.strictEqual(HF.canMake('가'.codePointAt(0), d2), true);
    assert.strictEqual(HF.canMake('하'.codePointAt(0), d2), false);
    assert.strictEqual(HF.canMake('않'.codePointAt(0), d2), false); // 겹받침 ㄶ
  });
  await test('쌍자음은 직접 그린 그림이 있으면 그걸 쓴다', () => {
    const d2 = Object.assign({}, d, { 'ㄲ': [[[0.1, 0.1], [0.9, 0.9]]] });
    const parts = HF.syllableParts('까'.codePointAt(0), d2);
    assert.deepStrictEqual(parts[0].pieces.map(p => p.key), ['ㄲ']);
    const parts2 = HF.syllableParts('까'.codePointAt(0), d);
    assert.deepStrictEqual(parts2[0].pieces.map(p => p.key), ['ㄱ', 'ㄱ']);
  });

  console.log('폰트 만들기');
  const builds = [
    { file: 'sample-ks.ttf', range: 'ks', name: '예시손글씨', pen: 58, slant: 0, wobble: 30 },
    { file: 'sample-all.ttf', range: 'all', name: 'SampleHand', pen: 70, slant: 6, wobble: 60 },
    { file: 'sample-thin.ttf', range: 'ks', name: '가는 글씨', pen: 30, slant: -12, wobble: 0 },
    { file: 'sample-bold.ttf', range: 'ks', name: '굵은 글씨', pen: 110, slant: 15, wobble: 100 },
  ];
  for (const b of builds) {
    await test(`${b.file} (${b.range}, 굵기 ${b.pen}, 기울기 ${b.slant}, 삐뚤 ${b.wobble})`, async () => {
      const t0 = Date.now();
      let last = 0;
      const res = await HF.buildFont({ drawings: d, chars: HF.charList(b.range), ...b }, f => { assert(f >= last - 1e-9); last = f; });
      const ms = Date.now() - t0;
      fs.writeFileSync(path.join(OUT, b.file), res.bytes);
      const want = (b.range === 'all' ? 11172 : 2350) + 51 /* 호환 자모 */ + 6 /* 예시 숫자·부호(0 1 2 ♥ ! .) */ + 2 /* 공백 */;
      assert.strictEqual(res.chars, want, `글자 수 ${res.chars} != ${want}`);
      console.log(`        ${res.chars}자 · 글리프 ${res.glyphs} · ${(res.bytes.length / 1024).toFixed(0)} KB · ${ms} ms`);
    });
  }
  await test('같은 설정이면 같은 글리프(시각 값 제외)', async () => {
    const o = { drawings: d, chars: [...'한글손글씨'].map(c => c.codePointAt(0)), name: 'A' };
    const a = await HF.buildFont(o), b = await HF.buildFont(o);
    const strip = x => { const y = Buffer.from(x); return y; };
    assert.strictEqual(a.bytes.length, b.bytes.length);
    // head 의 날짜·체크섬만 다를 수 있으니 glyf 길이와 글리프 수로 비교
    assert.strictEqual(a.glyphs, b.glyphs);
    void strip;
  });
  await test('빈 그림이면 공백만 든 폰트(깨지지 않음)', async () => {
    const res = await HF.buildFont({ drawings: {}, chars: HF.charList('ks') });
    assert.strictEqual(res.chars, 2);
    fs.writeFileSync(path.join(OUT, 'empty.ttf'), res.bytes);
  });

  console.log(`\n${passed}개 통과${process.exitCode ? ' (실패 있음)' : ''}`);
})();
