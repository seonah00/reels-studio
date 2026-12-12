# 편집 스튜디오 설치 — Mac

처음 한 번만 해요. 15~30분(인터넷 속도에 따라).

## 준비물
- Mac (Apple 실리콘 M1~ 또는 Intel), macOS 13 이상
- Claude 데스크톱 앱 — **Code 탭**을 쓸 수 있는 요금제
- 인터넷(처음에 1~2GB 받아요)

## 1. 프로그램 3개 설치 (터미널)

**터미널** 앱을 열어요(Spotlight에서 "터미널" 검색).

Homebrew가 없다면 먼저 설치해요. [brew.sh](https://brew.sh)에 있는 한 줄을 터미널에 붙여 넣고, Mac 암호를 물으면 입력해요. 끝나면 화면 마지막의 "Next steps" 두 줄도 그대로 실행해요.

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

그다음 이 한 줄로 Node·ffmpeg·uv를 설치해요:

```bash
brew install node ffmpeg-full uv
```

> `ffmpeg-full`이어야 해요. 그냥 `ffmpeg`에는 자막을 그리는 기능(libass)이 빠져 있어요.

## 2. 플러그인 설치 (Claude 앱 Code 탭)

Claude 앱 → **Code** 탭의 입력창에 한 줄씩:

```
/plugin marketplace add seonah00/reels-studio
```

```
/plugin install reels-studio@reels-studio
```

설치됐다는 안내가 나오면 Claude 앱을 한 번 껐다 켜요.

## 3. 작업 폴더 준비

1. Finder에서 영상 작업용 폴더를 하나 만들어요. 예: `데스크탑/릴스 작업`
2. Claude 앱 Code 탭에서 **그 폴더를 열어요**(폴더 선택).
3. 입력창에:

```
/studio-setup
```

Claude가 빠진 게 있는지 보고, 받아쓰기 도구와 자막 글꼴을 이 폴더 안에 준비해 줘요(처음엔 몇 분). 마지막에 모든 줄이 ✓이면 끝이에요.

## 4. 이제 쓰기
→ [사용법](usage.md)

## 업데이트 받기
강의에서 새 버전 안내를 받으면 Code 탭에서:

```
/plugin marketplace update reels-studio
```

그다음 Claude 앱을 껐다 켜요.

## 막혔을 때
- Code 탭에서 `/studio-doctor` → 작업 폴더에 `studio-report.txt`가 생겨요. 열어 보고(이름·경로는 지워져 있어요) 질문할 때 함께 보내 주세요.
- "이 ffmpeg에는 자막 그리기(ass, libass)가 없어요" → `brew install ffmpeg-full`
- "포트 4190을 이미 쓰고 있어요" → 스튜디오가 이미 켜져 있어요. 브라우저에서 `http://127.0.0.1:4190/`을 열어요.
