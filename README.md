# reels-studio

Claude Code 플러그인: Claude가 세로 영상(릴스·틱톡·샤오홍슈·더우인)을 1차 편집하고, 내 컴퓨터의 **편집 스튜디오** 페이지에서 컷·대본·자막·후킹 문구·스타일을 고친 뒤 Claude가 다시 렌더해요. Windows·macOS 모두 같은 코드(Node + Python)로 돌아가요.

## 설치
```
/plugin marketplace add <이 저장소>
/plugin install reels-studio@reels-studio
```
필요한 것: Node 18+, Python 3.10+(`pip install faster-whisper numpy`), 자막(libass)이 든 ffmpeg
- Windows: `winget install Gyan.FFmpeg`
- macOS: `brew install ffmpeg-full`

설치 뒤 영상 폴더를 연 Claude Code에서 `/studio-doctor`로 점검하세요.

## 쓰는 법
1. 작업 폴더 안에 날짜 폴더(예: `0101 선크림`)를 만들고 원본 영상을 넣어요.
2. Claude에게 "0101 선크림으로 샤오홍슈판 만들어줘"
3. `/studio`로 스튜디오를 열어 고치고 [다시 렌더] → 요청 남기기
4. Claude에게 "스튜디오 반영해줘" → `편집/xhs_v2.mp4`

## 시험
```
cd plugins/reels-studio/studio
node --test "test/*.test.cjs"
node ci/e2e.cjs --out ci-out
```
GitHub Actions가 windows-latest·macos-latest에서 같은 시험을 돌려요(`.github/workflows/test.yml`).

## 글꼴
자막 글꼴은 Noto Sans KR·SC Bold(SIL Open Font License 1.1)를 `node plugins/reels-studio/studio/fonts.cjs <작업 폴더>`로 받아 써요. 저장소에는 넣지 않아요.
