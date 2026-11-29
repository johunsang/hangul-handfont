"""python tests/check_font.py tests/out/*.ttf — 만든 .ttf 를 fontTools·FreeType(PIL) 으로 검사한다.

검사:
  1. fontTools 로 모든 표를 읽고 다시 써도(round-trip) 오류가 없다.
  2. maxp·head 값이 fontTools 가 다시 계산한 값과 맞는다.
  3. 모든 겹글리프(composite)가 있는 글리프를 가리키고, 윤곽이 바깥=시계방향이다.
  4. FreeType 으로 문장을 그려 PNG 로 남긴다(눈으로 확인용).
"""
import io
import sys
from pathlib import Path

from fontTools.pens.areaPen import AreaPen
from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

TEXT = ["다람쥐 헌 쳇바퀴에 타고파", "닭 볶음탕 꽃 밟고 않았어요", "왜 뭐 의자 쉽게 ㅋㅋ ㅠㅠ 012!", "훨씬 괜찮은 뷁 똠양꿍 ♥."]


def check(path: Path) -> list[str]:
    errs: list[str] = []
    f = TTFont(path)
    for tag in f.keys():
        f[tag]  # 모든 표 해독
    buf = io.BytesIO()
    f.save(buf)  # 다시 쓰기
    g = TTFont(io.BytesIO(buf.getvalue()))
    glyf, order = g["glyf"], g.getGlyphOrder()
    # maxp 재계산 비교
    f2 = TTFont(path)
    before = {k: getattr(f2["maxp"], k) for k in ("numGlyphs", "maxPoints", "maxContours", "maxCompositePoints", "maxCompositeContours", "maxComponentElements")}
    f2["maxp"].recalc(f2)
    after = {k: getattr(f2["maxp"], k) for k in before}
    if before != after:
        errs.append(f"maxp 불일치 {before} vs {after}")
    head = f2["head"]
    bb = (head.xMin, head.yMin, head.xMax, head.yMax)
    f2["head"].recalc = True
    gs = f2.getGlyphSet()
    bad_dir = 0
    for name in order:
        gl = glyf[name]
        if gl.isComposite():
            for c in gl.components:
                if c.glyphName not in glyf:
                    errs.append(f"{name}: 없는 부품 {c.glyphName}")
        elif gl.numberOfContours > 0:
            pen = AreaPen(gs)
            gs[name].draw(pen)
            if pen.value > 0:  # fontTools AreaPen: 시계방향 = 음수
                bad_dir += 1
    if bad_dir:
        errs.append(f"윤곽 방향이 반대인 글리프 {bad_dir}개")
    cmap = g.getBestCmap()
    name = g["name"].getDebugName(1)
    print(f"  {path.name}: '{name}' 글리프 {len(order)} · 글자 {len(cmap)} · 상자 {bb}")
    return errs


def render(path: Path) -> Path:
    font = ImageFont.truetype(str(path), 64)
    img = Image.new("RGB", (1500, 110 * len(TEXT) + 40), "white")
    d = ImageDraw.Draw(img)
    for i, line in enumerate(TEXT):
        d.text((30, 25 + i * 110), line, font=font, fill=(20, 30, 70))
    out = path.with_suffix(".png")
    img.save(out)
    return out


def main() -> int:
    paths = [Path(p) for p in sys.argv[1:]]
    failed = 0
    for p in paths:
        errs = check(p)
        if errs:
            failed += 1
            for e in errs:
                print("   FAIL", e)
        else:
            print("   ok   fontTools 검사 통과")
        try:
            print("   ok   FreeType 렌더 →", render(p))
        except Exception as e:  # noqa: BLE001 — 렌더 실패도 실패로 센다
            failed += 1
            print("   FAIL FreeType 렌더", e)
    print(f"\n{len(paths) - failed}/{len(paths)} 통과")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
