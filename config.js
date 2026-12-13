// 프론트엔드에 넣어도 되는 값은 이 두 개뿐입니다. (비밀값 금지)
// ① Render에 배포한 릴레이 주소 — 끝에 / 없이
// ② Google OAuth 클라이언트 ID (승인된 JavaScript 원본에 대시보드 주소 등록)
window.AI_OFFICE_CONFIG = {
  relayBaseUrl: "https://ai-office-relay.onrender.com",
  googleClientId: "YOUR_GOOGLE_CLIENT_ID.apps.googleusercontent.com"
};
