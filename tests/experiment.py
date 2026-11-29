"""python tests/experiment.py — 실제 사람 손글씨(공개 손글씨 글꼴) → 종이 사진 → 손글씨 공방 → 비교.

원본: 사람 손글씨를 디지털화한 OFL 글꼴(tests/fixtures/fonts, 저장소에는 넣지 않음)
과정: 원본으로 종이 양식 24칸 채우기 → 비스듬히 찍은 사진처럼 왜곡·그늘·잡음
      → 귀퉁이 '자동 추정'만으로 칸 읽기(사람 손보정 없이) → 2,350자 폰트
결과: docs/experiment/ 에 입력 사진, 읽은 칸, 전·후 비교 그림, results.json
"""
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "tests" / "out"
DOC = ROOT / "docs" / "experiment"
FONTS = ROOT / "tests" / "fixtures" / "fonts"
UI = r"C:\Windows\Fonts\malgun.ttf"

CASES = [
    ("nanum-pen", "나눔손글씨 펜", "NanumPenScript-Regular.ttf"),
    ("gaegu", "Gaegu(개구)", "Gaegu-Regular.ttf"),
    ("hi-melody", "Hi Melody(하이멜로디)", "HiMelody-Regular.ttf"),
]
LINES = ["다람쥐 헌 쳇바퀴에 타고파", "안녕하세요 오늘도 좋은 하루", "닭볶음탕 꽃밭 괜찮아 고마워"]


def run(cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise SystemExit(f"실패: {' '.join(cmd)}\n{r.stdout}\n{r.stderr}")
    return r.stdout


def compare(name, label, orig_font, made_font):
    size, pad, gap = 92, 40, 26
    ui_b, ui = ImageFont.truetype(UI, 34), ImageFont.truetype(UI, 26)
    fo, fm = ImageFont.truetype(str(orig_font), size), ImageFont.truetype(str(made_font), size)
    W = 2000
    H = pad + 60 + 2 * (48 + len(LINES) * (size + gap)) + pad
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    d.text((pad, pad), f"원본 손글씨: {label}", font=ui_b, fill=(24, 32, 58))
    y = pad + 60
    for title, font, color in [("전 · 원본 손글씨 글꼴로 쓴 문장", fo, (60, 60, 60)),
                               ("후 · 손글씨 공방이 사진 속 자모 24개만으로 만든 폰트", fm, (43, 71, 214))]:
        d.text((pad, y), title, font=ui, fill=(88, 96, 121))
        y += 48
        for line in LINES:
            d.text((pad, y), line, font=font, fill=color)
            y += size + gap
    from PIL import ImageChops
    bb = ImageChops.difference(img, Image.new("RGB", img.size, "white")).getbbox()
    img = img.crop((0, 0, min(W, bb[2] + pad), min(H, bb[3] + pad)))  # 빈 여백 자르기
    path = DOC / f"{name}-compare.png"
    img.save(path)
    return path


def glyph_mask(font, ch, n=64):
    """글자 잉크를 잘라 n×n 으로 맞춘 0/1 배열(모양만 비교하려고 크기·위치는 맞춘다)"""
    import numpy as np
    m = font.getmask(ch)
    bb = m.getbbox()
    if not bb:
        return None
    im = Image.frombytes("L", m.size, bytes(m)).crop(bb)
    w, h = im.size
    s = n / max(w, h)
    im = im.resize((max(1, round(w * s)), max(1, round(h * s))), Image.BILINEAR)
    canvas = Image.new("L", (n, n), 0)
    canvas.paste(im, ((n - im.size[0]) // 2, (n - im.size[1]) // 2))
    return np.asarray(canvas) > 110


def similarity(orig_path, test_path, chars):
    """글자마다 잉크 겹침(IoU) 평균. 1=똑같음"""
    fo, ft = ImageFont.truetype(str(orig_path), 160), ImageFont.truetype(str(test_path), 160)
    scores = []
    for ch in chars:
        a, b = glyph_mask(fo, ch), glyph_mask(ft, ch)
        if a is None or b is None:
            continue
        scores.append((a & b).sum() / max(1, (a | b).sum()))
    return round(sum(scores) / len(scores), 3), len(scores)


def main():
    DOC.mkdir(parents=True, exist_ok=True)
    run(["node", "tests/photo_test.js", "dump"])
    results = []
    for name, label, fontfile in CASES:
        font = FONTS / fontfile
        if not font.exists():
            print("없음:", font)
            continue
        run([sys.executable, "tests/make_photo.py", str(font), name])
        log = run(["node", "tests/photo_test.js", name, "auto"])
        print(f"== {label}\n{log}")
        made = OUT / f"{name}-font.ttf"
        # 입력 사진(작게)·읽은 칸을 문서 폴더로
        ph = Image.open(OUT / f"{name}.jpg")
        ph.thumbnail((620, 800))
        ph.save(DOC / f"{name}-input.jpg", quality=80)
        Image.open(OUT / f"{name}-cells.pgm").save(DOC / f"{name}-cells.png")
        compare(name, label, font, made)
        chars = sorted(set("".join(LINES).replace(" ", "")))
        ours, n = similarity(font, made, chars)
        gothic, _ = similarity(font, UI, chars)
        print(f"   모양 겹침(IoU) {n}자 평균 — 손글씨 공방: {ours} · 맑은 고딕(비교용): {gothic}")
        results.append({"name": name, "label": label, "log": log.strip().splitlines(),
                        "font_kb": round(made.stat().st_size / 1024), "iou_ours": ours, "iou_gothic": gothic, "iou_chars": n})
    (DOC / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
