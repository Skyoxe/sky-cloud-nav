/* ============================================================
 * Sky·光遇 · 背景音乐（跨页面无缝续播）20261207v
 * 首页与教程页共用：同一时刻只有一个页面发声，切换时精确接力，
 * 进度连续、不从头播；点头像暂停/继续；不退出网站音乐一直开着。
 * ============================================================ */
(function () {
  "use strict";
  const audio = document.getElementById("bgm");
  if (!audio) return;

  const avatar = document.getElementById("avatarMusic");
  const KEY = "sky_bgm_state_v1";
  const CH = "sky_bgm_channel_v1";
  const tabId = Math.random().toString(36).slice(2) + Date.now();
  let yielding = false;      /* 让位导致的暂停：不改写全局状态 */
  let bc = null;
  try { if (window.BroadcastChannel) bc = new BroadcastChannel(CH); } catch (_) {}

  /* ---------- 头像 UI：跟随真实播放状态 ---------- */
  function syncUI() {
    if (!avatar) return;
    const playing = !audio.paused;
    avatar.classList.toggle("is-paused", !playing);
    avatar.setAttribute("aria-pressed", playing ? "true" : "false");
  }
  audio.addEventListener("play", syncUI);
  audio.addEventListener("pause", syncUI);

  /* ---------- 共享状态读写 ---------- */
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
  function durationOK() { return isFinite(audio.duration) && audio.duration > 0; }
  /* 依上次进度 + 流逝时间推算当前应处位置（playing 且未暂停时才累加） */
  function effectiveTime() {
    const s = read();
    let t = Number(s.t) || 0;
    if (s.playing && !s.userPaused) {
      const ts = Number(s.ts) || Date.now();
      t += Math.max(0, Date.now() - ts) / 1000;
    }
    return t;
  }

  /* ---------- 播放控制 ---------- */
  let pendingHost = null;    /* 元数据未就绪时排队的接管请求 */
  let armed = false;         /* 自动播放被拦截，等首次交互重试 */

  function doHost(force) {
    const s = read();
    if (s.userPaused && !force) {
      if (!audio.paused) { yielding = true; audio.pause(); }
      syncUI();
      return;
    }
    yielding = false;
    /* 精确 seek 到共享进度后再播，确保"接着放"而非从 0 开始 */
    if (durationOK()) {
      const target = effectiveTime() % audio.duration;
      try { if (Math.abs(audio.currentTime - target) > 0.3) audio.currentTime = target; }
      catch (_) {}
    }
    const p = audio.play();
    if (p && typeof p.catch === "function") p.catch(() => { armed = true; });
    write({ playing: true, userPaused: false, owner: tabId, t: audio.currentTime });
    syncUI();
    if (bc) bc.postMessage({ type: "host", tab: tabId, owner: tabId });
  }

  function host(force) {
    /* 元数据未就绪：排队等 loadedmetadata，避免 duration 未知而从 0 播 */
    if (audio.readyState < 1) {
      pendingHost = { force: !!force };
      try { audio.load(); } catch (_) {}
      return;
    }
    doHost(force);
  }

  function onMetaReady() {
    if (pendingHost) { const f = pendingHost; pendingHost = null; doHost(f.force); }
  }
  audio.addEventListener("loadedmetadata", onMetaReady);
  audio.addEventListener("canplay", onMetaReady);

  /* 让出播放权：写真实进度但不改全局 playing/userPaused */
  function yield_() {
    if (audio.paused) return;
    yielding = true;
    write({ t: audio.currentTime, playing: true });
    audio.pause();
  }

  /* 切后台不立刻停：给另一页面接管留时间，消除切换空档 */
  let yieldTimer = 0;
  function cancelYield() { if (yieldTimer) { clearTimeout(yieldTimer); yieldTimer = 0; } }
  function scheduleYield() {
    if (audio.paused) return;
    cancelYield();
    yieldTimer = setTimeout(() => { yieldTimer = 0; yield_(); }, 900);
  }

  function pause() {
    cancelYield();
    write({ t: audio.currentTime, playing: false, userPaused: true });
    if (!audio.paused) { yielding = true; audio.pause(); }
    if (bc) bc.postMessage({ type: "pause" });
    syncUI();
  }
  function resume() {
    write({ userPaused: false, playing: true });
    host(true);
    if (bc) bc.postMessage({ type: "resume" });
  }
  function toggle() { if (audio.paused) resume(); else pause(); }

  /* ---------- 跨页协调 ---------- */
  if (bc) {
    bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "host" && m.tab !== tabId) {
        cancelYield();
        yield_();                       /* 收到接管信号才让位 */
      } else if (m.type === "pause") {
        if (read().userPaused) write({ userPaused: true, playing: false });
        if (!audio.paused) { yielding = true; audio.pause(); }
      } else if (m.type === "resume") {
        if (read().userPaused) { write({ userPaused: false }); host(true); }
      }
    };
  }
  /* storage 事件兜底（BroadcastChannel 不可用时） */
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY || !e.newValue) return;
    try {
      const s = JSON.parse(e.newValue);
      if (s.userPaused) {
        if (!audio.paused) { yielding = true; audio.pause(); }
      } else if (s.owner && s.owner !== tabId && !audio.paused) {
        cancelYield();
        yield_();
      }
    } catch (_) {}
  });

  /* 页面切换焦点 / 可见性：当前页面接管播放（尊重全局暂停） */
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) scheduleYield();
    else { cancelYield(); if (!read().userPaused) host(); }
  });
  window.addEventListener("focus", () => { cancelYield(); if (audio.paused && !read().userPaused) host(); });

  /* 定期保存进度，供切换时无缝续播 */
  setInterval(() => { if (!audio.paused) write({ t: audio.currentTime, playing: true, userPaused: false }); }, 1000);

  /* 自动播放被拦截：首次点击任意处恢复 */
  document.addEventListener("pointerdown", () => {
    if (armed && audio.paused && !read().userPaused) { armed = false; host(true); }
  });

  /* 点头像切换播放/暂停 */
  if (avatar) {
    avatar.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });
  }

  /* 教程页（无进入按钮）：元数据就绪后接管；首页由进入主屏触发 */
  const hasEnter = !!document.getElementById("enterBtn");
  if (!hasEnter) {
    if (audio.readyState >= 1) host();        /* 已就绪立即接管 */
    else host();                               /* host() 内部会排队等元数据 */
  } else syncUI();

  window.SkyMusic = { host, pause, resume, toggle, syncUI };
})();
