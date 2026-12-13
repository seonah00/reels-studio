---
name: reels-studio
description: 세로 영상(인스타 릴스·틱톡·샤오홍슈·더우인)을 Claude가 1차 편집하고, 내 컴퓨터의 편집 스튜디오에서 컷·대본·자막·후킹 문구·스타일을 고친 뒤 다시 렌더해요. 사용자가 "샤오홍슈판 만들어줘", "틱톡판 만들어줘", "스튜디오 열어줘", "스튜디오 반영해줘", "자막 번역해줘", "후킹 문구 다른 안 줘", "이 레퍼런스로 스타일 만들어줘", "다른 플랫폼판 만들어줘"를 말하면 꼭 이 스킬을 써요.
---

# 편집 스튜디오

스튜디오 페이지는 **고칠 내용(JSON)만 저장**한다. 영상을 자르고 자막을 굽는 일은 Claude가 아래 스크립트로 한다.
스크립트 폴더: `${CLAUDE_PLUGIN_ROOT}/studio/` (아래에서 `S/`로 줄여 씀). 작업 폴더(`<작업>`)는 사용자가 Claude Code를 연 폴더다.

## 지킬 것
- 원본 영상은 읽기만 한다. 고치거나 옮기거나 지우지 않는다.
- 렌더한 영상을 덮어쓰지 않는다. 항상 새 버전(`<플랫폼>_v(N+1)`)으로 만든다(render.cjs가 막아 준다).
- 소리 크기는 render.cjs가 -14 LUFS / -1 dBTP로 맞춘다.
- 효능·효과 문구는 사용자가 준 자료(제품 페이지 등)에 있는 내용만 쓴다. 지어내지 않는다.
- 레퍼런스 영상은 구조·모양만 본뜬다. 레퍼런스의 영상·캡처·문구를 스타일 파일에 넣지 않는다.
- 설치(winget·brew)는 실행 전에 사용자에게 묻는다. 처음이면 `/studio-setup`부터(작업 폴더에 `.venv`·`fonts/`를 만들어 줌, `node S/setup.cjs <작업>`).

## 작업 폴더 모양
```
<작업>/
├── fonts/                 node S/fonts.cjs <작업> 로 받는 Noto Sans KR·SC(OFL)
├── styles/<id>/style.json 사용자가 만든 스타일(기본 스타일보다 먼저)
├── .venv/                 받아쓰기용 Python(faster-whisper)
└── <날짜 폴더>/            예: "0101 선크림"
    ├── IMG 0001.mp4 …     원본(그대로 둠)
    ├── work/              sources.json, words/, proxy/, <플랫폼>_vN.json
    └── 편집/               <플랫폼>_vN.mp4, .project.json, .edits.json, .feedback.json, .hooks.json
```

## 1. 플랫폼판 만들기 ("샤오홍슈판 만들어줘")
1. `node S/prepare.cjs <작업> "<날짜>"` — 원본을 a, b, c…로 정리, 미리보기·받아쓰기. (한 번만, 다시 해도 있는 건 건너뜀)
2. `node S/init.cjs <작업> "<날짜>" --platform xhs [--platform tiktok] [--style basic]` → `work/xhs_v1.json`
   - 플랫폼: `xhs`(샤오홍슈·중국어) `douyin`(더우인·중국어) `tiktok`(영어) `reels`(한국어). 기본값은 `S/../defaults/platforms/<id>.json`
