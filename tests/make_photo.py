"""python tests/make_photo.py — 시험용 '종이 사진'을 만든다.

양식(js/photo.js 와 같은 자리)에 글자를 쓰고 → 비스듬히 찍은 것처럼 원근 왜곡 →
그늘·잡음·JPEG 손실을 얹는다. 결과: tests/out/photo.jpg, photo.pgm, photo-quad.json(정답 귀퉁이)
"""
import json
import random
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).parent / "out"
layout = json.loads((OUT / "template.json").read_text(encoding="utf-8"))
T = layout["T"]
FONT = sys.argv[1] if len(sys.argv) > 1 else r"C:\Windows\Fonts\malgun.ttf"
NAME = sys.argv[2] if len(sys.argv) > 2 else "photo"


def page() -> Image.Image:
    img = Image.new("L", (T["W"], T["H"]), 255)
    d = ImageDraw.Draw(img)
    d.rectangle([T["fx"] - 5, T["fy"] - 5, T["fx"] + T["fw"] + 5, T["fy"] + T["fh"] + 5], outline=0, width=10)
    for x, y in [(0, 0), (1, 0), (1, 1), (0, 1)]:
        cx, cy = T["fx"] + x * T["fw"], T["fy"] + y * T["fh"]
        d.rectangle([cx - 15, cy - 15, cx + 15, cy + 15], fill=0)
    rnd = random.Random(3)
    for c in layout["cells"]:
        u0, v0, u1, v1 = c["box"]
        x0, y0 = T["fx"] + u0 * T["fw"], T["fy"] + v0 * T["fh"]
        x1, y1 = T["fx"] + u1 * T["fw"], T["fy"] + v1 * T["fh"]
        d.rectangle([x0, y0, x1, y1], outline=196, width=2)
        # 글자의 실제 잉크 상자를 칸의 60~78% 크기로 맞춰 가운데에 쓴다(사람이 칸에 쓰듯)
        target = (x1 - x0) * rnd.uniform(0.6, 0.78)
        def ink(font):  # getbbox 는 글자 폭(여백 포함)이라 실제 잉크 상자는 마스크로 잰다
            l0, t0, _, _ = font.getbbox(c["key"])
            mx0, my0, mx1, my1 = font.getmask(c["key"]).getbbox()
            return l0 + mx0, t0 + my0, l0 + mx1, t0 + my1
        f = ImageFont.truetype(FONT, 200)
        l, t, r, b = ink(f)
        f = ImageFont.truetype(FONT, max(10, int(200 * target / max(r - l, b - t, 1))))
        l, t, r, b = ink(f)
        cx = (x0 + x1) / 2 + rnd.uniform(-8, 8)
        cy = (y0 + y1) / 2 + rnd.uniform(-8, 8)
        d.text((cx - (l + r) / 2, cy - (t + b) / 2), c["key"], font=f, fill=rnd.randint(10, 45))
    return img


def coeffs(src, dst):
    """PIL PERSPECTIVE 계수: 출력 점 dst → 입력 점 src"""
    A, b = [], []
    for (x, y), (u, v) in zip(dst, src):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); b.append(v)
    return np.linalg.solve(np.array(A, float), np.array(b, float)).tolist()


def main():
    pg = page()
    W, H = 1500, 1900
    # 종이 네 귀퉁이가 사진에서 놓일 곳(비스듬히, 위가 좁게)
    corners = [(190, 120), (1330, 170), (1420, 1800), (70, 1760)]
    src = [(0, 0), (T["W"], 0), (T["W"], T["H"]), (0, T["H"])]
    c = coeffs(src, corners)
    warped = pg.transform((W, H), Image.PERSPECTIVE, c, Image.BICUBIC, fillcolor=255)
    mask = Image.new("L", pg.size, 255).transform((W, H), Image.PERSPECTIVE, c, Image.BILINEAR, fillcolor=0)
    table = Image.new("L", (W, H), 205)  # 밝은 책상(종이가 사진을 꽉 채운 경우를 흉내)
    photo = Image.composite(warped, table, mask)
    # 그늘(왼쪽 위 밝고 오른쪽 아래 어둡게) + 잡음 + 살짝 흐림
    yy, xx = np.mgrid[0:H, 0:W]
    shade = 1.0 - 0.28 * (xx / W * 0.6 + yy / H * 0.4)
    arr = np.asarray(photo, float) * shade + np.random.default_rng(5).normal(0, 6, (H, W))
    photo = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
    photo.save(OUT / f"{NAME}.jpg", quality=72)
    photo = Image.open(OUT / f"{NAME}.jpg").convert("L")
    photo.save(OUT / f"{NAME}.pgm")
    # 정답 귀퉁이: 양식의 굵은 테두리 꼭짓점이 사진에서 놓인 곳
    Hm = np.array(coeffs(corners, src) + [1.0]).reshape(3, 3)  # 양식(x,y) → 사진(u,v)
    quad = []
    for x, y in [(T["fx"], T["fy"]), (T["fx"] + T["fw"], T["fy"]), (T["fx"] + T["fw"], T["fy"] + T["fh"]), (T["fx"], T["fy"] + T["fh"])]:
        u, v, w = Hm @ np.array([x, y, 1.0])
        quad.append([u / w, v / w])
    (OUT / f"{NAME}-quad.json").write_text(json.dumps(quad), encoding="utf-8")
    print("photo", W, H, "quad", [[round(a), round(b)] for a, b in quad])


if __name__ == "__main__":
    main()
