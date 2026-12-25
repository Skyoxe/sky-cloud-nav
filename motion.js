/* ============================================================
 * 夏夏动效库 · 轻量指针/触摸驱动 20261225b
 * 折射高光(23-card-pricing) + 磁吸(01-rm11-04) + 果冻弹入
 * 桌面：指针跟随高光 + 磁吸；手机：按下触点高光 + 滑动弹入
 * rAF 节流、无常驻循环；不触碰音频/教程/滚动逻辑。
 * ============================================================ */
(() => {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;

  const fine = matchMedia("(hover: hover) and (pointer: fine)").matches;
  const SEL = ".card, .download-card, .card-links a, .card-links button, .enter";
  const MAG_SEL = ".card-links a, .card-links button, .download-card";

  /* ---------- A. 折射高光 + 磁吸 ---------- */
  let active = null;
  let pending = null;
  let raf = 0;
  let fadeTimer = 0;

  function clear(el) {
    if (!el) return;
    el.classList.remove("is-glint");
    el.style.setProperty("--mx", "18%");
    el.style.setProperty("--my", "0%");
    el.style.setProperty("--prox", ".45");
    el.style.setProperty("--magx", "0px");
    el.style.setProperty("--magy", "0px");
  }

  function apply() {
    raf = 0;
    if (!pending) return;
    const { el, x, y } = pending;
    const r = el.getBoundingClientRect();
    const px = Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100));
    const py = Math.max(0, Math.min(100, ((y - r.top) / r.height) * 100));
    el.style.setProperty("--mx", px.toFixed(1) + "%");
    el.style.setProperty("--my", py.toFixed(1) + "%");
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
    /* 桌面：指针跟随高光 + 磁吸 */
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

  /* ---------- B. 滚动进入视口的果冻弹入（手机滑动可见） ---------- */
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

  /* 等进入主屏后再观察，避免开场就把视口外的动画播掉 */
  if (main.classList.contains("is-visible")) startReveal();
  else {
    const mo = new MutationObserver(() => {
      if (main.classList.contains("is-visible")) { mo.disconnect(); startReveal(); }
    });
    mo.observe(main, { attributes: true, attributeFilter: ["class"] });
  }
})();
