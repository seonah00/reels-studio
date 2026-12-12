# 편집 스튜디오 Windows 시험 안내

이 파일 하나만 보고 끝까지 할 수 있게 썼어요. 표의 **결과** 칸에 ✅ / ❌를 적고, ❌면 화면의 오류 문구를 그대로 복사해 주세요.

- 걸리는 시간: 처음 40~60분(설치·받아쓰기 모델 받기 포함)
- **막히면**: 그 칸 번호를 적고 바로 [5. 보고서 보내기](#5-보고서-보내기)로 가서 보내고 멈춰 주세요. 고치려고 이것저것 설치하지 않아요(원인이 흐려져요).

## 1. 준비물

- Windows 10(22H2) 또는 11
- Claude 데스크톱 앱(Code 탭을 쓸 수 있는 요금제)
- 인터넷(설치·모델 받기에 1~2GB)
- **받은 파일** `reels-studio.zip` → 바탕화면에 압축을 풀어 `바탕화면\reels-studio` 폴더가 되게 해 주세요
- **휴대폰으로 찍은 세로 영상 1개**(5~10초): 카메라를 보고 "안녕하세요, 음, 오늘은 선크림을 보여 드릴게요"처럼 말해 주세요. "음"은 일부러 넣어요(빼기 시험).

## 2. 설치 (PowerShell에서 한 줄씩)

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

**PowerShell 창을 닫고 새로 열어요**(설치한 프로그램이 보이게). 그다음 확인:

| # | 명령 | 통과 기준 | 결과 |
|---|---|---|---|
| 1 | `node --version` | v18 이상 | |
| 2 | `ffmpeg -hide_banner -filters \| findstr " ass "` | `ass` 가 들어간 줄이 나옴(자막 그리기 가능) | |
| 3 | `uv --version` | 버전 줄이 나옴 | |

## 3. 자동 점검 (프로그램만, 내 영상 없이)

```powershell
cd "$env:USERPROFILE\Desktop\reels-studio\plugins\reels-studio\studio"
```

| # | 명령 | 통과 기준 | 결과 |
|---|---|---|---|
| 4 | `node --test "test/*.test.cjs"` | 맨 아래 `fail 0` | |
| 5 | `node ci/e2e.cjs --out "$env:TEMP\ci-out"` | 마지막에 `"ok": true` (색 막대 시험 영상으로 v1 → 고치기 → v2) | |

## 4. 내 영상으로 처음부터 끝까지

### 4-1. 작업 폴더 만들기 (한글·공백이 든 이름으로 일부러)

```powershell
mkdir "$env:USERPROFILE\Desktop\릴스 시험\0101 선크림"
```

찍은 영상을 `바탕화면\릴스 시험\0101 선크림\` 안에 복사해요(이름은 그대로 둬도 돼요).

받아쓰기용 Python을 작업 폴더에 만들어요:

```powershell
cd "$env:USERPROFILE\Desktop\릴스 시험"
```

```powershell
uv venv --python 3.12 .venv
```

```powershell
uv pip install --python .venv faster-whisper numpy
```

### 4-2. 플러그인 설치 (Claude 앱 Code 탭)

| # | 할 일 | 통과 기준 | 결과 |
|---|---|---|---|
| 6 | Code 탭에서 `/plugin marketplace add C:\Users\<내 이름>\Desktop\reels-studio` (탐색기 주소창에서 경로를 복사해 붙여도 돼요) | 추가됐다는 안내 | |
| 7 | `/plugin install reels-studio@reels-studio` | 설치됐다는 안내. 필요하면 Claude 앱을 다시 열기 | |
| 8 | Code 탭에서 폴더 `바탕화면\릴스 시험`을 열고 `/studio-doctor` | 모든 줄이 ✓ (글꼴이 ✗면 Claude가 받아 줘요) | |

### 4-3. Claude에게 말하며 진행

| # | Claude에게 하는 말 / 할 일 | 통과 기준 | 걸린 시간 | 결과 |
|---|---|---|---|---|
| 9 | "0101 선크림으로 릴스판 만들어줘" | `0101 선크림\편집\reels_v1.mp4`가 생기고 재생됨. 처음엔 받아쓰기 모델을 받느라 오래 걸려요 | | |
| 10 | v1을 열어 보기 | 한국어 자막이 □ 없이 보이고, 말과 자막 시간이 맞음 | | |
| 11 | `/studio` | 브라우저에 스튜디오가 열리고 v1이 재생됨 | | |
| 12 | [대본] 탭에서 "음"을 두 번 눌러 빼기 | 취소선. 위쪽 "고친 곳 1개" | | |
| 13 | [자막·훅] 탭에서 자막 한 줄 글자 고치기 + 후킹 예시 하나 누르기 | [고친 대로]를 누르면 영상 위에 고친 자막·후킹이 보임 | | |
| 14 | [원본] 탭에서 [시작]·[끝]을 찍어 1~2초 구간 넣기 | [컷] 탭에 "추가" 표시가 붙은 컷이 생기고, 아래 컷 줄에 파란 테두리 컷이 보임 | | |
| 15 | [스타일] 탭에서 다른 스타일 고르기 | 고른 카드에 테두리 | | |
| 16 | [메모] 탭에 "여기 더 밝게" 쓰고 Enter | 아래 메모 줄에 점이 생김 | | |
| 17 | 오른쪽 위 [다시 렌더] → [요청 남기기] → 뜬 문장 `스튜디오 반영해줘`를 Claude에게 보내기 | `편집\reels_v2.mp4`가 생기고 스튜디오에 "v2가 나왔어요" 알림 | | |
| 18 | 알림의 [열기]로 v2 재생 | "음"이 빠짐, 고친 자막·후킹·넣은 컷·스타일이 보임, 소리와 입 모양이 맞음 | | |
| 19 | "샤오홍슈판도 만들어줘" | `편집\xhs_v1.mp4`, 중국어 자막이 □ 없이 보임 | | |
| 20 | 스튜디오 위쪽 판 고르기에서 v1 고르기 | "이전 버전 · 읽기만"이 보이고 고치기가 막힘 | | |

## 5. 보고서 보내기

1. Code 탭(폴더 `바탕화면\릴스 시험`)에서 `/studio-doctor` 를 입력해요.
   플러그인 설치에서 막혔다면 PowerShell에서:

   ```powershell
   node "$env:USERPROFILE\Desktop\reels-studio\plugins\reels-studio\studio\doctor.cjs" "$env:USERPROFILE\Desktop\릴스 시험" --report
   ```

2. 작업 폴더에 `studio-report.txt`가 생겨요. **보내기 전에 한 번 열어 읽어 봐요**(이름·경로·키·메일 주소가 `~`, `<작업 폴더>`, `<사용자>`, `<키>`, `<메일>`로 바뀌어 있어야 해요). 보고서는 어디로도 자동으로 보내지 않아요.
3. 이 파일의 표(✅/❌, 걸린 시간, 오류 문구)와 `studio-report.txt`를 안내받은 곳으로 보내요. 화면이 이상했던 칸은 캡처도 함께요.
   - 찍은 영상과 만든 mp4는 보내지 않아도 돼요(얼굴이 나오니까요). 필요하면 따로 부탁드릴게요.
