/* The first screen (hero.css): beside the title a camera film of one scene with its people and objects moving, the
   picture of what this work is about. The numbers of the two parts and of the TL;DR are read from the data, so that
   they follow the tables.

   The film is one of the fly-throughs of assets/flythrough (window.ABFlythrough; the scene is the setting
   "teaser_scene", at D3). Its poster is there with the first paint; the film itself is fetched after the page has
   loaded and takes over at the poster's frame, muted, while the first screen is in sight and the tab is visible.
   With reduced motion or a data-saving connection, or where the browser does not start it, the poster waits for the
   play button. One button plays and pauses. */
window.ABHero = (function () {
  'use strict';
  const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const hero = document.getElementById('hero');
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else n.setAttribute(k, v); }
    for (const kid of kids.flat()) if (kid != null) n.append(kid); return n; };

  /* out of sight, or in a hidden tab: the animations of the first screen stop where they are */
  let seen = true; const watchers = [];
  if (hero && 'IntersectionObserver' in window) {
    const set = () => { hero.toggleAttribute('data-idle', !seen || document.hidden); watchers.forEach(f => f()); };
    new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; set(); }).observe(hero);
    document.addEventListener('visibilitychange', set);
  }

  function film(AB) {
    const host = document.getElementById('hero-film'), films = (window.ABFlythrough || {}).scenes || {}, site = AB.site || {};
    const key = films[site.teaser_scene] ? site.teaser_scene : Object.keys(films)[0], e = key && films[key], level = e && (e.levels[site.teaser_level || 'd3'] ? (site.teaser_level || 'd3') : Object.keys(e.levels).pop()), f = e && e.levels[level];
    if (!host || !f) { if (hero) hero.classList.add('nofilm'); return; }
    const scene = (AB.scenes || []).find(s => s.key === key) || {}, name = (site.scene_names || {})[key] || scene.label || key, d = (scene.distractors || {})[level];
    const words = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const poster = el('img', { class: 'hf-poster', src: f.poster, alt: '', decoding: 'async', fetchpriority: 'high' });
    const video = el('video', { class: 'hf-video', 'aria-hidden': 'true', tabindex: '-1', preload: 'auto', muted: '', playsinline: '', loop: '' }); video.muted = true;
    const tag = el('span', { class: 'sf-tag' }, el('b', { text: name + ' · ' + level.toUpperCase() }),
      d ? el('span', { class: 'counts' }, el('span', {}, el('i', { class: 'p' }), String(d.people ?? 0)), el('span', {}, el('i'), String(d.objects ?? 0))) : null);
    const play = el('button', { class: 'rp-play hf-play', type: 'button' });
    const more = el('a', { class: 'hf-more', href: '#scenes', text: (AB.scenes || []).length ? WORDS[(AB.scenes || []).length] + ' scenes, ' + WORDS[(AB.levels || []).length] + ' levels' : 'the scenes' });
    const view = el('div', { class: 'hf-view', role: 'img', 'aria-label': 'Camera film through the ' + name + ' at level ' + level.toUpperCase() + (d ? ', with its ' + words(d.people ?? 0, 'person', 'people') + ' and ' + words(d.objects ?? 0, 'moving object', 'moving objects') : '')
      + '. The camera path was made for this film; it is not a flight of a method.' }, poster, video);
    host.append(view, tag, more, play); host.hidden = false;
    const s = { wanted: !matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection || {}).saveData, loaded: false, ready: false };
    const playing = () => s.ready && !video.paused;
    const dress = () => { const on = playing(); play.dataset.state = on ? 'playing' : 'paused'; play.setAttribute('aria-label', on ? 'Pause the camera film' : 'Play the camera film'); host.classList.toggle('resting', !on); };
    const start = () => { const p = video.play(); if (p && p.catch) p.catch(err => { if (err && err.name === 'NotAllowedError') { s.wanted = false; dress(); } }); };
    const sync = () => { const go = s.wanted && seen && !document.hidden;
      if (go && !s.loaded) { s.loaded = true; video.src = f.src; video.load(); }
      if (s.ready) { if (go && video.paused) start(); else if (!go && !video.paused) video.pause(); }
      dress(); };
    video.addEventListener('loadedmetadata', () => { video.currentTime = Math.min(e.poster_s || 0, Math.max(0, (video.duration || 0) - .1)); });      // from the poster's frame
    ['seeked', 'canplay'].forEach(ev => video.addEventListener(ev, () => { if (s.ready || video.seeking || video.readyState < 2) return; s.ready = true; host.classList.add('live'); sync(); }));
    ['playing', 'pause'].forEach(ev => video.addEventListener(ev, dress));
    video.addEventListener('error', () => { if (!video.getAttribute('src')) return; s.wanted = false; s.loaded = s.ready = false; host.classList.remove('live'); dress(); });
    const toggle = () => { s.wanted = !playing(); sync(); };
    play.addEventListener('click', toggle); view.addEventListener('click', toggle);
    watchers.push(sync);
    if (document.readyState === 'complete') sync(); else { dress(); addEventListener('load', sync, { once: true }); }      // the film after the page itself
  }

  function init(AB) {
    const methods = AB.methods || [], ours = methods.find(m => m.ours) || {}, main = ours.main || {}, abstract = (AB.paper || {}).abstract || '';
    const flights = methods.reduce((s, m) => s + (Number((m.main || {}).flights) || 0), 0), overhead = abstract.match(/(\d+)\s*[–-]\s*(\d+)\s*×/);
    const values = {
      scenes: (AB.scenes || []).length || null, levels: (AB.levels || []).length || null, methods: methods.length || null, flights: flights || null,
      'methods-word': WORDS[methods.length] || null, psnr: main.psnr != null ? Number(main.psnr).toFixed(2) : null, coverage: main.coverage != null ? Number(main.coverage).toFixed(1) : null,
      overhead: overhead ? overhead[1] + '–' + overhead[2] + '×' : null };
    document.querySelectorAll('#hero [data-ab], #tldr [data-ab]').forEach(n => { const v = values[n.dataset.ab]; if (v != null) n.textContent = v; });
    const box = document.getElementById('abstract'); if (box && !abstract) box.hidden = true;
    film(AB);
  }
  return { init };
})();
