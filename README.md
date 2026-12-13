# 릴스 편집 스튜디오 (reels-studio)

Claude Code 플러그인이에요. 휴대폰으로 찍은 원본을 넣으면 **Claude가 1차 편집**하고, 내 컴퓨터의 **편집 스튜디오** 화면에서 컷·대본·자막·후킹 문구·스타일을 고친 뒤, **Claude가 다시 렌더**해요. 인스타 릴스·틱톡·샤오홍슈·더우인 세로 영상(1080×1920)용이에요.

**Mac과 Windows에서 같은 플러그인을 써요.** 설치 순서만 달라요.

## 시작하기
1. 따라 하기(설치부터 첫 영상까지): **[Mac](docs/guide-mac.md)** · **[Windows](docs/guide-windows.md)**
2. 기능 모음: [usage.md](docs/usage.md)
3. 두 번째 영상부터 보는 한 장 요약: [quick-start.md](docs/quick-start.md)

설치가 끝난 뒤 Claude 앱 Code 탭에서:

```
/plugin marketplace add seonah00/reels-studio
/plugin install reels-studio@reels-studio
/studio-setup
```

## 무엇을 하나요
- 원본 정리·받아쓰기(faster-whisper, 내 컴퓨터에서) → 말한 구간으로 컷과 자막
- 플랫폼판: 릴스(한국어)·샤오홍슈/더우인(중국어)·틱톡(영어), 플랫폼마다 안전 영역
- 스튜디오: 낱말 단위로 빼기·다시 넣기, 원본에서 장면 넣기, 컷 순서·길이 바꾸기, 자막·후킹 문구 고치기, 영상 위에서 자막 높이 끌기, 핵심 낱말 강조색, 스타일 고르기, 글꼴(한·영·중 + 내 글꼴)·크기·색·자막 상자 고치기, 컷·시간 메모
- 레퍼런스: 영상 파일을 주면 자막 스타일을 만들거나(`/studio-style`), 구성·속도까지 따라 한 1차 영상을 만들어 스튜디오로(`/studio-ref`)
- 레퍼런스 영상으로 내 자막 스타일 만들기
- 렌더: 새 버전으로만 저장(덮어쓰지 않음), 소리 -14 LUFS

영상과 받아쓰기는 모두 내 컴퓨터에서만 처리해요. 스튜디오는 `127.0.0.1`(내 컴퓨터)에서만 열려요.

## 필요한 것
- Claude 데스크톱 앱(Code 탭) 또는 Claude Code
- Node 18+, 자막(libass)이 든 ffmpeg, uv(또는 Python 3.10~3.13) — 설치 안내에 있어요

## 사용 조건
**수강생 전용이에요.** 강의 수강생이 본인 컴퓨터에서만 쓸 수 있고, 파일이나 설치 주소를 다른 사람에게 주거나 다시 올리면 안 돼요. 만든 영상은 만든 사람 것이라 자유롭게 올려도 돼요. 자세한 조건은 [LICENSE](LICENSE).

## 글꼴
자막 글꼴은 Noto Sans KR·SC Bold(SIL Open Font License 1.1)를 `/studio-setup`이 작업 폴더에 받아 써요. 저장소에는 들어 있지 않아요.

## 개발·시험
```
cd plugins/reels-studio/studio
node --test "test/*.test.cjs"
node ci/e2e.cjs --out ci-out
```
GitHub Actions가 windows-latest·macos-latest에서 같은 시험을 돌려요.
