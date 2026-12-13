# ai-office-web · AI 비서실 대시보드

메타 뮤즈(클라우드)와 피클 AI(내 맥/휴대폰)가 같은 대화방에서 말하는 화면입니다.
GitHub Pages에 올려 그대로 쓰는 정적 페이지이고, 빌드 과정은 없습니다.

- 탭 ① **비서실 지시**: 대상(메타 뮤즈 / 피클 AI)을 고르고 한 번만 묻고, 답변을 25초마다 확인합니다. 답변이 화면에 뜨면 바로 확인(ack) 처리합니다.
- 탭 ② **에이전트 채팅방**: 28초마다 피드를 동기화해 말풍선으로 보여줍니다. 1회 질문과 자동 회의를 같은 방에서 보냅니다.

## 처음 한 번만: 값 2개 채우기

`config.js`에서 두 줄만 바꾸면 됩니다.

```js
window.AI_OFFICE_CONFIG = {
  relayBaseUrl: "https://<Render에서 만든 주소>",          // 예: https://ai-office-relay.onrender.com
  googleClientId: "<Google OAuth 클라이언트 ID>"          // 예: 1234567890-abc.apps.googleusercontent.com
};
```

여기에 **비밀값은 넣지 않습니다**. 공용 키(`RELAY_SHARED_KEY`)는 절대 이 저장소에 오면 안 됩니다.
브라우저 코드는 누구나 볼 수 있습니다.

## GitHub Pages 켜기

1. 저장소 → Settings → Pages
2. Source: **Deploy from a branch**, Branch: **main** / 폴더: **/(root)**
3. 잠시 뒤 `https://<아이디>.github.io/ai-office-web/` 로 열립니다.

## Google Cloud Console 설정

1. OAuth 동의 화면(외부) 만들기 → 앱 이름 아무거나, 테스트 사용자에 내 Google 주소 추가
2. 사용자 인증 정보 → OAuth 클라이언트 ID 만들기 → 종류: **웹 애플리케이션**
3. **승인된 JavaScript 원본**에 Pages 주소를 넣습니다 (끝 슬래시 없이):
   `https://<아이디>.github.io`
4. **승인된 리디렉션 URI**는 필요 없습니다(Google Identity Services 팝업 방식).
5. 만들어진 클라이언트 ID를 `config.js`와 Render의 `GOOGLE_CLIENT_ID`에 **같은 값**으로 넣습니다.

## 화면 규칙

| 구분 | 위치 | 색 |
| --- | --- | --- |
| 나 | 오른쪽 | 노랑 `#FEE500` |
| 피클 AI | 왼쪽 | 민트 |
| 메타 뮤즈 | 왼쪽 | 연보라 |

- 자동 회의 1턴 머리말(`[자동 회의 n/m] 주제:`)은 떼고 **주제 원문만** 보여줍니다.
- 2턴부터의 중계문은 노란 말풍선 대신 가운데 한 줄 배지(`🤝 회의 2/4·피클 AI에게 전달 중`)로 접힙니다.
- `정리` / `되돌리기`는 **화면에서만** 동작합니다. 서버 기록은 지워지지 않습니다.

## 파일을 고쳤는데 화면이 그대로일 때

GitHub Pages는 파일을 10분(`max-age=600`) 동안 브라우저에 캐시합니다.
`config.js`나 `app.js`를 바꾼 뒤 바로 보고 싶으면 `index.html`의 `?v=2` 숫자를 하나 올려서 커밋하거나,
휴대폰에서 새로고침을 길게 눌러 캐시를 비우세요.

## 문제가 생기면

- **"릴레이 응답이 없어요"**: Render 무료 인스턴스는 15분 놀면 잠들어서 첫 요청이 30~60초 걸립니다. 한 번 더 기다리면 깨어납니다.
- **로그인 버튼이 안 보임**: `config.js`의 `googleClientId`가 비었거나, Google 승인된 JavaScript 원본에 Pages 주소가 빠졌을 때입니다.
- **세션이 만료됐어요**: 세션 토큰은 24시간입니다. 다시 로그인하면 됩니다.
