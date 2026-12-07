/* ============================================================
 * Sky·光遇 · 背景音乐（跨页面无缝续播）20261208a
 * 首页与教程页共用。
 * 核心：教程页由首页 target=_blank 打开，直接复用首页那个正在播放的
 *       <audio>，声音始终来自同一个流——不重新加载、不从头、不中断。
 * 独立打开教程页（无 opener）时回退为本地播放 + 共享进度续播。
 * ============================================================ */
(function () {
  "use strict";
  const audio = document.getElementById("bgm");
  if (!audio) return;

  const avatar = document.getElementById("avatarMusic");
  const KEY = "sky_bgm_state_v2";
  const CH = "sky_bgm_channel_v2";
  const tabId = Math.random().toString(36).slice(2) + Date.now();
  let bc = null;
  try { if (window.BroadcastChannel) bc = new BroadcastChannel(CH); } catch (_) {}

  let starting = false;   /* 接管流程进行中，防重入 */
  let armed = false;      /* 自动播放被拦截，等首次交互重试 */
  let sharedAudio = null; /* 复用模式下指向首页正在播放的 <audio> */
  let shareTimer = 0;

  /* ---------- 头像 UI ---------- */
  function syncUI() {
    if (!avatar) return;
    const playing = !audio.paused;
    avatar.classList.toggle("is-paused", !playing);
    avatar.setAttribute("aria-pressed", playing ? "true" : "false");
  }
  audio.addEventListener("play", syncUI);
  audio.addEventListener("pause", syncUI);

  /* ---------- 共享状态 ---------- */
  function read() {
    try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; }
    catch (_) { return {}; }
  }
  function write(patch) {
    const cur = read();
    const s = Object.assign({}, cur, patch, { ts: Date.now(), v: (Number(cur.v) || 0) + 1 });
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (_) {}
    return s;
  }
  function dur() {
    return (isFinite(audio.duration) && audio.duration > 0) ? audio.duration : 0;
  }
  function calcTarget() {
    const s = read();
    let t = Number(s.t) || 0;
    if (s.playing && !s.userPaused) {
      t += Math.max(0, Date.now() - (Number(s.ts) || Date.now())) / 1000;
    }
    const d = dur();
    return d > 0 ? (t % d) : t;
  }
  function pauseLocal() { if (!audio.paused) audio.pause(); syncUI(); }

  /* ---------- 播放控制（本地音频，独立打开/无 opener 时使用） ---------- */
  function doHost(force) {
    if (starting) return;
    const s = read();
    if (s.userPaused && !force) { pauseLocal(); return; }
    if (bc) bc.postMessage({ type: "host", tab: tabId, owner: tabId });

    starting = true;
    const target = calcTarget();
    write({ playing: true, userPaused: false, owner: tabId, t: target });

    const launch = () => {
      const d = dur();
      const want = d > 0 ? (target % d) : target;
      let started = false;
      const begin = () => {
        if (started) return;
        started = true;
        audio.removeEventListener("seeked", begin);
        clearTimeout(seekTimer);
        let p = null;
        try { p = audio.play(); } catch (_) { p = null; }
        const ok = () => { starting = false; armed = false; syncUI(); };
        const fail = () => { starting = false; armed = true; syncUI(); };
        if (p && typeof p.then === "function") p.then(ok, fail);
        else if (p === null) fail();
        else ok();
      };
      if (d > 0 && Math.abs(audio.currentTime - want) > 0.25) {
        audio.addEventListener("seeked", begin);
        try { audio.currentTime = want; } catch (_) { begin(); return; }
        var seekTimer = setTimeout(begin, 700);
      } else {
        begin();
      }
    };

    if (dur() > 0) {
      launch();
    } else {
      let done = false;
      const go = () => {
        if (done) return;
        done = true;
        audio.removeEventListener("loadedmetadata", go);
        audio.removeEventListener("canplay", go);
        clearTimeout(loadTimer);
        launch();
      };
      audio.addEventListener("loadedmetadata", go);
      audio.addEventListener("canplay", go);
      var loadTimer = setTimeout(go, 4000);
      try { audio.load(); } catch (_) {}
    }
  }

  function host(force) { if (!starting) doHost(force); }

  function pause() {
    write({ t: calcTarget(), playing: false, userPaused: true });
    pauseLocal();
    if (bc) bc.postMessage({ type: "pause" });
  }
  function resume() {
    write({ userPaused: false, playing: true });
    host(true);
    if (bc) bc.postMessage({ type: "resume" });
  }
  function toggle() { if (audio.paused) resume(); else pause(); }

  /* ---------- 跨页协调（本地播放模式） ---------- */
  if (bc) {
    bc.onmessage = (e) => {
      if (sharedAudio) return; /* 复用模式不参与本地协调 */
      const m = e.data || {};
      if (m.type === "host" && m.tab !== tabId) {
        pauseLocal();
      } else if (m.type === "pause") {
        write({ userPaused: true, playing: false });
        pauseLocal();
      } else if (m.type === "resume") {
        if (read().userPaused) { write({ userPaused: false }); host(true); }
      }
    };
  }
  window.addEventListener("storage", (e) => {
    if (sharedAudio) return;
    if (e.key !== KEY || !e.newValue) return;
    try {
      const s = JSON.parse(e.newValue);
      if (s.userPaused) pauseLocal();
      else if (s.owner && s.owner !== tabId) pauseLocal();
    } catch (_) {}
  });

  window.addEventListener("pagehide", () => {
    write({ t: calcTarget(), playing: !read().userPaused, owner: tabId });
    pauseLocal();
  });
  document.addEventListener("visibilitychange", () => {
    if (sharedAudio) return;
    if (document.hidden) pauseLocal();
    else if (!read().userPaused) host();
  });
  window.addEventListener("focus", () => {
    if (sharedAudio) return;
    if (audio.paused && !read().userPaused) host();
  });

  setInterval(() => {
    if (sharedAudio) return;
    if (read().owner === tabId && !audio.paused) {
      write({ t: calcTarget(), playing: true, userPaused: false });
    }
  }, 1000);

  document.addEventListener("pointerdown", () => {
    if (sharedAudio) return;
    if (armed && audio.paused && !read().userPaused) { armed = false; host(true); }
  });
  if (avatar) avatar.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });

  /* ============================================================
   * 复用首页音频：教程页「不重播」的核心
   * ============================================================ */
  function isHomeAudio(a) {
    try { return a && a.tagName === "AUDIO" && a.id === "bgm" && a.src; }
    catch (_) { return false; }
  }

  /* opener 音频不可用时，回退：用本地音频接着共享进度播 */
  function fallbackToLocal() {
    sharedAudio = null;
    clearInterval(shareTimer);
    write({ owner: tabId, t: calcTarget(), playing: true, userPaused: false });
    if (bc) bc.postMessage({ type: "host", tab: tabId, owner: tabId });
    host(true);
  }

  function tryShareHomeAudio() {
    /* 只有教程页（无 enterBtn）尝试复用；首页不复用别人 */
    if (document.getElementById("enterBtn")) return false;
    let home = null;
    try { home = window.opener; } catch (_) { home = null; }
    if (!home || home.closed) return false;
    let oa = null;
    try { oa = home.document && home.document.getElementById("bgm"); } catch (_) { oa = null; }
    if (!isHomeAudio(oa)) return false;
    /* 首页音频必须正在播放才复用；否则本地播放（尊重用户的暂停状态） */
    try { if (oa.paused) return false; } catch (_) { return false; }

    sharedAudio = oa;                    /* 直接引用首页的音频元素 */
    try { audio.pause(); } catch (_) {}  /* 自己的音频静音暂停，避免两份声音 */
    audio.muted = true;

    /* 每 500ms 监控：首页音频停了/页面关了 → 本地接管，声音不中断太久 */
    clearInterval(shareTimer);
    shareTimer = setInterval(() => {
      let alive = false;
      try {
        alive = !!(sharedAudio && home && !home.closed && !sharedAudio.paused);
      } catch (_) { alive = false; }
      if (!alive) fallbackToLocal();
    }, 500);
    return true;
  }

  /* 启动：教程页优先复用首页音频；否则本地播放 */
  if (!tryShareHomeAudio()) {
    if (!document.getElementById("enterBtn")) host();
    else syncUI();
  }

  window.SkyMusic = { host, pause, resume, toggle, syncUI };
})();
