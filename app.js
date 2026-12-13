/* AI 비서실 대시보드 — 비밀값은 이 파일에 없다. config.js의 두 값만 쓴다. */
(function () {
  "use strict";

  var CONFIG = window.AI_OFFICE_CONFIG || {};
  var RELAY = String(CONFIG.relayBaseUrl || "").replace(/\/+$/, "");
  var CLIENT_ID = String(CONFIG.googleClientId || "");

  var SESSION_KEY = "ai_office_session";
  var MODE_KEY = "ai_office_mode";
  var TURNS_KEY = "ai_office_turns";
  var ORDER_POLL_MS = 25000;
  var ROOM_POLL_MS = 28000;
  var REQUEST_TIMEOUT_MS = 45000;

  var PERSONA = {
    pickle: { name: "피클 AI", avatar: "🥒", cls: "bubble-pickle", key: "pickle" },
    muse: { name: "메타 뮤즈", avatar: "🎭", cls: "bubble-muse", key: "muse" }
  };

  var state = {
    tab: "orders",
    mode: "single",
    turns: 4,
    items: [],
    meetings: {},
    hiddenUntil: null,
    acking: {},
    lastSyncAt: null,
    loading: false,
    orderTimer: null,
    roomTimer: null
  };

  function $(id) {
    return document.getElementById(id);
  }

  function node(tag, className, text) {
    var element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined && text !== null) element.textContent = String(text);
    return element;
  }

  function personaFor(source) {
    return source === "pickle" ? PERSONA.pickle : PERSONA.muse;
  }

  function whoLabel(source) {
    return personaFor(source).name;
  }

  /* ---------- 세션 ---------- */

  function readSession() {
    try {
      var raw = sessionStorage.getItem(SESSION_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (error) {
      return null;
    }
  }

  function saveSession(session) {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch (error) {
      /* 저장 실패해도 이번 화면은 동작한다 */
    }
  }

  function clearSession() {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch (error) {
      /* noop */
    }
  }

  function sessionAlive(session) {
    return !!session && !!session.token && (!session.exp || session.exp * 1000 > Date.now() + 5000);
  }

  /* ---------- 네트워크 ---------- */

  function AppError(message, kind) {
    this.name = "AppError";
    this.message = message;
    this.kind = kind || "http";
  }
  AppError.prototype = Object.create(Error.prototype);

  function api(path, options) {
    options = options || {};
    if (!RELAY) {
      return Promise.reject(new AppError("config.js의 relayBaseUrl을 먼저 채워 주세요.", "config"));
    }
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, options.timeout || REQUEST_TIMEOUT_MS);
    var headers = { Accept: "application/json" };
    var session = readSession();
    if (session && session.token) headers.Authorization = "Bearer " + session.token;
    var body;
    if (options.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(options.body);
    }
    return fetch(RELAY + path, {
      method: options.method || "GET",
      headers: headers,
      body: body,
      signal: controller.signal,
      mode: "cors",
      cache: "no-store"
    })
      .then(function (response) {
        clearTimeout(timer);
        if (response.status === 401) {
          handleUnauthorized();
          throw new AppError("세션이 만료됐어요. 다시 로그인해 주세요.", "unauthorized");
        }
        if (response.status === 429) {
          var retry = response.headers.get("Retry-After") || "60";
          throw new AppError("요청이 너무 많아요. " + retry + "초 뒤에 다시 시도해 주세요.", "rate");
        }
        return response.text().then(function (text) {
          var data = null;
          try {
            data = text ? JSON.parse(text) : null;
          } catch (error) {
            data = null;
          }
          if (!response.ok) {
            var detail = data && data.detail ? data.detail : "요청 실패 (HTTP " + response.status + ")";
            throw new AppError(typeof detail === "string" ? detail : "요청 실패 (HTTP " + response.status + ")", "http");
          }
          return data;
        });
      })
      .catch(function (error) {
        clearTimeout(timer);
        if (error instanceof AppError) throw error;
        if (error && error.name === "AbortError") {
          throw new AppError("릴레이 응답이 없어요. 무료 인스턴스가 잠에서 깨는 중일 수 있어요.", "timeout");
        }
        throw new AppError("릴레이에 연결하지 못했어요. 주소와 네트워크를 확인해 주세요.", "network");
      });
  }

  /* ---------- 화면 전환 ---------- */

  function showLogin(message) {
    stopPolling();
    $("app-screen").classList.add("hidden");
    $("login-screen").classList.remove("hidden");
    $("login-message").textContent = message || "";
  }

  function showApp() {
    $("login-screen").classList.add("hidden");
    $("app-screen").classList.remove("hidden");
    var session = readSession();
    $("who").textContent = session && session.email ? session.email : "";
    switchTab(state.tab);
    startPolling();
  }

  function handleUnauthorized() {
    clearSession();
    if (window.google && window.google.accounts && window.google.accounts.id) {
      try {
        window.google.accounts.id.disableAutoSelect();
      } catch (error) {
        /* noop */
      }
    }
    showLogin("세션이 만료됐어요. 다시 로그인해 주세요.");
    initGoogle();
  }

  var toastTimer = null;
  function toast(message) {
    var box = $("toast");
    box.textContent = message;
    box.classList.remove("hidden");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      box.classList.add("hidden");
    }, 3200);
  }

  /* ---------- 탭 ---------- */

  function switchTab(tab) {
    state.tab = tab === "room" ? "room" : "orders";
    var isOrders = state.tab === "orders";
    $("tab-orders").classList.toggle("hidden", !isOrders);
    $("tab-room").classList.toggle("hidden", isOrders);
    $("tab-orders-button").classList.toggle("active", isOrders);
    $("tab-room-button").classList.toggle("active", !isOrders);
    $("tab-orders-button").setAttribute("aria-selected", isOrders ? "true" : "false");
    $("tab-room-button").setAttribute("aria-selected", isOrders ? "false" : "true");
    if (isOrders) {
      renderOrders();
      refreshFeed("order");
    } else {
      renderChat(true);
      refreshFeed("room");
    }
  }

  /* ---------- 피드 ---------- */

  function refreshFeed(why) {
    if (state.loading) return;
    state.loading = true;
    setStatus(why === "room" ? "room-status" : "order-status", "불러오는 중…");
    api("/api/agent-chat/feed?limit=60")
      .then(function (data) {
        state.items = (data && data.items) || [];
        state.meetings = (data && data.meetings) || {};
        state.lastSyncAt = new Date();
        if (state.tab === "orders") {
          renderOrders();
          setStatus("order-status", "마지막 확인 " + timeOf(state.lastSyncAt) + " · 25초마다 새로고침");
        } else {
          renderChat(false);
          setStatus("room-status", "동기화 " + timeOf(state.lastSyncAt) + " · 28초마다");
        }
      })
      .catch(function (error) {
        setStatus(why === "room" ? "room-status" : "order-status", "⚠️ " + error.message);
        if (error.kind === "network" || error.kind === "timeout" || error.kind === "config") toast(error.message);
      })
      .then(function () {
        state.loading = false;
      });
  }

  function setStatus(id, text) {
    var target = $(id);
    if (target) target.textContent = text;
  }

  /* ---------- 시간 ---------- */

  function parseDate(value) {
    if (!value) return null;
    var date = new Date(value);
    return isNaN(date.getTime()) ? null : date;
  }

  function timeOf(date) {
    if (!date) return "";
    try {
      return date.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
    } catch (error) {
      return "";
    }
  }

  function stamp(value) {
    var date = parseDate(value);
    if (!date) return "";
    var now = new Date();
    var sameDay =
      date.getFullYear() === now.getFullYear() &&
      date.getMonth() === now.getMonth() &&
      date.getDate() === now.getDate();
    var label = timeOf(date);
    if (sameDay) return label;
    try {
      return date.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" }) + " " + label;
    } catch (error) {
      return label;
    }
  }

  /* ---------- 비서실 지시 ---------- */

  function renderOrders() {
    var list = $("order-list");
    var singles = state.items.filter(function (item) {
      return !item.meeting_id;
    });
    singles.sort(function (a, b) {
      return String(b.created_at || "").localeCompare(String(a.created_at || ""));
    });
    list.replaceChildren();
    if (!singles.length) {
      list.appendChild(
        node("div", "empty-state", "아직 1회 질문 기록이 없어요. 위에서 대상을 고르고 한 번만 물어보세요.")
      );
      return;
    }
    singles.forEach(function (item) {
      var card = node("article", "order-card " + (item.status === "done" ? "is-done" : "is-pending"));
      var head = node("div", "order-head");
      var persona = personaFor(item.source);
      head.appendChild(node("span", "order-who " + (item.source === "pickle" ? "who-pickle" : "who-muse"), persona.avatar + " " + persona.name));
      head.appendChild(node("span", "order-time", stamp(item.created_at)));
      card.appendChild(head);
      card.appendChild(node("p", "order-question", item.message));
      if (item.reply) {
        var answer = node("div", "order-answer");
        answer.appendChild(node("span", "order-answer-label", "답변"));
        answer.appendChild(node("p", "order-answer-text", item.reply));
        card.appendChild(answer);
      } else {
        card.appendChild(node("p", "order-waiting", "⏳ 답변을 기다리는 중…"));
      }
      list.appendChild(card);
      if (item.status === "done" && !item.acked) ackItem(item);
    });
  }

  function ackItem(item) {
    if (state.acking[item.id]) return;
    state.acking[item.id] = true;
    item.acked = true; // 화면에 떴으니 곧바로 확인 처리
    api("/api/muse-chat/ack", { method: "POST", body: { id: item.id }, timeout: 20000 }).catch(function () {
      item.acked = false;
      delete state.acking[item.id];
    });
  }

  /* ---------- 에이전트 채팅방 ---------- */

  function visibleItems() {
    if (!state.hiddenUntil) return state.items.slice();
    return state.items.filter(function (item) {
      return String(item.created_at || "") > state.hiddenUntil;
    });
  }

  function bubble(persona, text, meta) {
    var wrapper = node("div", "msg from-agent " + (persona.cls === "bubble-pickle" ? "is-pickle" : "is-muse"));
    wrapper.appendChild(node("div", "avatar", persona.avatar));
    var column = node("div", "msg-column");
    var head = node("div", "msg-head");
    head.appendChild(node("span", "msg-name", persona.name));
    if (meta && meta.time) head.appendChild(node("span", "msg-time", meta.time));
    column.appendChild(head);
    column.appendChild(node("div", "bubble " + persona.cls, text));
    if (meta && meta.badge) column.appendChild(node("span", "turn-chip", meta.badge));
    wrapper.appendChild(column);
    return wrapper;
  }

  function myBubble(text, createdAt) {
    var wrapper = node("div", "msg from-me");
    var column = node("div", "msg-column");
    var head = node("div", "msg-head");
    head.appendChild(node("span", "msg-time", stamp(createdAt)));
    head.appendChild(node("span", "msg-name", "나"));
    column.appendChild(head);
    column.appendChild(node("div", "bubble bubble-me", text));
    wrapper.appendChild(column);
    return wrapper;
  }

  function typingBubble(source) {
    var persona = personaFor(source);
    var wrapper = node("div", "msg from-agent " + (source === "pickle" ? "is-pickle" : "is-muse"));
    wrapper.appendChild(node("div", "avatar", persona.avatar));
    var column = node("div", "msg-column");
    var head = node("div", "msg-head");
    head.appendChild(node("span", "msg-name", persona.name));
    column.appendChild(head);
    var bubbleElement = node("div", "bubble typing " + persona.cls);
    bubbleElement.appendChild(node("span", "dot"));
    bubbleElement.appendChild(node("span", "dot"));
    bubbleElement.appendChild(node("span", "dot"));
    column.appendChild(bubbleElement);
    column.appendChild(node("span", "msg-waiting", "답변 기다리는 중"));
    wrapper.appendChild(column);
    return wrapper;
  }

  function topicChip(topic) {
    var wrapper = node("div", "topic-row");
    wrapper.appendChild(node("span", "topic-chip", "🎙️ 주제 · " + topic));
    return wrapper;
  }

  function meetingHeader(item) {
    var maxTurns = item.max_turns || (state.meetings[item.meeting_id] || {}).max_turns || "?";
    var wrapper = node("div", "meeting-row");
    wrapper.appendChild(node("span", "meeting-label", "🤝 자동 회의 · " + maxTurns + "턴"));
    return wrapper;
  }

  function relayBadge(item) {
    var label = item.status === "pending" ? "에게 전달 중" : " 답변";
    var text = "🤝 회의 " + item.turn_index + "/" + (item.max_turns || "?") + "·" + whoLabel(item.source) + label;
    var wrapper = node("div", "badge-row");
    wrapper.appendChild(node("span", "relay-badge", text));
    return wrapper;
  }

  function renderChat(forceScroll) {
    var chat = $("chat");
    var wasNearBottom = forceScroll || chat.scrollHeight - chat.scrollTop - chat.clientHeight < 90;
    var items = visibleItems();
    if (!items.length) {
      chat.replaceChildren(
        node(
          "div",
          "empty-state",
          "아직 대화가 없어요.\n아래에서 💬 1회 질문을 보내거나 🤝 자동 회의를 시작해 보세요."
        )
      );
      return;
    }
    var fragment = document.createDocumentFragment();
    var lastMeeting = null;
    items.forEach(function (item) {
      if (item.meeting_id) {
        if (item.meeting_id !== lastMeeting) {
          fragment.appendChild(meetingHeader(item));
          lastMeeting = item.meeting_id;
        }
        if (Number(item.turn_index) === 1) {
          fragment.appendChild(topicChip(item.topic || topicFromMessage(item.message)));
          if (item.reply) fragment.appendChild(bubble(personaFor(item.source), item.reply, { time: stamp(item.replied_at) }));
          else fragment.appendChild(typingBubble(item.source));
        } else {
          fragment.appendChild(relayBadge(item));
          if (item.reply) fragment.appendChild(bubble(personaFor(item.source), item.reply, { time: stamp(item.replied_at) }));
          else fragment.appendChild(typingBubble(item.source));
        }
      } else {
        fragment.appendChild(myBubble(item.message, item.created_at));
        if (item.reply) fragment.appendChild(bubble(personaFor(item.source), item.reply, { time: stamp(item.replied_at) }));
        else fragment.appendChild(typingBubble(item.source));
      }
    });
    chat.replaceChildren(fragment);
    if (wasNearBottom) chat.scrollTop = chat.scrollHeight;
  }

  function topicFromMessage(message) {
    var text = String(message || "");
    var match = text.match(/^\[자동 회의 \d+\/\d+\]\s*주제:\s*([^\n]*)/);
    return match ? match[1] : text.split("\n")[0];
  }

  /* ---------- 보내기 ---------- */

  function sendOrder(event) {
    event.preventDefault();
    var message = $("order-message").value.trim();
    var target = $("order-target").value;
    if (!message) {
      toast("물어볼 내용을 적어 주세요.");
      return;
    }
    var button = $("order-send");
    button.disabled = true;
    setStatus("order-status", "보내는 중…");
    api("/api/muse-chat/send", {
      method: "POST",
      body: { message: message, target: target, meeting_turns: 1 }
    })
      .then(function () {
        $("order-message").value = "";
        setStatus("order-status", "보냈어요 · " + whoLabel(target === "pickle" ? "pickle" : "web") + " 답변을 기다리는 중");
        toast("지시를 보냈어요. 답변이 오면 여기에 떠요.");
        refreshFeed("order");
      })
      .catch(function (error) {
        setStatus("order-status", "⚠️ " + error.message);
        toast(error.message);
      })
      .then(function () {
        button.disabled = false;
      });
  }

  function sendChat(event) {
    event.preventDefault();
    var message = $("chat-input").value.trim();
    if (!message) {
      toast("메시지를 입력해 주세요.");
      return;
    }
    var isMeeting = state.mode === "meeting";
    var payload = isMeeting
      ? { message: message, target: "muse", meeting_turns: state.turns, topic: message }
      : { message: message, target: $("chat-target").value, meeting_turns: 1 };
    var button = $("chat-send");
    button.disabled = true;
    setStatus("room-status", "보내는 중…");
    api("/api/muse-chat/send", { method: "POST", body: payload })
      .then(function () {
        $("chat-input").value = "";
        toast(isMeeting ? "자동 회의를 시작했어요. 첫 턴은 메타 뮤즈가 답해요." : "질문을 보냈어요.");
        refreshFeed("room");
      })
      .catch(function (error) {
        setStatus("room-status", "⚠️ " + error.message);
        toast(error.message);
      })
      .then(function () {
        button.disabled = false;
      });
  }

  /* ---------- 모드/턴 ---------- */

  function setMode(mode) {
    state.mode = mode === "meeting" ? "meeting" : "single";
    $("mode-single").classList.toggle("active", state.mode === "single");
    $("mode-meeting").classList.toggle("active", state.mode === "meeting");
    $("turn-pills").classList.toggle("hidden", state.mode !== "meeting");
    $("chat-target").classList.toggle("hidden", state.mode === "meeting");
    $("chat-input").placeholder =
      state.mode === "meeting" ? "회의 주제나 지시를 입력하세요" : "메시지를 입력하세요";
    $("composer-hint").textContent =
      state.mode === "meeting"
        ? "🤝 자동 회의 · " + state.turns + "턴 · 첫 턴은 메타 뮤즈, 이후 피클 AI와 번갈아 답해요."
        : "";
    try {
      sessionStorage.setItem(MODE_KEY, state.mode);
    } catch (error) {
      /* noop */
    }
  }

  function setTurns(turns) {
    state.turns = Number(turns) || 4;
    Array.prototype.forEach.call($("turn-pills").children, function (pill) {
      pill.classList.toggle("active", Number(pill.dataset.turns) === state.turns);
    });
    try {
      sessionStorage.setItem(TURNS_KEY, String(state.turns));
    } catch (error) {
      /* noop */
    }
    if (state.mode === "meeting") setMode("meeting");
  }

  /* ---------- 폴링 ---------- */

  function stopPolling() {
    if (state.orderTimer) clearInterval(state.orderTimer);
    if (state.roomTimer) clearInterval(state.roomTimer);
    state.orderTimer = null;
    state.roomTimer = null;
  }

  function startPolling() {
    stopPolling();
    state.orderTimer = setInterval(function () {
      if (state.tab === "orders" && !document.hidden) refreshFeed("order");
    }, ORDER_POLL_MS);
    state.roomTimer = setInterval(function () {
      if (state.tab === "room" && !document.hidden) refreshFeed("room");
    }, ROOM_POLL_MS);
  }

  /* ---------- 로그인 ---------- */

  var googleReady = false;

  function initGoogle() {
    if (googleReady) return;
    if (!CLIENT_ID || CLIENT_ID.indexOf("YOUR_") === 0) {
      $("login-message").textContent = "config.js의 googleClientId를 먼저 채워 주세요.";
      return;
    }
    var tries = 0;
    var boot = function () {
      if (window.google && window.google.accounts && window.google.accounts.id) {
        window.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: onCredential,
          auto_select: false,
          cancel_on_tap_outside: true
        });
        window.google.accounts.id.renderButton($("google-button"), {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
          locale: "ko",
          width: 280
        });
        googleReady = true;
        return;
      }
      tries += 1;
      if (tries < 40) setTimeout(boot, 250);
      else $("login-message").textContent = "Google 로그인 스크립트를 불러오지 못했어요. 새로고침해 주세요.";
    };
    boot();
  }

  function onCredential(response) {
    if (!response || !response.credential) return;
    $("login-message").textContent = "확인 중…";
    api("/api/auth/google", { method: "POST", body: { credential: response.credential } })
      .then(function (data) {
        saveSession({ token: data.session_token, email: data.email, exp: data.expires_at });
        $("login-message").textContent = "";
        showApp();
        toast(data.email + " 계정으로 들어왔어요.");
        refreshFeed("order");
      })
      .catch(function (error) {
        $("login-message").textContent = error.message;
      });
  }

  /* ---------- 시작 ---------- */

  function boot() {
    try {
      var savedMode = sessionStorage.getItem(MODE_KEY);
      if (savedMode === "meeting" || savedMode === "single") state.mode = savedMode;
      state.turns = Number(sessionStorage.getItem(TURNS_KEY)) || 4;
    } catch (error) {
      /* noop */
    }
    setMode(state.mode);
    setTurns(state.turns);

    $("order-form").addEventListener("submit", sendOrder);
    $("chat-form").addEventListener("submit", sendChat);
    $("tab-orders-button").addEventListener("click", function () {
      switchTab("orders");
    });
    $("tab-room-button").addEventListener("click", function () {
      switchTab("room");
    });
    $("mode-single").addEventListener("click", function () {
      setMode("single");
    });
    $("mode-meeting").addEventListener("click", function () {
      setMode("meeting");
    });
    Array.prototype.forEach.call($("turn-pills").children, function (pill) {
      pill.addEventListener("click", function () {
        setTurns(pill.dataset.turns);
      });
    });
    $("logout-button").addEventListener("click", function () {
      handleUnauthorized();
      toast("로그아웃했어요.");
    });
    $("room-clear").addEventListener("click", function () {
      var items = visibleItems();
      if (!items.length) {
        toast("정리할 대화가 없어요.");
        return;
      }
      state.hiddenUntil = String(items[items.length - 1].created_at || "");
      renderChat(true);
      $("room-undo").disabled = false;
      toast("화면에서만 정리했어요. 서버 기록은 그대로예요.");
    });
    $("room-undo").addEventListener("click", function () {
      state.hiddenUntil = null;
      renderChat(true);
      $("room-undo").disabled = true;
    });
    document.addEventListener("visibilitychange", function () {
      if (!document.hidden && readSession()) refreshFeed(state.tab);
    });

    var session = readSession();
    if (sessionAlive(session)) {
      showApp();
      api("/api/auth/me", { timeout: 20000 })
        .then(function () {
          refreshFeed("order");
        })
        .catch(function (error) {
          if (error.kind !== "unauthorized") $("who").textContent = session.email || "";
        });
    } else {
      clearSession();
      showLogin("");
      initGoogle();
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
