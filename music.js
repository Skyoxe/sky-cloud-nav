/* ============================================================
 * Sky·光遇 · 背景音乐（跨页面无缝续播）20261207x
 * 首页与教程页共用：同一时刻只有一个页面发声，切换时精确接力，
 * 进度连续、不从头播；点头像暂停/继续；不退出网站音乐一直开着。
 * 本版修复：元数据未就绪时进度被写成 0 导致重播、双页同时发声卡顿。
 * ============================================================ */
(function () {
  "use strict";
  const audio = document.getElementById("bgm");
  if (!audio) return;

  const avatar = document.getElementById("avatarMusic");
  /* 换用全新键名，彻底隔离旧版页面残留的错误状态（旧版曾把进度写 0） */
  const KEY = "sky_bgm_state_v2";
  const CH = "sky_bgm_channel_v2";
  const tabId = Math.random().toString(36).slice(2) + Date.now();
  let bc = null;
  try { if (window.BroadcastChannel) bc = new BroadcastChannel(CH); } catch (_) {}

  let starting = false;   /* 接管流程进行中，防重入 */
  let armed = false;      /* 自动播放被拦截，等首次交互重试 */
  let metaWait = null;    /* 等待元数据的单次监听 */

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
  /* 目标进度：duration 未知时保留已存 t，绝不返回 0 —— 这是重播的根因 */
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
  /* 写入预先算好的 target，而不是异步读到的 audio.currentTime：
     seek 期间 currentTime 可能还是旧值，写它会导致下一页进度回退 */
  function startPlay(target) {
    let p = null;
    try { p = audio.play(); } catch (_) { p = null; }
    const ok = () => {
      starting = false;
      armed = false;
      const d = dur();
      write({ playing: true, userPaused: false, owner: tabId,
              t: (typeof target === "number" && target >= 0) ? target
                 : (d > 0 ? (audio.currentTime % d) : audio.currentTime) });
      syncUI();
    };
    const fail = () => { starting = false; armed = true; syncUI(); };
    if (p && typeof p.then === "function") p.then(ok, fail);
    else if (p === null) fail();
    else ok();
  }

  function doHost(force) {
    if (starting) return;
    const s = read();
    if (s.userPaused && !force) { pauseLocal(); return; }

    /* 尽早通知其它页让位，避免两页同时出声造成切换卡顿 */
    if (bc) bc.postMessage({ type: "host", tab: tabId, owner: tabId });

    /* duration 未就绪：等元数据，期间绝不写共享进度（否则会被写成 0） */
    if (dur() <= 0) {
      if (!metaWait) {
        metaWait = { timer: 0 };
        const go = () => {
          const w = metaWait; metaWait = null;
          if (w) { clearTimeout(w.timer); audio.removeEventListener("loadedmetadata", go); audio.removeEventListener("canplay", go); }
          if (dur() <= 0) {
            /* 兜底：元数据始终拿不到，用已存进度直接播，绝不归零 */
            starting = true;
            startPlay(calcTarget());
          } else {
            doHost(force);
          }
        };
        audio.addEventListener("loadedmetadata", go);
        audio.addEventListener("canplay", go);
        metaWait.timer = setTimeout(go, 5000);
      }
      return;
    }

    starting = true;
    const target = calcTarget();
    /* seek 是异步的：等 seeked 后再播，避免从 0 闪一下 */
    if (Math.abs(audio.currentTime - target) > 0.25) {
      let done = false;
      let seekTimer = 0;
      const begin = () => {
        if (done) return;
        done = true;
        clearTimeout(seekTimer);
        audio.removeEventListener("seeked", begin);
        startPlay(target);
      };
      audio.addEventListener("seeked", begin);
      try { audio.currentTime = target; } catch (_) { begin(); return; }
      seekTimer = setTimeout(begin, 900);
    } else {
      startPlay(target);
    }
  }

  function host(force) { if (!starting) doHost(force); }

  function pause() {
    write({ t: audio.currentTime, playing: false, userPaused: true });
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

  /* 页面卸载：立刻保存精确进度，并停掉本页音频，避免两页同时出声 */
  window.addEventListener("pagehide", () => {
    write({ t: calcTarget(), playing: !read().userPaused, owner: tabId });
    pauseLocal();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) pauseLocal();
    else if (!read().userPaused) host();
  });
  window.addEventListener("focus", () => { if (audio.paused && !read().userPaused) host(); });

  /* 只有当前 owner 写进度，避免多页互相覆盖。
     用 calcTarget()（基于时间戳的理论进度）而非 audio.currentTime：
     在 seek 未完成或浏览器兼容性导致 currentTime 暂为 0 时也不会把进度写回 0 */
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

  /* 教程页无进入按钮：立即接管（内部等元数据）；首页由进入主屏触发 */
  if (!document.getElementById("enterBtn")) host();
  else syncUI();

  window.SkyMusic = { host, pause, resume, toggle, syncUI };
})();
