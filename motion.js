/* ============================================================
 * 夏夏动效库 · 轻量指针/触摸驱动 20261226c（高刷流畅版）
 * 折射高光改为「固定渐变 + translate3d 位移」纯合成层，
 * 只改 transform / opacity，零逐帧重绘(paint)，自适应 60/90/120Hz。
 * 桌面：指针跟随高光 + 磁吸；手机：按下触点高光 + 滚动果冻弹入。
 * rAF 节流、无常驻循环；不触碰音频/教程/滚动逻辑。
 * ============================================================ */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;

  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const SEL = ".card, .download-card, .card-links a, .card-links button, .enter";
  const MAG_SEL = ".card-links a, .card-links button, .download-card";
  /* 与 style.css 中高光伪元素的尺寸保持一致，用于把亮斑中心对齐触点 */
  const GLINT_W = 260, GLINT_H = 180;

  let active = null;
  let pending = null;
  let raf = 0;
  let fadeTimer = 0;

  function clear(el) {
    if (!el) return;
    el.classList.remove("is-glint");
    el.style.setProperty("--prox", ".45");
    el.style.setProperty("--magx", "0px");
    el.style.setProperty("--magy", "0px");
  }

  function apply() {
    raf = 0;
    if (!pending) return;
    const { el, x, y } = pending;
    const r = el.getBoundingClientRect();
    /* 亮斑中心对齐触点：只写 transform 变量，绝不改渐变坐标 */
    const gx = (x - r.left) - GLINT_W / 2;
    const gy = (y - r.top) - GLINT_H / 2;
    el.style.setProperty("--gx", gx.toFixed(1) + "px");
    el.style.setProperty("--gy", gy.toFixed(1) + "px");
    el.style.setProperty("--prox", "1");
    el.classList.add("is-glint");
    if (fine && el.matches(MAG_SEL)) {
      const dx = (x - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (y - (r.top + r.height / 2)) / (r.height / 2);
      el.style.setProperty("--magx", (Math.max(-1, Math.min(1, dx)) * 4).toFixed(2) + "px");
      el.style.setProperty("--magy", (Math.max(-1, Math.min(1, dy)) * 3).toFixed(2) + "px");
    }
  }

  if (fine) {
    /* 桌面：指针跟随高光 + 磁吸（rAF 节流，每帧最多一次） */
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType !== "mouse") return;
      const el = e.target.closest(SEL);
      if (el !== active) { clear(active); active = el; }
      if (!el) return;
      pending = { el, x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
    document.addEventListener("pointerleave", () => { clear(active); active = null; }, { passive: true });
  } else {
    /* 手机：按下瞬间在触点亮起折射高光，抬起后渐隐；不监听 move，绝不干扰滚动 */
    document.addEventListener("pointerdown", (e) => {
      const el = e.target.closest(SEL);
      if (!el) return;
      clearTimeout(fadeTimer);
      active = el;
      pending = { el, x: e.clientX, y: e.clientY };
      if (!raf) raf = requestAnimationFrame(apply);
    }, { passive: true });
    const fade = () => {
      clearTimeout(fadeTimer);
      fadeTimer = setTimeout(() => { clear(active); active = null; }, 320);
    };
    document.addEventListener("pointerup", fade, { passive: true });
    document.addEventListener("pointercancel", fade, { passive: true });
  }

  /* ---------- 滚动进入视口的果冻弹入（手机滑动可见） ---------- */
  if (!("IntersectionObserver" in window)) return;
  const main = document.getElementById("main");
  if (!main) return;

  function startReveal() {
    const targets = document.querySelectorAll(".notice, .download-card, .about");
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        en.target.classList.add("reveal-in");
        io.unobserve(en.target);
      }
    }, { root: main, threshold: 0.12 });
    targets.forEach((t) => io.observe(t));
  }

  if (main.classList.contains("is-visible")) startReveal();
  else {
    const mo = new MutationObserver(() => {
      if (main.classList.contains("is-visible")) { mo.disconnect(); startReveal(); }
    });
    mo.observe(main, { attributes: true, attributeFilter: ["class"] });
  }
})();
