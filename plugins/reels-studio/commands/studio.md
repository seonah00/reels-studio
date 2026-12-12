---
description: 편집 스튜디오를 켜고 영상을 열어요
argument-hint: "[날짜 폴더/편집/영상 이름]"
---
reels-studio 스킬의 "스튜디오 켜기" 순서대로 해 주세요.

1. 지금 폴더를 작업 폴더로 쓴다. `node "${CLAUDE_PLUGIN_ROOT}/studio/server.cjs" --root "<작업 폴더>"`를 백그라운드로 켠다(이미 켜져 있으면 다시 켜지 않는다).
2. 브라우저에서 `http://127.0.0.1:4190/`을 연다. 인자($ARGUMENTS)가 있으면 `#v=<encodeURIComponent한 경로>`를 붙여 그 영상을 바로 연다.
3. 사용자에게 "다 고치면 [다시 렌더] → 요청 남기기를 누르고 '스튜디오 반영해줘'라고 말해 주세요"라고 알려 준다.
