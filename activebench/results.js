/* Motion for the results and the video (page.js uses it as window.ABMotion): entrance animations that play once when
   a panel scrolls into view, a count-up, and folds (a button with aria-expanded that opens a region with a short
   height and fade transition). With prefers-reduced-motion: reduce, everything shows its final state at once. */
window.ABMotion = (function () {
  'use strict';
  const mq = window.matchMedia ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const still = () => !!(mq && mq.matches) || !Element.prototype.animate;
  const EASE = 'cubic-bezier(.2, .7, .2, 1)', POP = 'cubic-bezier(.34, 1.45, .64, 1)';

  /* run fn once, when node is first seen (at least `share` of it in the viewport) */
  const onVisible = (node, fn, share = .3) => {
    if (!node || !('IntersectionObserver' in window)) { fn(); return; }
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold: share });
    io.observe(node);
  };

  /* a stage: animations created paused at their first frame (so the panel waits in its start state), played together */
  const stage = () => {
    let list = [], calls = [], played = false;
    return {
      get played() { return played; },
      add(node, frames, opt = {}) {
        if (still() || !node) return null;
        const a = node.animate(frames, Object.assign({ easing: EASE, fill: 'backwards' }, opt));
        if (played) return a;
        a.pause(); list.push(a); return a;
      },
      then(fn) { if (played || still()) fn(); else calls.push(fn); },
      play() { played = true; list.forEach(a => a.play()); calls.forEach(f => f()); list = []; calls = []; },
      reset() { list.forEach(a => a.cancel()); list = []; calls = []; played = false; },
    };
  };

  /* write numbers from 0 up to `to` into node.textContent, with the same easing as the rings */
  const countUp = (node, to, { dur = 800, delay = 0, text = v => String(Math.round(v)) } = {}) => {
    if (still() || to == null) { node.textContent = text(to); return; }
    node.textContent = text(0);
    const t0 = performance.now() + delay, ease = t => 1 - Math.pow(1 - t, 3);
    const step = now => { const t = Math.min(1, Math.max(0, (now - t0) / dur)); node.textContent = text(to * ease(t)); if (t < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  };

  /* a fold: root holds .fold-btn (aria-expanded, aria-controls) and .fold-body (hidden while closed) */
  const fold = (root, { onToggle } = {}) => {
    const btn = root.querySelector('.fold-btn'), body = root.querySelector('.fold-body');
    let open = btn.getAttribute('aria-expanded') === 'true', anim = null;
    body.hidden = !open; root.classList.toggle('open', open);
    const set = (want, { instant = false } = {}) => {
      if (want === open) return;
      const from = anim || !body.hidden ? body.getBoundingClientRect().height : 0;
      if (anim) { anim.cancel(); anim = null; }
      open = want; btn.setAttribute('aria-expanded', String(open)); root.classList.toggle('open', open);
      if (onToggle) onToggle(open);
      body.hidden = false;
      if (instant || still()) { body.hidden = !open; return; }
      body.classList.add('moving');
      const to = open ? body.scrollHeight : 0;
      anim = body.animate([{ height: from + 'px', opacity: open ? 0 : 1 }, { height: to + 'px', opacity: open ? 1 : 0 }],
        { duration: open ? 340 : 240, easing: EASE });
      anim.onfinish = () => { anim = null; body.classList.remove('moving'); body.hidden = !open; };
    };
    btn.addEventListener('click', () => set(!open));
    return { set, get open() { return open; }, root, btn, body };
  };

  return { still, onVisible, stage, countUp, fold, EASE, POP };
})();
