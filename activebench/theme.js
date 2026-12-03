/* Light and dark theme. The colours are tokens on :root in page.css; their dark values apply when the system asks for
   dark, or when the visitor chose dark with the button in the header. A choice is kept in localStorage ("ab-theme")
   and put on <html data-theme> by one line in <head> before the first paint (build.py). Choosing the theme the system
   has anyway forgets the choice: the page then follows the system again. Canvas and WebGL code has no cascade, so it
   reads tokens here (looked up once per theme, not per frame) and redraws when ABTheme.on calls it. */
window.ABTheme = (function () {
  'use strict';
  const KEY = 'ab-theme', root = document.documentElement, mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const valid = v => (v === 'light' || v === 'dark' ? v : null);
  const read = () => { try { return valid(localStorage.getItem(KEY)); } catch (e) { return null; } };
  const write = v => { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) { /* no storage: the choice lasts for this visit */ } };
  const system = () => (mq && mq.matches ? 'dark' : 'light');
  const mode = () => valid(root.getAttribute('data-theme')) || system();
  const put = v => { if (v) root.setAttribute('data-theme', v); else root.removeAttribute('data-theme'); };

  /* tokens for canvas and WebGL: the value of a custom property of :root, and its red, green and blue */
  let cache = new Map(), last = mode();
  const css = name => { let v = cache.get(name); if (v === undefined) cache.set(name, v = getComputedStyle(root).getPropertyValue(name).trim()); return v; };
  const rgb = name => { const key = name + ' rgb'; let v = cache.get(key);
    if (!v) { const h = css(name).replace('#', ''), x = h.length === 3 ? h.replace(/./g, '$&$&') : h; cache.set(key, v = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16))); }
    return v; };
  /* a method's colour: the data's in light; in dark the token --m-<key> where page.css has one (the data's colours are made for a white ground) */
  const token = m => '--m-' + String(m.key).replace(/[^\w-]/g, '-');
  const ink = m => 'var(' + token(m) + ', ' + m.color + ')';          // for a style attribute: follows the theme by itself
  const series = m => css(token(m)) || m.color;                       // for a canvas
  /* a plan picture: assets/plans/<scene>.webp in light, <scene>.dark.webp in dark (plans_dark.py) */
  const plan = src => (mode() === 'dark' ? src.replace(/(\.[a-z0-9]+)$/i, '.dark$1') : src);

  const subs = new Set(), button = () => document.getElementById('theme-toggle');
  let meta = null;
  function dress() {                                                   // the button names the theme it switches to; the browser's own bars take the ground
    const to = mode() === 'dark' ? 'light' : 'dark', b = button();
    if (b) { b.setAttribute('aria-label', 'Switch to the ' + to + ' theme'); b.title = 'Switch to the ' + to + ' theme'; }
    if (!meta) { meta = document.querySelector('meta[name="theme-color"]') || document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'theme-color' })); }
    meta.content = css('--bg');
  }
  function changed() {
    cache = new Map(); dress();
    const now = mode(); if (now === last) return; last = now;
    subs.forEach(f => { try { f(now); } catch (e) { console.error(e); } });
  }
  function choose(v) { if (v === system()) { write(null); put(null); } else { write(v); put(v); } changed(); }

  if (mq) { const f = () => { if (read() === system()) { write(null); put(null); } changed(); }; if (mq.addEventListener) mq.addEventListener('change', f); else mq.addListener(f); }
  new MutationObserver(changed).observe(root, { attributes: true, attributeFilter: ['data-theme'] });       // whoever sets it: this page, another tab, a host page
  addEventListener('storage', e => { if (e.key === KEY || e.key === null) put(read()); });
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#theme-toggle')) choose(mode() === 'dark' ? 'light' : 'dark'); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', dress); else dress();
  return { mode, dark: () => mode() === 'dark', css, rgb, ink, series, plan, choose, on: f => { subs.add(f); } };
})();
