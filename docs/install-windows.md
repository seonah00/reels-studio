# 편집 스튜디오 설치 — Windows

처음 한 번만 해요. 15~30분(인터넷 속도에 따라).

## 준비물
- Windows 10(22H2) 또는 11
- Claude 데스크톱 앱 — **Code 탭**을 쓸 수 있는 요금제
- 인터넷(처음에 1~2GB 받아요)

## 1. 프로그램 3개 설치 (PowerShell)

시작 메뉴에서 **PowerShell**을 열고 한 줄씩 붙여 넣어요. 설치 창이 뜨면 "예"를 눌러요.

```powershell
winget install OpenJS.NodeJS.LTS
```

```powershell
winget install Gyan.FFmpeg
```

```powershell
winget install astral-sh.uv
```

설치가 끝나면 **PowerShell 창과 Claude 앱을 모두 닫았다가 다시 열어요**(새로 설치한 프로그램을 찾게).

> `winget`이 없다고 나오면: Microsoft Store에서 "앱 설치 관리자(App Installer)"를 업데이트해요.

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

1. 탐색기에서 영상 작업용 폴더를 하나 만들어요. 예: `바탕 화면\릴스 작업`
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
- "이 ffmpeg에는 자막 그리기(ass, libass)가 없어요" → `winget install Gyan.FFmpeg` 후 창을 다시 열기
- "포트 4190을 이미 쓰고 있어요" → 스튜디오가 이미 켜져 있어요. 브라우저에서 `http://127.0.0.1:4190/`을 열어요.
- Windows 보안 경고(방화벽)가 뜨면: 스튜디오는 내 컴퓨터 안(127.0.0.1)에서만 열려요. "취소"를 눌러도 쓸 수 있어요.
