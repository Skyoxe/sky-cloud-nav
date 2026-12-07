/* ============================================================
 * Sky·光遇 · 背景音乐（跨页面无缝续播）20261207z
 * 首页与教程页共用：同一时刻只有一个页面发声；切页精确接力、进度连续、
 * 不从头重播；点头像暂停/继续；进入即播。
 * 本版修复：新标签页打开教程时，先等音频就绪并定位到续播点后再出声，
 *           杜绝「先从头响一下、再跳过去」的重新播放感。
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
  /* 目标进度：duration 未知时保留已存 t，绝不返回 0（避免从头重播） */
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

    /* 尽早通知其它页让位，避免两页同时出声造成卡顿 */
    if (bc) bc.postMessage({ type: "host", tab: tabId, owner: tabId });

    starting = true;
    const target = calcTarget();

    /* 先写共享进度（用理论值，不依赖音频异步状态） */
    write({ playing: true, userPaused: false, owner: tabId, t: target });

    /* 关键：在出声之前把进度定位到续播点。
       若音频元数据尚未就绪，先等就绪再定位再播；
       这样绝不会「先从头响一下再跳过去」，即不会再有重新播放感。 */
    const launch = () => {
      let d = dur();
      let want = d > 0 ? (target % d) : target;
      /* seek 到续播点；等 seeked 再 play，确保从正确位置出声 */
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
        var seekTimer = setTimeout(begin, 700); /* seeked 丢失兜底 */
      } else {
        begin();
      }
    };

    if (dur() > 0) {
      launch();
    } else {
      /* 元数据未就绪：等它就绪（新标签页首次加载，同源音频通常很快） */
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
      var loadTimer = setTimeout(go, 4000); /* 极端兜底，避免永久等待 */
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

  /* ---------- 跨页协调 ---------- */
  if (bc) {
    bc.onmessage = (e) => {
      const m = e.data || {};
      if (m.type === "host" && m.tab !== tabId) {
        pauseLocal();                       /* 立即让位，不等延迟 */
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

  /* 页面卸载：立刻保存进度，并停掉本页音频，避免两页同时出声 */
  window.addEventListener("pagehide", () => {
    write({ t: calcTarget(), playing: !read().userPaused, owner: tabId });
    pauseLocal();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseLocal();
    else if (!read().userPaused) host();
  });
  window.addEventListener("focus", () => { if (audio.paused && !read().userPaused) host(); });

  /* 只有当前 owner 写进度，用理论进度避免 seek 期间读到旧值写回 */
  setInterval(() => {
    if (read().owner === tabId && !audio.paused) {
      write({ t: calcTarget(), playing: true, userPaused: false });
    }
  }, 1000);

  /* 自动播放被拦截：首次点击任意处恢复 */
  document.addEventListener("pointerdown", () => {
    if (armed && audio.paused && !read().userPaused) { armed = false; host(true); }
  });

  if (avatar) avatar.addEventListener("click", (e) => { e.stopPropagation(); toggle(); });

  /* 教程页无进入按钮：立即接管；首页由进入主屏触发 */
  if (!document.getElementById("enterBtn")) host();
  else syncUI();

  window.SkyMusic = { host, pause, resume, toggle, syncUI };
})();