3. project를 읽고 Claude가 다듬는다.
   - 컷: 플랫폼에 맞게 첫 장면·순서를 정한다(빼거나 순서만 바꿈. 원본 초 단위 `start`·`dur`).
   - 자막: `subs.items[].text`를 그 플랫폼 언어로 번역, `ko`에는 한국어 뜻. 끝나면 `needsTranslation: false`.
   - 받아쓰기는 잘못 들은 말이 섞인다(예: 타겟층→"타겟침", 기획안→"기회관", 발색→"발생"). init 뒤 자막 `text`·`ko`를 읽고 앞뒤 뜻으로 확실한 것만 고친다. 고친 것은 사용자에게 표로 알려 주고, 애매하면 그대로 두고 묻는다. 효능·사실은 바꾸지 않는다.
   - 후킹 문구: `hook {text, ko, until}`를 정하고 다른 안 2~3개를 `편집/<이름>.hooks.json`에 쓴다:
     `{"current": "…", "until": 2, "suggestions": [{"text": "…", "ko": "…", "why": "결과 먼저"}]}`
4. `node S/render.cjs <작업> "<날짜>/work/xhs_v1.json"` → `편집/xhs_v1.mp4`
5. 결과 프레임을 몇 장 뽑아 자막·후킹 문구가 안전 영역 안에 있는지 직접 보고, 사용자에게 스튜디오를 열어 준다(아래 2).

## 2. 스튜디오 켜기 ("스튜디오 열어줘", `/studio`)
- `node S/server.cjs --root <작업>`를 백그라운드로 켜고 `http://127.0.0.1:4190/`을 연다. 내 컴퓨터에서만 열린다.
- 최신 버전만 고칠 수 있고 이전 버전은 보기·메모만 된다.

## 3. 스튜디오 반영 ("스튜디오 반영해줘", `/studio-apply`)
1. `편집/*.edits.json` 중 `request.done: false`인 파일을 찾는다(여러 개면 어느 영상인지 묻는다).
2. 같은 영상의 `.feedback.json`에서 `done: false` 메모를 읽는다. 메모 시간(`time`)은 그 영상 기준 초.
   `cut`이 있으면 그 컷 이름(스튜디오 컷 줄에서 쓴 메모거나 시간으로 찾은 컷)이다. 컷을 빼거나 순서를 바꾼 뒤에도 **시간이 아니라 컷 이름으로** project의 그 컷을 찾아 고친다. 그 컷이 빠졌으면 고치지 말고 사용자에게 말한다.
3. `node S/apply.cjs <작업> "<날짜>/편집/xhs_v2.edits.json"` → `work/xhs_v3.json`과 바뀐 점 목록. edits의 `order`(컷 이름 목록, 넣은 컷 포함)가 있으면 apply가 그 순서로 컷을 놓는다(목록에 없는 컷은 원래 앞 컷 뒤에). 자막은 컷을 따라간다.
4. 결과에 `needsTranslation: true`면 새로 들어간 자막(`needsTranslation` 표시)을 번역한다.
   메모 중 project로 고칠 수 있는 것(자막 문구·위치, 컷 길이 등)은 project를 직접 고쳐 반영한다. 뜻이 애매하면 묻는다.
5. `node S/render.cjs <작업> "<날짜>/work/xhs_v3.json"`
6. `node S/done.cjs <작업> "<날짜>/편집/xhs_v2.edits.json" xhs_v3.mp4`
   반영한 메모만: `node S/done.cjs <작업> "<날짜>/편집/xhs_v2.feedback.json" xhs_v3.mp4 <메모id…>`
7. 사용자에게 바뀐 점과 못 고친 메모(이유 포함)를 말한다. 스튜디오에 "새 버전이 나왔어요" 알림이 뜬다.

## 4. 레퍼런스로 스타일 만들기 (`/studio-style`)
1. 레퍼런스를 받는다. 셋 다 된다:
   - 사용자가 Claude Code 창에 **영상 파일을 끌어다 놓거나 경로를 붙여 넣으면** 그 파일을 `<작업>/styles/_ref/`에 **복사**한다(원본은 옮기거나 지우지 않는다).
   - **캡처 사진을 붙여 넣으면** 그 사진을 바로 보고 잰다(크기를 재려면 화면 전체 캡처가 좋다고 말해 준다).
   - 이미 `<작업>/styles/_ref/`에 넣어 두었으면 거기서 읽는다.
   - 인스타·틱톡 **링크만** 주면 받지 말고, 사용자가 직접 저장한(화면 녹화 포함) 파일을 끌어다 놓아 달라고 한다.
   영상이면 말자막·후킹이 보이는 프레임을 몇 장 뽑아 본다.
