/* ============================================================
 * Sky·光遇 · 背景音乐 20261208f
 * 首页是唯一的音频宿主：教程页以 iframe 内嵌在同一个页面里，
 * 音频元素全程只有首页一个，切换不销毁、不重播、不中断。
 * 独立打开教程页（无父页面）时回退为本地播放 + 共享进度续播。
 * ============================================================ */
(function () {
  "use strict";
  const audio = document.getElementById("bgm");
  if (!audio) return;

  /* ---------- 内嵌模式：教程在首页 iframe 中 ---------- */
  let inFrame = false;
  try { inFrame = window.self !== window.top; } catch (_) { inFrame = true; }
  if (inFrame) {
    /* 声音由首页父页面统一提供，本页不加载、不播放音频 */
    try { audio.pause(); audio.removeAttribute("src"); audio.load(); } catch (_) {}
    /* 返回按钮：通知父页面收起 iframe，而不是导航走 */
    const back = document.querySelector(".back");
    if (back) back.addEventListener("click", (e) => {
      e.preventDefault();
      try { window.parent.postMessage({ type: "sky-close-tutorial" }, "*"); } catch (_) {}
    });
    window.SkyMusic = { host(){}, pause(){}, resume(){}, toggle(){}, syncUI(){}, duck(){}, unduck(){} };
    return;
  }

  const avatar = document.getElementById("avatarMusic");
  const KEY = "sky_bgm_state_v2";
  const CH = "sky_bgm_channel_v2";
  const tabId = Math.random().toString(36).slice(2) + Date.now();
  let bc = null;
  try { if (window.BroadcastChannel) bc = new BroadcastChannel(CH); } catch (_) {}

  let starting = false;   /* 接管流程进行中，防重入 */
  let armed = false;      /* 自动播放被拦截，等首次交互重试 */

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

  /* ---------- 播放控制 ---------- */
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

  /* ---------- 视频临时暂停：打开视频让位，关闭后接着放 ---------- */
  let ducked = false;
  let duckWasPlaying = false;
  function duck() {
    if (ducked) return;
    ducked = true;
    duckWasPlaying = !audio.paused;
    if (!audio.paused) audio.pause();
    syncUI();
  }
  function unduck() {
    if (!ducked) return;
    ducked = false;
    /* 只有之前在播且用户没有主动暂停时才恢复 */
    if (duckWasPlaying && !read().userPaused) host(true);
    else syncUI();
  }

  /* ---------- 跨标签页协调（独立标签页场景兜底） ---------- */
  if (bc) {
    bc.onmessage = (e) => {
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
    if (document.hidden) pauseLocal();
    else if (!read().userPaused) host();
  });
  window.addEventListener("focus", () => {
    if (audio.paused && !read().userPaused) host();
  });

  setInterval(() => {
    if (read().owner === tabId && !audio.paused) {
      write({ t: calcTarget(), playing: true, userPaused: false });
    }
  }, 1000);

  document.addEventListener("pointerdown", () => {
    if (armed && audio.paused && !read().userPaused) { armed = false; host(true); }
  });
  if (avatar) avatar.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });

  /* ---------- 启动 ---------- */
  if (!document.getElementById("enterBtn")) host();
  else syncUI();

  window.SkyMusic = { host, pause, resume, toggle, syncUI, duck, unduck };
})();
