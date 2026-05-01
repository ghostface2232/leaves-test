# 풀잎점

웹캠 손가락 핀치로 잎을 한 장씩 떼며 결정을 점치는 데스크톱 웹앱.

## ⚠️ `index.html`을 더블클릭으로 열면 동작하지 않아요

브라우저 보안 정책상 `file://`로 열린 페이지에서는 JavaScript 모듈을 불러올 수 없습니다. 콘솔에 `CORS policy` / `net::ERR_FAILED` 에러가 뜨면서 화면이 멈춰요. **반드시 아래 방법 중 하나로 로컬 서버를 띄워서 여세요.**

## 실행 방법

### 가장 쉬운 방법 — VS Code Live Server
1. VS Code에서 이 폴더(`D:\AI\for-test`)를 엽니다.
2. 확장 탭에서 **Live Server** (Ritwick Dey 작성) 설치.
3. `index.html`을 우클릭 → **Open with Live Server**.
4. 브라우저가 `http://127.0.0.1:5500/index.html` 같은 주소로 자동으로 열립니다.

### Python이 깔려 있다면
폴더 안에서 PowerShell이나 터미널을 열고:
```
python -m http.server 8000
```
그리고 브라우저에서 `http://localhost:8000` 열기.

### Node가 깔려 있다면
```
npx serve .
```

## 사용 방법
1. 시작 화면에서 한 줄로 고민을 적습니다 (예: "오늘 매운 거 먹을까?").
2. **시작하기** 클릭 → 웹캠 권한 허용.
3. 카메라 앞에 손이 보이게 두고, 화면 위 풀잎을 향해 **엄지 + 검지로 핀치** 동작.
4. 잎이 다 떨어질 때까지 한 장씩 떼면, 마지막 잎의 메시지가 최종 결과로 굳어집니다.
5. 결과는 왼쪽 패널에 시간순으로 쌓입니다.

### 사용 팁
- 카메라가 손 전체를 잘 볼 수 있게 거리를 약간 띄워 주세요.
- 화면 위의 작은 동그라미가 핀치 위치예요. 잎 가까이 가서 핀치하면 그 잎이 떨어집니다.
- 오른쪽 아래 작은 웹캠 미리보기에서 손이 잘 인식되는지 확인할 수 있습니다.

## 프라이버시
- 모든 기록은 **이 브라우저의 localStorage**에만 저장됩니다.
- 외부 서버로 전송되지 않습니다.
- 손 인식은 브라우저 안에서 동작하며 카메라 영상도 외부로 나가지 않습니다.
- 기록을 지우고 싶으면: 브라우저 개발자 도구(F12) → Application → Local Storage → `leafdivinationHistory_v1` 키 삭제.

## 기술 스택
- 화면: HTML / CSS / Canvas
- 손 인식: [`@mediapipe/tasks-vision`](https://www.npmjs.com/package/@mediapipe/tasks-vision) (HandLandmarker)
- 저장: localStorage
- 빌드: 없음 — CDN 모듈 직접 import

## v2로 미룬 것
- 친구에게 링크 공유 (각자 자기 기록만 보이는 구조)
- 디자인/사운드 다듬기
- 메시지·이모티콘 풍성하게
