# 손글씨 공방 · hangul-handfont

**손글씨 사진 한 장으로 내 글씨 한글 폰트(.ttf)를 만드는 무료 오픈소스 웹앱.**
자음 14개와 모음 10개, 자모 24개만 있으면 한글 11,172자를 자동으로 조합해요. 브라우저 안에서만 동작하고 사진과 그림을 서버로 보내지 않아요.

👉 **바로 쓰기: <https://johunsang.github.io/hangul-handfont/>**

## 비포 · 애프터 — 실제 손글씨 사진 한 장으로

<p align="center">
  <img src="docs/experiment/whiteboard-compare.png" width="100%" alt="전: 칠판에 마커로 쓴 손글씨 사진 / 후: 그 사진으로 만든 폰트로 친 같은 글자와 칠판에 없던 문장">
</p>

**전**은 웹에서 찾은 한국어 수업 칠판 사진을 그대로 오린 것이고, **후**는 그 사진 한 장으로 만든 폰트로 친 글자예요. 마지막 두 줄은 칠판에 한 번도 쓰지 않은 문장이에요. (칠판 사진: USAG-Humphreys, CC BY 2.0)

## 세 가지 방법

| 방법 | 이럴 때 | 하는 일 |
|---|---|---|
| **종이 양식 + 사진** (추천) | 펜 질감까지 살리고 싶을 때 | 양식(A4)을 받아 칸에 쓰고 찍기 → 귀퉁이 네 개만 맞추면 24칸 자동 인식(원근 보정) |
| **아무 손글씨 사진** | 이미 써 둔 칠판·공책·메모가 있을 때 | 글자마다 상자로 감싸기. 빨간 펜 번호·밑줄은 빼고 읽음 |
| **화면에 그리기** | 사진 없이 바로 해 볼 때 | 마우스·손가락·펜(필압)으로 그리기, 손떨림 보정 |

굵기·기울기·자간·삐뚤빼뚤·손떨림 보정을 조절하고, 자주 쓰는 2,350자판이나 11,172자 전체판을 내려받아요. 숫자·영문·문장부호도 그려서 넣을 수 있어요.

## 실제 손글씨로 해 본 결과

칠판 사진 한 장에서 자모 29개를 모두 읽어 2,403자 폰트를 만들었어요. 사진 속 음절과의 모양 겹침(IoU)이 **0.248로 맑은 고딕(0.123)의 2배**였어요.

<p align="center">
  <img src="docs/experiment/whiteboard-boxes.jpg" width="100%" alt="칠판 사진에서 글자마다 상자를 그려 고른 모습">
</p>

사람 손글씨를 디지털화한 공개 글꼴 3종으로 종이 양식을 채워 찍은 사진(합성)도 돌려 봤어요. 귀퉁이 자동 추정만으로 셋 다 24칸을 다 읽었어요. 위는 원본 손글씨, 아래는 손글씨 공방이 자모 24개만으로 만든 폰트예요.

<p align="center">
  <img src="docs/experiment/gaegu-compare.png" width="100%" alt="Gaegu 원본 손글씨와 만든 폰트 비교">
</p>
<p align="center">
  <img src="docs/experiment/hi-melody-compare.png" width="100%" alt="Hi Melody 원본 손글씨와 만든 폰트 비교">
</p>
<p align="center">
  <img src="docs/experiment/nanum-pen-compare.png" width="100%" alt="나눔손글씨 펜 원본 손글씨와 만든 폰트 비교">
</p>

| 원본 | 읽은 칸 | IoU 손글씨 공방 | IoU 맑은 고딕 |
|---|---:|---:|---:|
| 칠판 사진(실제 촬영) | 29/29 | **0.248** | 0.123 |
| Gaegu 양식 사진 | 24/24 | **0.318** | 0.215 |
| Hi Melody 양식 사진 | 24/24 | **0.305** | 0.232 |
| 나눔손글씨 펜 양식 사진 | 24/24 | **0.271** | 0.201 |

과정, 실험하며 고친 10가지, 한계는 **[docs/EXPERIMENT.md](docs/EXPERIMENT.md)**에 있어요.

## 어떻게 동작하나

1. **한글 짜임**(`js/hangul.js`): 모음 모양(세로·가로·섞임), 모음 폭, 받침 유무에 따라 초성·중성·종성 칸을 정해요. 쌍자음·겹받침·겹모음은 홑자모를 붙여 만들어요.
2. **획 → 윤곽**(`js/trace.js`): 칸마다 획을 비트맵에 칠한 뒤 윤곽선을 따서 매끈한 2차 곡선으로 바꿔요. 굵기는 칸 크기와 상관없이 고르게 유지돼요.
3. **사진**(`js/photo.js`): 호모그래피로 원근을 펴고, Otsu와 '바탕 대비' 문턱값으로 잉크만 골라요. 사진 글씨는 자모마다 획 굵기를 재서 맞춰요.
4. **TrueType 쓰기**(`js/ttf.js`): 외부 라이브러리 없이 .ttf를 직접 써요. 완성형 글자는 부품 글리프 2~3개를 가리키는 겹글리프라 파일이 작아요(2,350자 약 300KB).
5. **화면**(`js/app.js`), **입력 검사**(`js/builder.js`의 `sanitizeProject`): 저장소·백업 파일에서 읽은 값은 범위로 자르고 이상한 값은 버려요.

빌드 도구 없이 정적 파일만으로 돌아요. `index.html`을 아무 정적 서버로 열면 됩니다.

```bash
python -m http.server 8000
```

## 시험

```bash
node tests/run_tests.js                  # 엔진 시험 23개(입력 검사 4종, 한글 짜임, 사진 오리기, 폰트 4종 생성)
python tests/check_font.py tests/out/*.ttf   # fontTools 다시 쓰기·maxp·윤곽 방향 + FreeType 렌더
python tests/experiment_real.py          # 실제 칠판 사진 전·후
python tests/experiment.py               # 손글씨 글꼴 3종 양식 사진(원본 글꼴은 docs/EXPERIMENT.md 참고)
```

필요한 것: Node 18+, Python 3.10+ (`pip install fonttools pillow numpy`).

## 라이선스

- 코드: [MIT](LICENSE)
- **만든 폰트는 글씨를 쓴 사람의 것**이에요. 이 도구는 만든 폰트에 아무 권리도 주장하지 않아요.
- 실험 사진: "PG22-HANGUL Head Start Program introduces newcomers to ways of Korea", USAG-Humphreys, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/)

---

### English

**hangul-handfont** turns one photo of your handwriting into a Korean TrueType font. Write the 24 basic jamo (14 consonants + 10 vowels) on a printable sheet, or pick them out of any handwriting photo, or draw them on screen; it composes all 11,172 Hangul syllables and exports a `.ttf`. Everything runs in the browser. Nothing is uploaded. MIT licensed, no dependencies.
