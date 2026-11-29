/*
 * hangul.js — 한글 자모 데이터와 글자 짜임(레이아웃).
 * 브라우저(window.HF)와 Node(globalThis.HF) 양쪽에서 돈다.
 *
 * D1. 자모 조합 방식: 사용자는 기본 자모 24개만 그리고, 쌍자음·겹받침·겹모음은
 *     홑자모를 붙여 만든다. 이유: "누구나 쉽게" — 그릴 양을 최소로.
 *     비용: 쌍자음·겹모음 모양이 손으로 쓴 것보다 덜 자연스럽다.
 *     탈출구: 쌍자음 5개는 직접 그리면 그 그림을 쓴다(DRAWABLE_OVERRIDES).
 * D2. 벌식(위치별 변형): 같은 자모라도 모음 모양(세로/가로/섞임)·모음 폭·받침 유무에
 *     따라 칸(slot)이 달라진다. 칸마다 획을 다시 그려(굵기 유지) 부품 글리프로 만든다.
 */
(function (root) {
  'use strict';
  const HF = root.HF = root.HF || {};

  const CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  const JUNG = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'];
  const JONG = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  // 그리기 칸 묶음. kind 'jamo' = 테두리 상자에 맞춰 늘림, 'free' = 그린 위치 그대로(기준선 있음)
  const GROUPS = [
    { id: 'cons', title: '기본 자음', required: true, kind: 'jamo', keys: [...'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ'] },
    { id: 'vowel', title: '기본 모음', required: true, kind: 'jamo', keys: [...'ㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ'] },
    { id: 'double', title: '쌍자음 (선택)', required: false, kind: 'jamo', keys: [...'ㄲㄸㅃㅆㅉ'],
      hint: '안 그리면 홑자음 두 개를 붙여 만들어요' },
    { id: 'digit', title: '숫자 (선택)', required: false, kind: 'free', keys: [...'0123456789'] },
    { id: 'punct', title: '문장부호 (선택)', required: false, kind: 'free', keys: [...'.,!?~()-\'":♥'] },
    { id: 'upper', title: '영문 대문자 (선택)', required: false, kind: 'free', keys: [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'] },
    { id: 'lower', title: '영문 소문자 (선택)', required: false, kind: 'free', keys: [...'abcdefghijklmnopqrstuvwxyz'] },
  ];
  const ALL_KEYS = GROUPS.flatMap(g => g.keys);
  const REQUIRED_KEYS = GROUPS.filter(g => g.required).flatMap(g => g.keys);
  const KEY_KIND = Object.fromEntries(GROUPS.flatMap(g => g.keys.map(k => [k, g.kind])));

  // 홑자음 두 개로 만드는 자음(쌍자음·겹받침)
  const CONS_SPLIT = {
    'ㄲ': ['ㄱ', 'ㄱ'], 'ㄸ': ['ㄷ', 'ㄷ'], 'ㅃ': ['ㅂ', 'ㅂ'], 'ㅆ': ['ㅅ', 'ㅅ'], 'ㅉ': ['ㅈ', 'ㅈ'],
    'ㄳ': ['ㄱ', 'ㅅ'], 'ㄵ': ['ㄴ', 'ㅈ'], 'ㄶ': ['ㄴ', 'ㅎ'], 'ㄺ': ['ㄹ', 'ㄱ'], 'ㄻ': ['ㄹ', 'ㅁ'],
    'ㄼ': ['ㄹ', 'ㅂ'], 'ㄽ': ['ㄹ', 'ㅅ'], 'ㄾ': ['ㄹ', 'ㅌ'], 'ㄿ': ['ㄹ', 'ㅍ'], 'ㅀ': ['ㄹ', 'ㅎ'], 'ㅄ': ['ㅂ', 'ㅅ'],
  };
  // 세로 겹모음: 왼쪽 모음 + ㅣ
  const VOWEL_PAIR = { 'ㅐ': ['ㅏ', 'ㅣ'], 'ㅒ': ['ㅑ', 'ㅣ'], 'ㅔ': ['ㅓ', 'ㅣ'], 'ㅖ': ['ㅕ', 'ㅣ'] };
  // 섞임 모음: 가로 모음 + 세로 모음
  const VOWEL_MIXED = {
    'ㅘ': ['ㅗ', 'ㅏ'], 'ㅙ': ['ㅗ', 'ㅐ'], 'ㅚ': ['ㅗ', 'ㅣ'], 'ㅝ': ['ㅜ', 'ㅓ'],
    'ㅞ': ['ㅜ', 'ㅔ'], 'ㅟ': ['ㅜ', 'ㅣ'], 'ㅢ': ['ㅡ', 'ㅣ'],
  };
  const V_SET = new Set([...'ㅏㅐㅑㅒㅓㅔㅕㅖㅣ']);
  const H_SET = new Set([...'ㅗㅛㅜㅠㅡ']);

  function vowelClass(j) { return V_SET.has(j) ? 'V' : H_SET.has(j) ? 'H' : 'M'; }
  function widthGroup(v) { return v === 'ㅣ' ? 'thin' : VOWEL_PAIR[v] ? 'wide' : 'normal'; }

  // 칸 좌표: [u0, v0, u1, v1], 네모 칸 안의 비율(왼쪽 위 0,0 → 오른쪽 아래 1,1)
  const SLOTS = {
    V0: {
      cho: { normal: [0.03, 0.10, 0.56, 0.90], wide: [0.02, 0.12, 0.48, 0.88], thin: [0.05, 0.08, 0.64, 0.92] },
      jung: { normal: [0.56, 0.00, 0.96, 1.00], wide: [0.48, 0.00, 0.98, 1.00], thin: [0.66, 0.00, 0.92, 1.00] },
    },
    V1: {
      cho: { normal: [0.03, 0.02, 0.56, 0.54], wide: [0.02, 0.03, 0.48, 0.54], thin: [0.05, 0.02, 0.64, 0.54] },
      jung: { normal: [0.56, 0.00, 0.96, 0.62], wide: [0.48, 0.00, 0.98, 0.62], thin: [0.66, 0.00, 0.92, 0.62] },
      jong: [0.12, 0.64, 0.88, 1.00],
    },
    H0: { cho: [0.14, 0.00, 0.86, 0.52], jung: [0.00, 0.50, 1.00, 0.96] },
    H1: { cho: [0.18, 0.00, 0.82, 0.36], jung: [0.02, 0.34, 0.98, 0.64], jong: [0.14, 0.66, 0.86, 1.00] },
    M0: {
      cho: [0.03, 0.00, 0.58, 0.50], h: [0.00, 0.48, 0.70, 0.94],
      v: { normal: [0.62, 0.00, 0.97, 1.00], wide: [0.55, 0.00, 0.98, 1.00], thin: [0.70, 0.00, 0.94, 1.00] },
    },
    M1: {
      cho: [0.03, 0.00, 0.58, 0.34], h: [0.00, 0.32, 0.70, 0.64],
      v: { normal: [0.62, 0.00, 0.97, 0.64], wide: [0.55, 0.00, 0.98, 0.64], thin: [0.70, 0.00, 0.94, 0.64] },
      jong: [0.12, 0.66, 0.88, 1.00],
    },
  };
  // 낱자(호환 자모 ㄱ, ㅏ …) 칸
  const COMPAT_SLOTS = {
    cons: [0.12, 0.06, 0.88, 0.94],
    V: { normal: [0.30, 0.00, 0.70, 1.00], wide: [0.22, 0.00, 0.78, 1.00], thin: [0.40, 0.00, 0.60, 1.00] },
    H: [0.04, 0.25, 0.96, 0.75],
    Mh: [0.02, 0.40, 0.66, 0.88], Mv: [0.60, 0.00, 0.96, 1.00],
  };

  // 가로·세로 늘림 비율 한도(자음은 모양을 덜 망가뜨리게, 모음은 길게 늘어나도 되게)
  const MAX_RATIO = { c: 1.45, v: 2.5 };

  // 그림 있음: 획 배열이거나, 종이 사진에서 오려 낸 비트맵({img})
  function has(d, k) {
    const v = d && d[k];
    if (!v) return false;
    return Array.isArray(v) ? v.length > 0 : !!(v.img && v.img.b64);
  }

  function splitH(rect, leftShare) {
    const [u0, v0, u1, v1] = rect, w = u1 - u0;
    return [[u0, v0, u0 + w * leftShare, v1], [u1 - w * leftShare, v0, u1, v1]];
  }

  // 자음 하나(쌍자음·겹받침 포함)를 칸에 놓을 조각 목록. 못 만들면 null.
  function consPieces(letter, rect, d) {
    if (has(d, letter)) return [{ key: letter, rect, maxR: MAX_RATIO.c }];
    const sp = CONS_SPLIT[letter];
    if (!sp || !has(d, sp[0]) || !has(d, sp[1])) return null;
    const [l, r] = splitH(rect, 0.54);
    return [{ key: sp[0], rect: l, maxR: MAX_RATIO.c }, { key: sp[1], rect: r, maxR: MAX_RATIO.c }];
  }

  function vertVowelPieces(letter, rect, d) {
    const pair = VOWEL_PAIR[letter];
    if (pair) {
      if (!has(d, pair[0]) || !has(d, 'ㅣ')) return null;
      const [u0, v0, u1, v1] = rect, w = u1 - u0;
      return [
        { key: pair[0], rect: [u0, v0, u0 + w * 0.66, v1], maxR: MAX_RATIO.v },
        { key: 'ㅣ', rect: [u0 + w * 0.62, v0, u1, v1], maxR: MAX_RATIO.v },
      ];
    }
    return has(d, letter) ? [{ key: letter, rect, maxR: MAX_RATIO.v }] : null;
  }

  function horizVowelPieces(letter, rect, d) {
    return has(d, letter) ? [{ key: letter, rect, maxR: MAX_RATIO.v }] : null;
  }

  function mixedVowelPieces(letter, hRect, vRect, d) {
    const [h, v] = VOWEL_MIXED[letter];
    const a = horizVowelPieces(h, hRect, d), b = vertVowelPieces(v, vRect, d);
    return a && b ? a.concat(b) : null;
  }

  function decompose(code) {
    const s = code - 0xAC00;
    return { cho: CHO[(s / 588) | 0], jung: JUNG[((s % 588) / 28) | 0], jong: JONG[s % 28] };
  }

  /**
   * 완성형 글자 하나를 부품 목록으로. 부품 key 가 같으면 글리프를 함께 쓴다.
   * @returns {{key:string, pieces:object[]}[] | null} 필요한 자모가 없으면 null
   */
  function syllableParts(code, d) {
    if (code < 0xAC00 || code > 0xD7A3) return null;
    const { cho, jung, jong } = decompose(code);
    const f = jong ? 1 : 0;
    const vc = vowelClass(jung);
    const wg = vc === 'V' ? widthGroup(jung) : vc === 'M' ? widthGroup(VOWEL_MIXED[jung][1]) : '-';
    const L = SLOTS[vc + f];
    const parts = [];
    const choRect = vc === 'H' ? L.cho : (vc === 'V' ? L.cho[wg] : L.cho);
    parts.push({ key: `c|${cho}|${vc}${f}|${wg}`, pieces: consPieces(cho, choRect, d) });
    let vp;
    if (vc === 'V') vp = vertVowelPieces(jung, L.jung[wg], d);
    else if (vc === 'H') vp = horizVowelPieces(jung, L.jung, d);
    else vp = mixedVowelPieces(jung, L.h, L.v[wg], d);
    parts.push({ key: `v|${jung}|${f}`, pieces: vp });
    if (jong) parts.push({ key: `j|${jong}|${vc}`, pieces: consPieces(jong, L.jong, d) });
    return parts.every(p => p.pieces) ? parts : null;
  }

  // 호환 자모 U+3131–U+3163 (ㄱ … ㅣ 낱자)
  const COMPAT_FIRST = 0x3131, COMPAT_LAST = 0x3163;
  function compatParts(code, d) {
    if (code < COMPAT_FIRST || code > COMPAT_LAST) return null;
    const ch = String.fromCodePoint(code);
    let pieces;
    if (code <= 0x314E) pieces = consPieces(ch, COMPAT_SLOTS.cons, d);
    else {
      const vc = vowelClass(ch);
      if (vc === 'V') pieces = vertVowelPieces(ch, COMPAT_SLOTS.V[widthGroup(ch)], d);
      else if (vc === 'H') pieces = horizVowelPieces(ch, COMPAT_SLOTS.H, d);
      else pieces = mixedVowelPieces(ch, COMPAT_SLOTS.Mh, COMPAT_SLOTS.Mv, d);
    }
    return pieces ? [{ key: `k|${ch}`, pieces }] : null;
  }

  // 자주 쓰는 한글 2,350자(KS X 1001). EUC-KR 바이트 B0A1–C8FE 를 풀어 얻는다.
  function ksHangul() {
    try {
      const bytes = [];
      for (let a = 0xB0; a <= 0xC8; a++) for (let b = 0xA1; b <= 0xFE; b++) bytes.push(a, b);
      const s = new TextDecoder('euc-kr').decode(new Uint8Array(bytes));
      const cps = [...s].map(c => c.codePointAt(0)).filter(c => c >= 0xAC00 && c <= 0xD7A3);
      if (cps.length === 2350) return cps;
    } catch (e) { /* 아래로 */ }
    return null; // 해독기가 없는 환경 → 부르는 쪽에서 전체 범위로
  }
  function allHangul() {
    const out = [];
    for (let c = 0xAC00; c <= 0xD7A3; c++) out.push(c);
    return out;
  }

  Object.assign(HF, {
    CHO, JUNG, JONG, GROUPS, ALL_KEYS, REQUIRED_KEYS, KEY_KIND, CONS_SPLIT, VOWEL_PAIR, VOWEL_MIXED,
    COMPAT_FIRST, COMPAT_LAST, decompose, hasDrawing: has, syllableParts, compatParts, vowelClass, ksHangul, allHangul,
  });
})(typeof window !== 'undefined' ? window : globalThis);
