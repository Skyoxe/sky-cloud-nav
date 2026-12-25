/* ============================================================
 * 夏夏动效库 · 轻量指针驱动 20261225a
 * 折射高光(23-card-pricing) + 磁吸(01-rm11-04)
 * 仅在桌面精确指针设备启用，rAF 节流、无常驻循环；
 * 不触碰音频/教程/滚动逻辑，手机端零开销。
 * ============================================================ */
(() => {
  const fine = matchMedia("(hover: hover) and (pointer: fine)");
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  if (!fine.matches || reduce.matches) return;

  const SEL = ".card, .download-card, .card-links a, .card-links button";
  const MAG_SEL = ".card-links a, .card-links button, .download-card";
  let active = null;   /* 当前高亮元素 */
  let pending = null;  /* 下一帧待处理的指针坐标 */
  let raf = 0;

  function clear(el) {
    if (!el) return;
    el.classList.remove("is-glint");
    el.style.setProperty("--prox", ".55");
    el.style.setProperty("--magx", "0px");
    el.style.setProperty("--magy", "0px");
  }

  function apply() {
    raf = 0;
    if (!pending) return;
    const { el, x, y } = pending;
    const r = el.getBoundingClientRect();
    /* 折射高光：指针相对元素的百分比位置 */
    const px = Math.max(0, Math.min(100, ((x - r.left) / r.width) * 100));
    const py = Math.max(0, Math.min(100, ((y - r.top) / r.height) * 100));
    el.style.setProperty("--mx", px.toFixed(1) + "%");
    el.style.setProperty("--my", py.toFixed(1) + "%");
    el.style.setProperty("--prox", "1");
    el.classList.add("is-glint");
    /* 磁吸：指针越偏离中心，位移越明显，但限制在 5px 内，避免抖动 */
    if (el.matches(MAG_SEL)) {
      const dx = (x - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (y - (r.top + r.height / 2)) / (r.height / 2);
      el.style.setProperty("--magx", (Math.max(-1, Math.min(1, dx)) * 4).toFixed(2) + "px");
      el.style.setProperty("--magy", (Math.max(-1, Math.min(1, dy)) * 3).toFixed(2) + "px");
    }
  }

  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const el = e.target.closest(SEL);
    if (el !== active) { clear(active); active = el; }
    if (!el) return;
    pending = { el, x: e.clientX, y: e.clientY };
    if (!raf) raf = requestAnimationFrame(apply);
  }, { passive: true });

  document.addEventListener("pointerleave", () => { clear(active); active = null; }, { passive: true });
})();