2. 표로 보여 주고 확인받는다: 말자막 색·굵기·외곽선·그림자·크기·높이, 후킹 문구 색·크기·높이(`title.y`, 화면 위에서부터 0~1).
   크기는 1080 폭 기준으로 잰다: 한자·한글 글자 높이(px) × 약 1.25 = `size`. 렌더한 뒤 레퍼런스 프레임과 나란히 놓고 글자 크기·높이를 비교해 한 번 더 맞춘다.
   글꼴은 `S/lib/look.cjs`의 FONT_LIST에서 가장 가까운 것을 `font`(id)로 고른다(그 플랫폼 언어를 쓰는 글꼴만). 글자 뒤 색 상자면 `box: true`, `boxColor`. 목록에 없는 글꼴은 가까운 것으로 대신하고 그렇게 말한다.
   후킹이 두 색(예: 흰 줄 + 노랑 줄)이어도 이 엔진은 한 색만 → 눈에 띄는 쪽 색을 쓰고 "한 색으로"라고 알려 준다. 띠·패널·액자·효과음처럼 이 엔진이 못 그리는 것은 "이번엔 빠짐"으로 적는다.
3. `<작업>/styles/<영문id>/style.json`을 쓴다. 칸은 `S/../defaults/styles/basic/style.json`과 같다(`id`·`name`·`desc`·`subs`·`title`).
   `subs`·`title`에 `font`(글꼴 id)·`box`·`boxColor`를 더 쓸 수 있다. 렌더할 때 없는 글꼴은 자동으로 받는다.
4. 사용자 영상의 최신 `work/<플랫폼>_vN.json`을 복사해 `name`을 `<플랫폼>_v(N+1)`, `style`을 새 id로 바꿔 렌더하고 프레임을 보여 준다. 스튜디오 스타일 탭에도 바로 나온다.
   - 후킹 문구 높이가 자막 줄과 가까우면(300px 안) 그 자막은 후킹이 끝난 뒤에 나온다(렌더·미리보기 같음). 첫 자막이 사라지는 게 싫으면 `title.y`를 바꾼다.

## 4-1. 스튜디오의 글자 모양 (`look`)
- 사용자가 스타일 탭 "글자 모양"에서 글꼴·크기·색·외곽선·그림자·자막 상자를 고치면 edits의 `look`(`subs`/`title`)에 저장되고, apply가 project의 `look`으로 옮긴다. 렌더는 스타일 위에 look을 덮어쓴다.
- "내 스타일로 저장"을 누르면 `<작업>/styles/my-N/style.json`이 생긴다. 사용자가 이름을 바꿔 달라고 하면 그 파일의 `name`만 고친다.
- 메모로 "글씨 더 크게" 같은 요청이 오면 project의 `look`을 고쳐 반영해도 된다(범위는 `S/lib/look.cjs`의 LIMITS).

## 5. 다른 플랫폼판 ("틱톡판도 만들어줘")
- 기존 판을 그대로 번역하지 않는다. 1번 순서로 그 플랫폼에 맞게 다시 짠다(첫 장면·설명량·마무리가 다름).

## 문제 해결
- "ass 필터가 없어요": libass가 든 ffmpeg가 필요하다. Windows `winget install Gyan.FFmpeg`, macOS `brew install ffmpeg-full`. 다른 경로면 `REELS_FFMPEG`·`REELS_FFPROBE` 환경 변수.
- 받아쓰기 Python은 `<작업>/.venv` → `REELS_PYTHON` → PATH 순서로 찾는다. Apple 실리콘에 mlx-whisper가 있으면 먼저 쓴다(`REELS_NO_MLX=1`로 끔).
