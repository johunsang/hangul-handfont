"""python tests/experiment_real.py — 실제 손글씨 사진(칠판) 전·후 비교.

전: 사진 속 손글씨(그대로 오린 것)   후: 그 사진에서 오린 자모 29개로 만든 폰트로 친 글자
결과: docs/experiment/whiteboard-*.png|jpg, docs/experiment/results-real.json
"""
import json
import subprocess
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT, DOC = ROOT / "tests" / "out", ROOT / "docs" / "experiment"
SRC = ROOT / "docs" / "experiment" / "source" / "whiteboard-usag-humphreys-cc-by.jpg"
BOXES = json.loads((ROOT / "tests" / "fixtures" / "whiteboard-boxes.json").read_text(encoding="utf-8"))
UI = r"C:\Windows\Fonts\malgun.ttf"
INK, BLUE, MUTED = (24, 32, 58), (43, 71, 214), (88, 96, 121)


def run(cmd):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    if r.returncode:
        raise SystemExit(f"실패: {cmd}\n{r.stdout}\n{r.stderr}")
    return r.stdout


def norm(mask, n=64):
    """0/1 배열의 잉크를 잘라 n×n 에 비율대로 놓는다"""
    ys, xs = np.nonzero(mask)
    if not len(xs):
        return None
    im = Image.fromarray((mask[ys.min():ys.max() + 1, xs.min():xs.max() + 1] * 255).astype(np.uint8))
    s = n / max(im.size)
    im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.BILINEAR)
    c = Image.new("L", (n, n), 0)
    c.paste(im, ((n - im.width) // 2, (n - im.height) // 2))
    return np.asarray(c) > 110


def font_mask(path, ch):
    f = ImageFont.truetype(str(path), 160)
    m = f.getmask(ch)
    return np.asarray(Image.frombytes("L", m.size, bytes(m))) > 110


def iou(a, b, grow=0):
    """잉크 겹침. grow>0 이면 그만큼(픽셀) 어긋나도 맞은 것으로 본다(손글씨 위치 흔들림 허용)"""
    if grow:
        from PIL import ImageFilter
        A = np.asarray(Image.fromarray(a.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(2 * grow + 1))) > 0
        B = np.asarray(Image.fromarray(b.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(2 * grow + 1))) > 0
        return ((a & B).sum() + (b & A).sum()) / max(1, a.sum() + b.sum())
    return (a & b).sum() / max(1, (a | b).sum())


def trim(img, pad=40):
    """오른쪽·아래 빈 여백을 잘라 README 에서 크게 보이게"""
    from PIL import ImageChops
    bb = ImageChops.difference(img, Image.new(img.mode, img.size, "white")).getbbox()
    return img.crop((0, 0, min(img.width, bb[2] + pad), min(img.height, bb[3] + pad))) if bb else img


def strip(photo, chars, rects, h=86):
    """사진에서 글자들을 오려 같은 높이로 나란히"""
    tiles = []
    for ch in chars:
        c = photo.crop(tuple(rects[ch]))
        s = h / c.height
        tiles.append(c.resize((max(1, round(c.width * s)), h)))
    W = sum(t.width for t in tiles) + 14 * (len(tiles) - 1)
    out = Image.new("RGB", (W, h), "white")
    x = 0
    for t in tiles:
        out.paste(t, (x, 0)); x += t.width + 14
    return out


def main():
    log = run(["node", "tests/real_photo.js"]).strip().splitlines()
    made = OUT / "whiteboard-font.ttf"
    photo = Image.open(SRC).convert("RGB")

    # 1) 입력: 사진 + 상자
    marked = photo.copy()
    d = ImageDraw.Draw(marked)
    lab = ImageFont.truetype(UI, 14)
    for ch, r in BOXES["jamo"].items():
        d.rectangle(r, outline=(0, 170, 90), width=2)
        d.text((r[0] + 2, r[1] - 16 if r[1] > 18 else r[3] + 2), ch, font=lab, fill=(0, 140, 70))
    marked.save(DOC / "whiteboard-boxes.jpg", quality=85)
    Image.open(OUT / "whiteboard-cells.pgm").save(DOC / "whiteboard-cells.png")

    # 2) 전·후 그림
    vowels = list(BOXES["syllables"].keys())               # 아 야 어 … 이
    cons = list("ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ")
    fm = ImageFont.truetype(str(made), 104)
    ui_b, ui = ImageFont.truetype(UI, 34), ImageFont.truetype(UI, 26)
    rows = [
        ("전 · 칠판 사진 그대로 (선생님이 마커로 쓴 글자)", strip(photo, vowels, BOXES["syllables"], 120)),
        ("후 · 손글씨 공방 폰트로 친 같은 글자 (ㅇ은 자음 줄, ㅏ·ㅑ…는 위 글자에서 오린 것)", " ".join(vowels)),
        ("전 · 칠판 사진 그대로 (자음)", strip(photo, cons, BOXES["jamo"], 100)),
        ("후 · 폰트로 친 자음", " ".join(cons)),
        ("칠판에 없던 문장도 이 사람 글씨로", "다람쥐 헌 쳇바퀴에 타고파"),
        ("", "안녕하세요 반갑습니다 고마워요"),
    ]
    W, pad = 2000, 40
    H = pad + 60 + sum(44 + (r[1].height + 16 if isinstance(r[1], Image.Image) else 128) for r in rows) + pad
    img = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(img)
    d.text((pad, pad), "실제 손글씨 사진 → 손글씨 공방 (칠판 사진, CC BY 2.0 USAG-Humphreys)", font=ui_b, fill=INK)
    y = pad + 60
    for title, body in rows:
        if title:
            d.text((pad, y), title, font=ui, fill=MUTED)
        y += 44
        if isinstance(body, Image.Image):
            img.paste(body, (pad, y)); y += body.height + 16
        else:
            d.text((pad, y), body, font=fm, fill=BLUE); y += 128
    trim(img).save(DOC / "whiteboard-compare.png")

    # 3) 수치: 사진 속 음절(아…이) vs 폰트 음절 — 손글씨 공방 / 맑은 고딕
    data = json.loads((OUT / "whiteboard-syllables.json").read_text(encoding="utf-8"))
    n = data["n"]
    res = {"chars": [], "ours": [], "gothic": [], "ours_tol2": [], "gothic_tol2": []}
    for ch, s in data["syl"].items():
        ref = norm(np.array([c == "1" for c in s]).reshape(n, n))
        a, g = norm(font_mask(made, ch)), norm(font_mask(UI, ch))
        res["chars"].append(ch)
        res["ours"].append(round(iou(ref, a), 3)); res["gothic"].append(round(iou(ref, g), 3))
        res["ours_tol2"].append(round(iou(ref, a, 2), 3)); res["gothic_tol2"].append(round(iou(ref, g, 2), 3))
    avg = lambda k: round(sum(res[k]) / len(res[k]), 3)
    summary = {k: float(avg(k)) for k in ["ours", "gothic", "ours_tol2", "gothic_tol2"]}
    for k in ["ours", "gothic", "ours_tol2", "gothic_tol2"]:
        res[k] = [float(v) for v in res[k]]
    print("음절", len(res["chars"]), "개 평균 IoU", summary)
    (DOC / "results-real.json").write_text(json.dumps({"credit": BOXES["credit"], "log": log, "per_char": res, "avg": summary,
                                                       "font_kb": round(made.stat().st_size / 1024)}, ensure_ascii=False, indent=2), encoding="utf-8")


if __name__ == "__main__":
    main()
