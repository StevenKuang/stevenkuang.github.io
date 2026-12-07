/* ActiveBench project page: everything that depends on data is drawn from window.AB (data.js) or data.json; the
   flights are replayed by replay.js. Names, colours and the four states of a flight follow the video's legend.
   Colours are tokens of page.css: a state is var(--think) and so on, a method's colour is ABTheme.ink(method) (the
   data's colour in light, its token in dark), so that what is drawn here follows the theme without being drawn again. */
(async function () {
  'use strict';
  const AB = window.AB || await fetch('data.json').then(r => r.json());
  const R = window.ABReplay, Th = window.ABTheme, Sel = window.ABSel;
  const $ = (s, r = document) => r.querySelector(s);
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => {
    const n = attrs.svg ? document.createElementNS(NS, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'svg' || v == null || v === false) continue;
      if (k === 'text') n.textContent = v; else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f);
      else n.setAttribute(k, v);
    }
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) n.append(kid);
    return n;
  };
  const num = v => (v == null || v === '' || Number.isNaN(Number(v))) ? null : Number(v);
  const fmt = (v, d = 1) => num(v) == null ? '–' : num(v).toFixed(d);
  const site = AB.site || {}, M = AB.methods || [], levels = AB.levels || [], media = AB.media || {}, clips = media.clips || {};
  const order = site.scene_order || [], names = site.scene_names || {};
  const scenes = [...(AB.scenes || [])].sort((a, b) => (order.indexOf(a.key) + 1 || 99) - (order.indexOf(b.key) + 1 || 99));
  const sceneOf = k => scenes.find(s => s.key === k) || {}, sceneName = k => names[k] || sceneOf(k).label || k;
  const kindOf = k => sceneOf(k).kind === '3DGS' ? '3DGS' : 'mesh', chipOf = (k, l) => sceneName(k) + ' · ' + kindOf(k) + ' · ' + l.toUpperCase();
  const STATE = { thinking: 'var(--think)', refused: 'var(--refused)', waiting: 'var(--wait)' };
  const press = (host, test) => [...host.querySelectorAll('button')].forEach(b => b.setAttribute('aria-pressed', String(test(b))));
  const seg = (host, items, get, set) => {
    host.textContent = '';
    items.forEach(([key, label]) => host.append(el('button', { type: 'button', 'data-key': key, 'aria-pressed': String(get() === key), text: label, on: { click: () => { set(key); press(host, b => b.dataset.key === key); } } })));
  };
  /* a choice among many as one pill (a select): a method, the scope of a plot, a filter of a table */
  const pill = (label, items, get, set, name) => { const select = el('select', { 'aria-label': name || label, on: { change: e => set(e.target.value) } },
      items.map(it => Array.isArray(it[1]) ? el('optgroup', { label: it[0] }, it[1].map(([k, t]) => el('option', { value: k, text: t }))) : el('option', { value: it[0], text: it[1] })));
    select.value = get(); return el('label', { class: 'choice' }, label ? el('span', { text: label }) : null, select); };
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches, saving = !!(navigator.connection || {}).saveData;

  /* the page's one selection of scene and level (state.js). Every section that shows a cell carries the same picker:
     the scene as a select, the level as four chips ([data-pick] in page.html names the parts). A section far from
     the viewport takes a new selection when it comes near (nearby), so that a choice does not fetch the pictures of
     the whole page; its boxes keep their size meanwhile. */
  document.querySelectorAll('[data-pick]').forEach(host => {
    const parts = host.dataset.pick.split(' '), source = host.dataset.source || 'page'; host.classList.add('pick');
    const select = parts.includes('scene') ? pill('', scenes.map(s => [s.key, sceneName(s.key) + ' · ' + kindOf(s.key)]), () => Sel.get().scene, k => Sel.set({ scene: k }, source), 'Scene') : null;
    const chips = parts.includes('level') ? el('div', { class: 'levels', role: 'group', 'aria-label': 'Dynamic level' },
      levels.map(l => el('button', { type: 'button', 'data-key': l.key, text: l.label, title: l.text || '', on: { click: () => Sel.set({ level: l.key }, source) } }))) : null;
    const sync = () => { const now = Sel.get(); if (select) select.lastChild.value = now.scene; if (chips) press(chips, b => b.dataset.key === now.level); };
    host.append(...[select, chips].filter(Boolean)); sync(); Sel.on(sync);
  });
  const nearby = (node, apply) => {
    const s = { near: !('IntersectionObserver' in window), dirty: true };
    const run = () => { if (!s.near) { s.dirty = true; return; } s.dirty = false; apply(Sel.get()); };
    if (s.near) run(); else new IntersectionObserver(es => { s.near = es[es.length - 1].isIntersecting; if (s.near && s.dirty) run(); }, { rootMargin: '500px 0px' }).observe(node);
    Sel.on(run);
  };

  /* the header: the chapters as segments. A line runs down the page with the scroll position, from the top of the
     window at the start to its bottom at the end; a chapter is filled as far as the line has passed through it, and
     the chapter the line is in is the current one. The clock reads the same position as the time of one 300 s flight. */
  const clock = $('#clock-read'), arc = $('#budget-arc'), C = 2 * Math.PI * 72, bar = $('#topbar'), flightState = $('#flight-state');
  const chapters = [...document.querySelectorAll('.chapter[data-ch]')].map(node => ({ node, link: $('#chapters a[data-ch="' + node.dataset.ch + '"]') })).filter(c => c.link);
  let ticking = false;
  const tick = () => {
    ticking = false;
    const max = document.documentElement.scrollHeight - innerHeight, p = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 0, head = bar.offsetHeight, line = head + (innerHeight - head) * p;
    let current = null;
    chapters.forEach(c => { const r = c.node.getBoundingClientRect(); c.link.style.setProperty('--p', Math.min(1, Math.max(0, (line - r.top) / (r.height || 1))).toFixed(4)); if (line >= r.top - 1) current = c; });
    chapters.forEach(c => { if (c === current) c.link.setAttribute('aria-current', 'true'); else c.link.removeAttribute('aria-current'); });
    clock.textContent = 't = ' + Math.round(300 * p) + ' s';
    flightState.textContent = p > 0.995 ? '· landed' : '· in the air';          // the visit counter's line in the footer
  };
  const ask = () => { if (!ticking) { ticking = true; requestAnimationFrame(tick); } };
  addEventListener('scroll', ask, { passive: true }); addEventListener('resize', ask);
  if ('ResizeObserver' in window) new ResizeObserver(ask).observe(document.body);          // a fold opens, a picture arrives: the chapters move
  ['#drone-1', '#drone-2', '#drone-3'].forEach(id => { $(id).src = site.drone || 'assets/ui/drone.png'; });

  /* hero */
  const paper = AB.paper || {}, authors = $('#authors'), affil = $('#affil');
  if (site.anonymous || !(paper.authors || []).length) { authors.textContent = 'Anonymous authors'; affil.textContent = site.venue || ''; }
  else {
    paper.authors.forEach((a, i) => authors.append(el('span', {}, a.name, el('sup', { text: [...(a.affiliations || []), ...(a.marks || [])].join(',') })), i < paper.authors.length - 1 ? ', ' : ''));
    (paper.affiliations || []).forEach((a, i) => affil.append(el('span', {}, el('sup', { text: String(i + 1) }), a), i < paper.affiliations.length - 1 ? ' · ' : ''));
    [...(paper.author_notes || []), site.venue].filter(Boolean).forEach(t => affil.append(el('br'), t));
  }
  const links = site.links || {}, actions = $('#actions');
  (site.actions || [['Paper', links.paper], ['Supplement', links.supplement], ['Code', links.code], ['Data', links.data]]).forEach(([label, href, note]) =>
    actions.append(href ? el('a', { class: 'btn' + (label === 'Paper' ? '' : ' ghost'), href, text: label })
                        : el('span', { class: 'btn', 'aria-disabled': 'true' }, label, el('small', { text: note || 'with the release' }))));
  actions.append(el('a', { class: 'btn ghost', href: '#video', text: 'Video' }));
  $('#abstract-text').textContent = paper.abstract || '';
  if (window.ABHero) window.ABHero.init(AB);                                   // the film, the two parts and the TL;DR (hero.js)

  /* a benchmark with a live clock: one recorded flight of the selected scene and level, the method is the visitor's choice */
  if (R) {
    const solo = R.Solo($('#solo'), M, { method: site.solo_method || M[0].key, speed: 8, onTick: t => { arc.setAttribute('stroke-dasharray', (C * Math.max(.01, t / 300)).toFixed(1) + ' ' + C.toFixed(1)); $('#budget-text').textContent = Math.round(t) + ' s'; } });
    nearby($('#clock'), now => solo.show(now.scene, now.level).catch(() => {}));
    const task = R.SceneView($('#task-view'), { bare: true, speed: 8 });
    nearby($('#benchmark'), now => task.show(now.scene, now.level).catch(() => {}));
  }

  /* inputs: what the chosen method reads */
  const inputLabels = Object.fromEntries(Object.entries(AB.input_labels || {}).filter(([, v]) => typeof v === 'string'));
  const raw = (m, k) => (m.inputs || {})[k], uses = (m, k) => { const v = raw(m, k); return !(v == null || v === false || v === 'none'); };
  const boxWord = v => v === 'gt' ? 'GT box' : v === 'generic' ? '40 m box' : String(v);
  const ours = M.find(m => m.ours) || M[M.length - 1], inSel = { key: ours.key }, inArt = $('#inputs-art');
  const drawInputs = () => {
    const m = M.find(x => x.key === inSel.key); inArt.textContent = ''; inArt.style.setProperty('--m', m.ours ? 'var(--raum)' : 'var(--think)');
    [['RGB', true, null], ['IMU', uses(m, 'imu'), null], ['GT poses', uses(m, 'gt_pose'), null], ['GT depth', uses(m, 'gt_depth'), null],
     ['scene box', uses(m, 'scene_box'), raw(m, 'scene_box') === 'generic' ? 'generic, 40 m' : raw(m, 'scene_box') === 'gt' ? 'ground truth' : null]].forEach(([label, on, sub]) =>
      inArt.append(el('span', { class: 'in ' + (on ? 'on' : 'off') }, el('b', { text: label }), el('small', { text: on ? (sub || 'given') : 'not given' }))));
  };
  $('#pick-inputs').append(pill('Method', M.map(m => [m.key, m.label]), () => inSel.key, k => { inSel.key = k; drawInputs(); }));
  drawInputs();

  /* diagrams: point at a part or select it, read what it does */
  const DIA = {
    episode: 'Episode: a scene, the distractors of its level, a takeoff pose, 300 s, and the limits of the drone.',
    heldout: 'Held-out views: every reconstruction is scored on them, against the scene without distractors.',
    clock: 'One clock: the scene, the sensors and the drone keep running while a method computes.',
    scene: 'Scene: people and objects follow authored routes; D1 to D3 add more of them.',
    sensors: 'Sensors: an RGB camera at 10 Hz and an IMU at 100 Hz.',
    safety: 'Safety check: a motion that would hit the scene or a distractor is refused as a whole; the method is told and plans again.',
    rgbimu: 'RGB + IMU: the sensor inputs; a method receives those it declares.',
    optional: 'Optional inputs: ground-truth poses, depth or the scene box, given only when declared and reported with the scores.',
    action: 'Action: a target pose or a timed trajectory. While none executes, the drone hovers.',
    accept: 'Accept / reject: the safety check’s answer to each command.',
    method: 'Method: runs in its own process, behind one adapter.',
    declares: 'Declares its inputs: what a method reads is part of its result.',
    quality: 'Image quality: PSNR, SSIM and LPIPS on the held-out views, for a common backend trained on the method’s images and for the method’s own map.',
    coverage: 'Coverage: the share of the reference surface that the flight observed.',
    w: 'Thinking overhead W: seconds the drone stands still for the method per second in motion.',
    rgb: 'RGB at 10 Hz: the only image input.', imu: 'IMU at 100 Hz: the only other input.',
    slam: 'Visual-inertial SLAM: tracks the camera from RGB and IMU and gives each pixel a reliability weight w.',
    map: 'Gaussian map: built from the keyframes; a pixel with low reliability neither seeds the map nor pulls on it.',
    views: 'View planning: ranks view goals by what the map still renders poorly or has not observed.',
    depth: 'Mono depth: depth predicted from the current image, in the scale of the estimated poses.',
    grid: 'Evidence grid: free and occupied space around the drone, from the recent depth.',
    route: 'Route to goal: admits the first goal whose route keeps the drone body clear, issues a timed trajectory, and checks it again every 0.5 s.' };
  [['#dia-bench', '#note-bench', 'clock'], ['#dia-raum', '#note-raum', 'slam']].forEach(([root, note, first]) => {
    const host = $(root), out = $(note), pick = k => { out.textContent = DIA[k] || ''; host.querySelectorAll('[data-k]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.k === k))); };
    host.querySelectorAll('[data-k]').forEach(b => { b.addEventListener('click', () => pick(b.dataset.k)); b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') pick(b.dataset.k); }); }); pick(first);
  });

  /* scenes: the world alone, and beside the plan a camera film of the scene (assets/flythrough/index.js, window.ABFlythrough):
     a fly-through rendered by the simulator while the episode's clock runs in real time, once per level along the same
     camera path and clock, so that the films of a scene are frame-aligned and differ by the level's people and objects
     only. The camera path was made for the film and is not a flight. The section's level chips choose the film: the
     film of the chosen level is fetched (only that one, of the selected scene, and only while the pane is on screen
     or the visitor asked for it), set to the running film's time and faded in when it can play from there; a level
     seen before is still there. A film plays muted while the pane is on screen and the tab is visible, from the frame
     of its poster; away from the viewport a new selection waits until the pane comes near again. With
     reduced motion or a data-saving connection, or where the browser does not start it, the poster of the chosen level
     waits for the play button. The plan follows the film's clock and shows its camera. */
  const list = $('#scene-list'), sceneView = R ? R.SceneView($('#scene-view'), { speed: 8 }) : null;
  const films = (window.ABFlythrough || {}).scenes || {};
  const film = (() => {
    const host = $('#scene-film'); if (!host || !sceneView || !Object.keys(films).length) return null;
    const poster = el('img', { class: 'sf-poster', alt: '', decoding: 'async' }), reel = el('div', { class: 'sf-reel' });
    const tag = el('span', { class: 'sf-tag' }), none = el('p', { class: 'sf-none', text: 'No camera film of this scene.' }), view = el('div', { class: 'sf-view', role: 'img' }, poster, reel, tag, none);
    const play = el('button', { class: 'rp-play hf-play', type: 'button' }), time = el('span', { class: 'sf-time' });      // the controls of the first screen's film: one button on the picture
    host.append(view, time, play); host.hidden = false; $('#sceneview').classList.add('filmed'); $('#key-film').hidden = false;
    /* s.on: the film on screen (one per level of the scene, kept once fetched); s.next: the chosen level's film while it gets ready to take over */
    const s = { key: null, e: null, level: null, near: false, seen: false, wanted: !matchMedia('(prefers-reduced-motion: reduce)').matches && !(navigator.connection || {}).saveData, at: null, raf: 0, on: null, next: null, z: 0 };
    let slots = {};
    const LEAD = .25, FRAME = 1 / 30;
    const live = () => (s.on && s.on.video.readyState >= 1 ? s.on.video : null);
    const cur = () => !s.e ? 0 : s.at != null ? s.at : live() ? Math.min(live().currentTime, s.e.duration_s) : s.e.poster_s;   // seconds into the film
    const playing = () => !!live() && !live().paused;
    const pose = () => { const c = s.e.camera, f = Math.max(0, Math.min(c.x.length - 1, cur() / c.dt)), i = Math.floor(f), j = Math.min(c.x.length - 1, i + 1), u = f - i;
      return { x: (c.x[i] + (c.x[j] - c.x[i]) * u) / 100, y: (c.y[i] + (c.y[j] - c.y[i]) * u) / 100, yaw: c.yaw[i] + ((((c.yaw[j] - c.yaw[i]) % 360) + 540) % 360 - 180) * u }; };
    const dress = () => { const on = playing(), t = cur();
      play.dataset.state = on ? 'playing' : 'paused'; play.setAttribute('aria-label', on ? 'Pause the camera film' : 'Play the camera film');
      if (!s.e) return;
      time.textContent = 't = ' + Math.round(s.e.t0 + t) + ' s'; sceneView.redraw(); };
    const start = v => { const p = v.play(); if (p && p.catch) p.catch(err => { if (err && err.name === 'NotAllowedError') { s.wanted = false; dress(); } }); };
    /* the incoming film is set to the time of the film on screen: a little ahead of a running one (it starts when that one arrives there), exactly at a resting one */
    const arm = o => { if (o !== s.next || o.video.readyState < 1) return;
      const v = live(), run = !!v && !v.paused; o.lead = run ? Math.min(2, o.lead ? o.lead * 2 : o.seen ? LEAD / 2 : LEAD) : 0; o.ready = false;   // a film seen before is in memory: a shorter lead
      o.video.currentTime = run ? (v.currentTime + o.lead) % s.e.duration_s : cur(); };
    const swap = o => { const old = s.on, run = playing(); s.on = o; s.next = null; s.at = null; o.lead = 0; o.seen = true;
      o.video.style.zIndex = ++s.z; o.video.classList.add('on'); view.classList.add('live'); if (run) start(o.video);
      if (old && old !== o) setTimeout(() => { if (s.on !== old) { old.video.pause(); old.video.classList.remove('on'); } }, 320);      // the film before stays under the new one while that fades in
      sync(); };
    const handover = () => { const o = s.next; if (!o || !o.ready) return;
      const v = live();
      if (v) { const d = s.e.duration_s, ahead = (((o.video.currentTime - v.currentTime) % d) + d) % d;
        if (v.paused ? ahead > .02 && ahead < d - .02 : ahead > d / 2) return arm(o);       // the resting film moved, or the running one is already past
        if (!v.paused && ahead > FRAME) return; }                                             // not there yet: frame() asks again
      swap(o); };
    const frame = () => { s.raf = 0; if (!playing()) return; handover(); dress(); s.raf = requestAnimationFrame(frame); };
    const roll = () => { if (!s.raf) s.raf = requestAnimationFrame(frame); };
    const slot = level => slots[level] || (slots[level] = (() => {
      const video = el('video', { class: 'sf-video', 'aria-hidden': 'true', tabindex: '-1', preload: 'auto', muted: '', playsinline: '', loop: '' }), o = { level, video, src: null };
      video.muted = true;
      video.addEventListener('loadedmetadata', () => arm(o));
      ['seeked', 'canplay', 'playing'].forEach(ev => video.addEventListener(ev, () => { if (o === s.next && !video.seeking && video.readyState >= 2) { o.ready = true; handover(); } roll(); dress(); }));
      video.addEventListener('pause', dress);
      video.addEventListener('error', () => { if (!video.getAttribute('src')) return; o.src = null; if (s.next === o) s.next = null; if (s.on === o) { s.on = null; s.wanted = false; view.classList.remove('live'); } dress(); });
      reel.append(video); return o; })());
    const load = force => { const f = s.e && s.e.levels[s.level]; if (!f || !s.near) return;
      if (!live() && poster.getAttribute('src') !== f.poster) poster.src = f.poster;          // before a film is on, the poster of the chosen level
      if (!(force || live())) return;                                                          // the film itself only once the pane is on screen (sync) or the visitor asks
      const o = slot(s.level); if (o === s.on) { s.next = null; return; }
      if (o === s.next) return;                                                              // on its way already
      s.next = o; o.lead = 0; if (o.src !== f.src) { o.src = f.src; o.video.src = f.src; o.video.load(); } else arm(o); };
    const sync = () => { const go = !!s.e && s.wanted && s.seen && !document.hidden; if (go) load(true);
      const v = live(); if (v && go && v.paused) start(v); else if (v && !go && !v.paused) v.pause();
      if (s.next && !go) handover();
      dress(); };
    const toggle = () => { s.wanted = !playing(); if (s.wanted) s.near = s.seen = true; sync(); };
    play.addEventListener('click', toggle); view.addEventListener('click', toggle);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(es => es.forEach(en => { s.near = en.isIntersecting; if (s.near) { load(); sync(); } }), { rootMargin: '600px 0px' }).observe(host);
      new IntersectionObserver(es => es.forEach(en => { s.seen = en.isIntersecting; sync(); }), { threshold: .35 }).observe(view);
    } else s.near = s.seen = true;
    document.addEventListener('visibilitychange', sync);
    const words = (n, one, many) => n + ' ' + (n === 1 ? one : many);
    const label = () => { const d = (sceneOf(s.key).distractors || {})[s.level], name = (levels.find(l => l.key === s.level) || {}).label || s.level.toUpperCase();
      tag.textContent = ''; tag.append(el('b', { text: sceneName(s.key) + ' · ' + name }), el('span', { class: 'counts' }, d ? [el('span', {}, el('i', { class: 'p' }), String(d.people ?? 0)), el('span', {}, el('i'), String(d.objects ?? 0))] : el('span', { text: 'static' })));
      view.setAttribute('aria-label', 'Camera film through the ' + sceneName(s.key) + ' at level ' + name + (d ? ', with its ' + words(d.people ?? 0, 'person', 'people') + ' and ' + words(d.objects ?? 0, 'moving object', 'moving objects')
        : ', the static scene without people or moving objects') + '. The camera path was made for this film; it is not a flight of a method.'); };
    return { state: s, slots: () => slots, set(key, level) {
      const e = films[key] && films[key].levels ? films[key] : null;
      if (e !== s.e) {                                     // another scene: the films of the one before are let go
        Object.values(slots).forEach(o => { o.video.pause(); o.video.removeAttribute('src'); o.video.load(); o.video.remove(); }); slots = {};
        Object.assign(s, { key, e, level: null, on: null, next: null, at: null }); view.classList.remove('live'); poster.removeAttribute('src');
        sceneView.follow(e ? { path: e.camera, time: () => e.t0 + cur(), pose } : null);
      }
      const has = !!e && !!e.levels[level]; host.classList.toggle('none', !has); play.hidden = time.hidden = !has;
      if (!e) { tag.textContent = ''; view.removeAttribute('aria-label'); dress(); return; }
      if (level !== s.level) { s.level = level; label(); }
      load(!!live()); sync(); } };
  })();
  /* the six scenes as a strip of pictures (the poster of each scene's film at the selected level): the page's scene
     selector at its largest. The pictures are fetched once the strip reaches the screen. Under the plan, the
     selected scene's own name and size. */
  const thumbs = { seen: !('IntersectionObserver' in window) };
  const rows = scenes.map(s => { const img = el('img', { alt: '', decoding: 'async' }), counts = el('span', { class: 'counts' });
    const b = el('button', { type: 'button', class: 'scene-row', on: { click: () => Sel.set({ scene: s.key }, 'scenes') } }, img, counts, el('span', { class: 'cap' }, el('b', { text: sceneName(s.key) })));
    list.append(b); return { s, b, img, counts }; });
  const drawScenes = now => {
    rows.forEach(({ s, b, img, counts }) => { const d = (s.distractors || {})[now.level], f = ((films[s.key] || {}).levels || {})[now.level];
      b.setAttribute('aria-pressed', String(s.key === now.scene)); if (f && thumbs.seen && img.getAttribute('src') !== f.poster) img.src = f.poster; img.hidden = !f || !img.getAttribute('src');
      b.setAttribute('aria-label', sceneName(s.key) + ', ' + kindOf(s.key) + (d ? ', ' + (d.people ?? 0) + ' people and ' + (d.objects ?? 0) + ' objects at this level' : ', static at this level'));
      counts.textContent = ''; counts.append(...(d ? [el('span', {}, el('i', { class: 'p' }), String(d.people ?? 0)), el('span', {}, el('i'), String(d.objects ?? 0))] : [el('span', { text: 'static' })])); });
    const s = sceneOf(now.scene), facts = $('#scene-facts'); facts.textContent = '';
    [['scene', s.key + ' · ' + kindOf(s.key)], ['floor', num(s.area_m2) != null ? fmt(s.area_m2, 0) + ' m²' : null], ['ceiling', num(s.ceiling_m) != null ? fmt(s.ceiling_m, 1) + ' m' : null], ['layout', sceneName(s.key).includes(s.layout) ? null : s.layout]]
      .filter(f => f[1]).forEach(([k, v]) => facts.append(el('div', {}, el('dt', { text: k }), el('dd', { text: v }))));
    if (sceneView) sceneView.show(now.scene, now.level).catch(() => {});
    if (film) film.set(now.scene, now.level);
  };
  drawScenes(Sel.get()); Sel.on(drawScenes);
  if (!thumbs.seen) new IntersectionObserver((es, io) => { if (es.some(e => e.isIntersecting)) { io.disconnect(); thumbs.seen = true; drawScenes(Sel.get()); } }, { rootMargin: '80px 0px' }).observe(list);

  /* how each measure is taken. The wording follows the paper: its section on the evaluation metrics, the caption of
     its main table, and the supplement's sections on scoring, on repeats and on the time split of a flight. The four
     states of a flight carry the names of this page and the video (the paper's "method" is thinking here, its
     "platform" is waiting). One entry serves the panel beside the scores (miCard) and the line under a table of the
     results that is sorted by that measure (miLine). up: the better direction, where the paper marks one. */
  const sub = (a, b) => [el('i', { text: a }), el('sub', { text: b })];
  const frac = (top, bottom, flat) => flat ? ['(', top, ') / ', bottom] : el('span', { class: 'frac' }, el('span', {}, top), el('span', {}, bottom));
  const STATES = [['moving', 'a command of the method is executing'], ['thinking', 'the method owes an answer'], ['refused', 'time lost after a refused proposal'], ['waiting', 'for the next request; charged to no method']];
  const statesList = () => el('dl', { class: 'mi-states' }, STATES.map(([k, text]) => [el('dt', {}, el('i', { class: k }), k), el('dd', { text })]));
  const splitFig = marks => () => el('figure', { class: 'mi-fig' },
    el('div', { class: 'mi-split', role: 'img', 'aria-label': 'The 300 s of a flight as one bar of four states: moving, thinking, refused, waiting' },
      el('span', { class: 'ends' }, el('span', { text: '0 s' }), el('span', { text: '300 s' })), STATES.map(([k]) => el('i', { class: k })),
      marks().map(([from, to, label]) => el('span', { class: 'under', style: 'grid-column:' + from + ' / ' + (to + 1) }, el('span', {}, label)))));
  const covFig = () => {                      // one recorded frame in a room: the reference points it sees, those a distractor hides, those out of view
    const s = (tag, a) => el(tag, Object.assign({ svg: 1 }, a)), pts = [...[24, 39, 54, 69, 84, 99, 114, 129, 144, 159, 174, 189, 204, 219, 234, 249, 264].map(x => [x, 8]), ...[22, 36, 50].map(y => [280, y])];
    const seen = ([x, y]) => y === 8 ? x > 140 && x < 257 : y > 31 && y < 54;
    return el('figure', { class: 'mi-fig' },
      el('svg', { svg: 1, class: 'mi-cov', viewBox: '0 0 300 68', role: 'img', 'aria-label': 'A recorded frame looks at two walls: the reference points in its view count as seen; those behind a distractor and those out of view do not' },
        s('polygon', { class: 'cone', points: '56,58 140,8 280,8 280,54' }), s('polygon', { class: 'shade', points: '184.1,26.2 257.6,8 280,8 280,30.5 187,41.9' }),
        s('polyline', { class: 'wall', points: '14,8 280,8 280,62' }), pts.map(p => s('circle', { class: seen(p) ? 'pt on' : 'pt', cx: p[0], cy: p[1], r: 3.4 })),
        s('circle', { class: 'occ', cx: 186, cy: 34, r: 8 }), s('circle', { class: 'cam', cx: 56, cy: 58, r: 4.5 })),
      el('p', { class: 'mi-key' }, el('span', {}, el('i', { class: 'cam' }), 'recorded frame'), el('span', {}, el('i', { class: 'on' }), 'seen'), el('span', {}, el('i'), 'not seen'), el('span', {}, el('i', { class: 'occ' }), 'distractor')));
  };
  const flowFig = () => el('figure', { class: 'mi-fig' }, el('div', { class: 'mi-flow', role: 'img', 'aria-label': 'The recorded frames train the common 3DGS backend, which is rendered at the held-out views' },
    el('span', { text: 'recorded frames' }), el('i', { class: 'arr' }), el('span', { text: 'common 3DGS backend' }), el('i', { class: 'arr' }), el('span', { text: '144 held-out views' })));
  const SAME = 'Computed on the same images as PSNR: the common backend’s renders at the scene’s 144 held-out views against renders of the scene without distractors.';
  const MI = {
    W: { name: 'Thinking overhead', sym: 'W', unit: 'ratio, no unit', up: false,
      how: 'Every instant of a flight is moving, thinking, refused, or waiting. W is the time the drone stands still while the method thinks or after a refused proposal, divided by the time in motion; the times are summed over the flights.',
      fig: splitFig(() => [[1, 1, sub('T', 'moving')], [2, 3, [sub('T', 'thinking'), ' + ', sub('T', 'refused')]]]),
      eq: flat => [el('i', { text: 'W' }), ' = ', frac([sub('T', 'thinking'), ' + ', sub('T', 'refused')], sub('T', 'moving'), flat)], defs: statesList,
      more: 'Thinking during motion costs nothing; a method that never moves has W = ∞.' },
    moving_s: { name: 'Time in motion', unit: 's per flight', up: true,
      how: 'The seconds of a 300 s flight in which a command of the method is executing. Every other instant is thinking, refused, or waiting.',
      fig: splitFig(() => [[1, 1, 'time in motion']]), defs: statesList },
    coverage: { name: 'Coverage', sym: 'C', unit: '%', up: true,
      how: 'The share of a scene’s reference surface points that at least one recorded frame sees.',
      fig: covFig,
      eq: flat => [el('i', { text: 'C' }), ' = ', flat ? '(1 / |P|) ' : [frac('1', ['|', el('i', { text: 'P' }), '|']), ' '], 'Σ', el('sub', {}, el('i', { text: 'p' }), ' ∈ ', el('i', { text: 'P' })), ' max', el('sub', {}, el('i', { text: 'j' })), ' vis(', el('i', { text: 'p' }), ', ', el('i', { text: 'j' }), ')'],
      where: [['P', 'points from distractor-free depth at views on a 1 m lattice of reachable positions (two heights, 16 directions), on a 4 cm grid, each confirmed from another position; fixed before any flight.'],
        ['vis(p, j) = 1', 'if point p projects into frame j at 0.2 to 6 m, at an incidence cosine above 0.1, and matches its depth within max(3 cm, 2 % of the depth).']],
      more: 'Surface hidden behind a distractor does not count. Comparable within a scene only.' },
    psnr: { name: 'PSNR', unit: 'dB, common backend', up: true,
      how: 'After the flight, a common 3DGS backend reconstructs the scene from the recorded frames, distractors included, with the same fixed recipe for every method, ground-truth poses, and depth for initialization. Its renders at the scene’s 144 held-out views are compared with renders of the scene without distractors, over the whole image.',
      fig: flowFig, more: 'It scores the images a method collected, not its own map.' },
    ssim: { name: 'SSIM', unit: 'common backend', up: true, how: SAME },
    lpips: { name: 'LPIPS', unit: 'common backend', up: false, how: SAME },
    native_psnr: { name: 'Own map PSNR', unit: 'dB', up: true,
      how: 'The method’s own map as it stands at the 300 s deadline, rendered at the same held-out views and compared with the same renders of the scene without distractors. For a method without given poses, one rigid transform without scale places the map by its earliest keyframe, so errors of pose and scale stay in the score.' },
    path_m: { name: 'Path', unit: 'm per flight', how: 'The length of the path flown in a flight.' },
    thinking_s: { name: 'Thinking', unit: 's per flight', how: 'The seconds of a flight in which the method owes an answer: every instant that is not moving, refused, or waiting.' },
    refused_s: { name: 'Refused', unit: 's per flight', how: 'The seconds of a flight lost after proposals that the safety check refused.' },
    waiting_s: { name: 'Waiting', unit: 's per flight', how: 'The seconds of a flight spent waiting for the next decision request of the platform, which offers decisions at 2 Hz; charged to no method.' },
    refused_share: { name: 'Refused share', unit: '%',
      how: 'The share of a method’s checked proposals that the safety check refuses, pooled over the flights. Before a command starts, the drone body is swept along it, and the command is refused as a whole if the sweep leaves free space or touches a distractor.' },
    valid: { name: 'Flights', unit: 'valid, of three',
      how: 'Every cell is flown three times. A flight that was disturbed from outside or in which the method failed is flown again under rules fixed in advance; a cell that still has no valid flight is reported as missing, not scored as zero.' } };
  const better = m => m.up == null ? null : m.up ? 'Higher is better.' : 'Lower is better.';
  const miName = m => [m.name, m.sym ? [' ', el('i', { text: m.sym })] : null];
  const miCard = key => { const m = MI[key];
    return el('div', { class: 'mi', 'data-key': key }, el('div', { class: 'mi-head' }, el('h4', {}, miName(m)), el('span', { class: 'mi-unit', text: m.unit })),
      el('p', { text: m.how }), el('div', { class: 'mi-side' }, m.fig ? m.fig() : null, m.eq ? el('div', { class: 'mi-eq' }, m.eq(false)) : null), m.defs ? m.defs() : null,
      (m.where || []).map(([lead, text]) => el('p', { class: 'mi-where' }, el('b', { text: lead }), ' ' + text)),
      el('p', { class: 'mi-dir' }, el('b', { text: better(m) }), m.more ? ' ' + m.more : null)); };
  const miLine = (host, key) => { const m = MI[key]; host.hidden = !m; host.textContent = ''; if (!m) return;
    host.append(el('b', {}, miName(m)), ' (' + [m.unit, (better(m) || '').replace('.', '').toLowerCase()].filter(Boolean).join('; ') + '). ', m.how,
      m.eq ? el('span', {}, ' ', m.eq(true), '.') : '', (m.where || []).map(([lead, text]) => ' ' + lead + (lead.length < 3 ? ': ' : ' ') + text).join(''), m.more ? ' ' + m.more : ''); };

  /* benchmarking nine methods: the replay and the scores of one scene and level. One measure is selected (with the
     buttons over the table or a column header): the table is ordered by it, its column is marked, and the panel
     beside the table says how it is taken. The panel holds every card in one grid cell, so it keeps its size. */
  const METRICS = [{ key: 'moving_s', label: 'In motion', head: 'in motion s', d: 0, up: true }, { key: 'W', label: 'W', head: 'W', d: 2, up: false },
    { key: 'coverage', label: 'Coverage', head: 'coverage %', d: 1, up: true }, { key: 'psnr', label: 'PSNR', head: 'PSNR dB', d: 2, up: true }];
  const st = Object.assign(Sel.get(), { metric: 'W' }), rank = $('#rank'), info = $('#metric-info'), pick = $('#pick-metric'), raceView = R ? R.Race($('#race'), M) : null;
  const strip = (m, c) => {
    const parts = [['moving', num(c.moving_s), Th.ink(m)], ['thinking', num(c.thinking_s), STATE.thinking], ['refused', num(c.refused_s), STATE.refused], ['waiting', num(c.waiting_s), STATE.waiting]];
    const total = parts.reduce((s, p) => s + (p[1] || 0), 0);
    if (!total) return el('span', { class: 'strip' });
    return el('span', { class: 'strip', role: 'img', 'aria-label': parts.map(p => p[0] + ' ' + fmt(p[1], 0) + ' s').join(', '), title: parts.map(p => p[0] + ' ' + fmt(p[1], 0) + ' s').join(' · ') },
      parts.map(p => el('i', { class: p[0], style: 'width:' + (100 * (p[1] || 0) / total).toFixed(2) + '%;background:' + p[2] })));
  };
  const headBtn = (key, label) => el('button', { type: 'button', 'data-key': key, 'aria-controls': 'metric-info', 'aria-pressed': 'false', text: label, on: { click: () => pickMetric(key) } });
  const rankHead = el('div', { class: 'head', role: 'row' }, el('span', { role: 'columnheader', text: 'method' }), el('span', { class: 'bar', role: 'columnheader' }, headBtn('moving_s', 'the 300 s of a flight')),
    METRICS.map(m => el('span', { class: 'v', role: 'columnheader', 'data-key': m.key }, headBtn(m.key, m.head))));
  const rankBody = el('div', { role: 'rowgroup' });
  rank.append(el('div', { role: 'table', 'aria-label': 'Scores of the nine methods in the chosen scene and level' }, el('div', { role: 'rowgroup' }, rankHead), rankBody),
    el('div', { class: 'legend' }, STATES.map(([k]) => el('span', {}, el('i', { class: k, style: k === 'moving' ? null : 'background:' + STATE[k] + (k === 'waiting' ? ';outline:1px solid var(--line-2)' : '') }), k))));
  const drawRank = () => {
    const cell = ((AB.cells || {})[st.scene] || {})[st.level] || {}, metric = METRICS.find(m => m.key === st.metric);
    const rows = M.map(m => ({ m, c: cell[m.key] || {} })).map(r => Object.assign(r, { v: num(r.c[metric.key]) }));
    rows.sort((a, b) => (a.v == null) - (b.v == null) || (metric.up ? b.v - a.v : a.v - b.v));
    rankHead.querySelectorAll('[data-key][role]').forEach(h => { const on = h.dataset.key === metric.key; h.classList.toggle('sel', on);
      if (on) h.setAttribute('aria-sort', metric.up ? 'descending' : 'ascending'); else h.removeAttribute('aria-sort'); });
    press(rankHead, b => b.dataset.key === metric.key);
    rankBody.textContent = '';
    rows.forEach(({ m, c, v }) => rankBody.append(el('div', { class: 'row' + (m.ours ? ' ours' : '') + (v == null ? ' none' : ''), role: 'row' },
      el('span', { class: 'name', role: 'rowheader' }, el('i', { style: 'background:' + Th.ink(m) }), m.label), el('span', { class: 'bar', role: 'cell' }, strip(m, c)),
      METRICS.map(k => el('span', { class: 'v' + (k === metric ? ' sel' : ''), role: 'cell', text: num(c[k.key]) == null ? (k === metric && c.note ? 'none' : '–') : fmt(c[k.key], k.d) })))));
  };
  const showInfo = () => info.querySelectorAll('.mi').forEach(n => n.classList.toggle('on', n.dataset.key === st.metric));
  function pickMetric(k) { st.metric = k; press(pick, b => b.dataset.key === k); drawRank(); showInfo(); }
  drawRank();
  if (raceView) nearby($('#methods'), now => { raceView.show(now.scene, now.level).catch(() => {}); });
  Sel.on(now => { st.scene = now.scene; st.level = now.level; drawRank(); });
  seg(pick, METRICS.map(m => [m.key, m.label]), () => st.metric, pickMetric);
  pick.querySelectorAll('button').forEach(b => b.setAttribute('aria-controls', 'metric-info'));
  info.append(...METRICS.map(m => miCard(m.key))); showInfo(); pickMetric(st.metric);

  /* clips and the video */
  /* a clip shows its poster once it is near the viewport and fetches nothing of the film before it plays. The two
     clips of RAUM play by themselves, muted and again and again, while more than half in view (not with reduced
     motion or a data-saving connection, and not after the visitor paused one); the others wait for their controls. */
  const setVideo = (video, clip, auto) => { if (!clip || !clip.src) { video.closest('figure').hidden = true; return; }
    const s = { armed: false, seen: false, held: false, mine: false };
    const arm = () => { if (s.armed) return; s.armed = true; video.poster = clip.poster || ''; video.src = clip.src; };
    if (!('IntersectionObserver' in window)) { arm(); return; }
    new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) arm(); }, { rootMargin: '600px 0px' }).observe(video);
    if (!auto || still || saving) return;
    video.loop = true; video.muted = true;
    const sync = () => { const go = s.seen && !s.held && !document.hidden;
      if (go && video.paused) { arm(); const p = video.play(); if (p && p.catch) p.catch(() => { s.held = true; }); } else if (!go && !video.paused) { s.mine = true; video.pause(); } };
    video.addEventListener('pause', () => { if (s.mine) s.mine = false; else if (s.seen) s.held = true; }); video.addEventListener('play', () => { s.held = false; });
    new IntersectionObserver(es => { s.seen = es[es.length - 1].isIntersecting; sync(); }, { threshold: .55 }).observe(video);
    document.addEventListener('visibilitychange', sync); };
  setVideo($('#clip-flight'), clips.flight, true); setVideo($('#clip-cam'), clips.camera_vs_map, true); setVideo($('#clip-common'), clips.cmp_common); setVideo($('#clip-native'), clips.cmp_native);
  if (!clips.cmp_common && !clips.cmp_native && $('#recon details.more')) $('#recon details.more').hidden = true;
  /* the video: a slim row until it is opened; nothing of the film loads before that (its source is set on opening).
     The row's button opens and plays it; a link to #video (the hero's Video button, the nav) opens it and scrolls to it. */
  const main = media.video, mv = $('#main-video'), Mo = window.ABMotion;
  if (main && Mo) {
    const vf = Mo.fold($('#fold-video'), { onToggle: open => {
      $('#fold-video .vid-word').textContent = open ? 'Close' : 'Play';
      if (open && !mv.getAttribute('src')) { mv.poster = main.poster || ''; mv.src = main[site.video_source || 'src_720'] || main.src_720 || main.src_preview; }
      if (!open) mv.pause();
    } });
    if (main.poster) $('#video-thumb').src = main.poster;
    vf.btn.addEventListener('click', () => { if (vf.open) mv.play().catch(() => {}); });
    const toVideo = (smooth = true) => { vf.set(true); requestAnimationFrame(() => $('#video').scrollIntoView({ behavior: smooth && !Mo.still() ? 'smooth' : 'auto', block: 'start' })); };
    document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href="#video"]'); if (a) { e.preventDefault(); if (location.hash !== '#video') history.pushState(null, '', '#video'); toVideo(); } });
    addEventListener('hashchange', () => { if (location.hash === '#video') toVideo(); });
    if (location.hash === '#video') { vf.set(true, { instant: true }); const go = () => toVideo(false); requestAnimationFrame(go); addEventListener('load', () => setTimeout(go, 50), { once: true }); }
  } else $('#video').hidden = true;

  /* summary 1: best reconstruction, for all flights or one level or one scene. It enters once, when first seen: the
     points pop in from the lower left to the upper right, RAUM last; a change of scope moves the points to their new place. */
  const sc = $('#scatter'), W = 460, H = 400, pad = { l: 44, r: 16, t: 34, b: 44 }, scope = { key: 'all' }, tip = $('#tip');
  const valuesOf = m => scope.key === 'all' ? m.main : (((scope.key[0] === 'd' && scope.key.length === 2 ? AB.by_level : AB.by_scene) || {})[m.key] || {})[scope.key] || {};
  const scStage = Mo ? Mo.stage() : null;
  const enterScatter = () => {
    const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b, pts = [...sc.querySelectorAll('circle[data-k]')];
    const at = c => ((+c.getAttribute('cx') - pad.l) / pw + (H - pad.b - +c.getAttribute('cy')) / ph) / 2;
    const others = pts.filter(c => c.dataset.k !== ours.key), ts = others.map(at), lo = Math.min(...ts), hi = Math.max(...ts);
    sc.querySelectorAll('.axis, text:not(.lab):not(.big)').forEach(n => scStage.add(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 280 }));
    others.forEach((c, i) => { const delay = 140 + 360 * ((ts[i] - lo) / ((hi - lo) || 1));
      scStage.add(c, [{ opacity: 0, transform: 'scale(.25)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 360, delay, easing: Mo.POP });
      sc.querySelectorAll('[data-for="' + c.dataset.k + '"]').forEach(n => scStage.add(n, [{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: delay + 90 })); });
    const oc = pts.find(c => c.dataset.k === ours.key);
    if (oc) {
      scStage.add(oc, [{ opacity: 0, transform: 'scale(.2)' }, { opacity: 1, transform: 'scale(1)' }], { duration: 440, delay: 560, easing: Mo.POP });
      sc.querySelectorAll('[data-for="' + ours.key + '"]').forEach(n => scStage.add(n, [{ opacity: 0, transform: 'translateX(8px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 680 }));
      scStage.then(() => { const halo = el('circle', { svg: 1, class: 'halo', cx: oc.getAttribute('cx'), cy: oc.getAttribute('cy'), r: 10, fill: 'none', style: 'stroke:' + Th.ink(ours), 'stroke-width': 2 });
        sc.insertBefore(halo, oc); halo.animate([{ opacity: 0, transform: 'scale(1)' }, { opacity: .55, transform: 'scale(1)', offset: .15 }, { opacity: 0, transform: 'scale(2.6)' }], { duration: 760, delay: 760, easing: 'ease-out', fill: 'both' }).onfinish = () => halo.remove(); });
    }
  };
  const moveScatter = before => {
    sc.querySelectorAll('circle[data-k]').forEach(c => { const o = before.get(c.dataset.k), dx = o ? o[0] - c.getAttribute('cx') : 0, dy = o ? o[1] - c.getAttribute('cy') : 0;
      if (o && (dx || dy)) c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 460, easing: Mo.EASE });
      else if (!o) c.animate([{ opacity: 0, transform: 'scale(.25)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 120, easing: Mo.POP, fill: 'backwards' }); });
    sc.querySelectorAll('text, .axis:not(.main)').forEach(n => n.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 220, easing: Mo.EASE, fill: 'backwards' }));
  };
  const drawScatter = () => {
    const before = new Map([...sc.querySelectorAll('circle[data-k]')].map(c => [c.dataset.k, [+c.getAttribute('cx'), +c.getAttribute('cy')]]));
    sc.textContent = ''; tip.textContent = '';
    const pts0 = M.map(m => ({ m, c: num(valuesOf(m).coverage), p: num(valuesOf(m).psnr) })).filter(p => p.c != null && p.p != null);
    const xs = pts0.map(p => p.c), ys = pts0.map(p => p.p);
    const x0 = Math.floor((Math.min(...xs) - 4) / 10) * 10, x1 = Math.ceil((Math.max(...xs) + 4) / 10) * 10, y0 = Math.floor(Math.min(...ys) - .6), y1 = Math.ceil(Math.max(...ys) + .6);
    const X = v => pad.l + (v - x0) / (x1 - x0) * (W - pad.l - pad.r), Y = v => H - pad.b - (v - y0) / (y1 - y0) * (H - pad.t - pad.b);
    sc.append(el('line', { svg: 1, class: 'axis main', x1: pad.l, x2: pad.l, y1: pad.t, y2: H - pad.b }), el('line', { svg: 1, class: 'axis main', x1: pad.l, x2: W - pad.r, y1: H - pad.b, y2: H - pad.b }),
      el('text', { svg: 1, x: pad.l - 30, y: 16, text: 'PSNR (dB)' }), el('text', { svg: 1, x: (pad.l + W - pad.r) / 2, y: H - 8, 'text-anchor': 'middle', text: 'coverage (%)' }));
    for (let v = x0; v <= x1; v += 10) sc.append(el('line', { svg: 1, class: 'axis', x1: X(v), x2: X(v), y1: H - pad.b, y2: H - pad.b + 5 }), el('text', { svg: 1, x: X(v), y: H - pad.b + 20, 'text-anchor': 'middle', text: String(v) }));
    for (let v = Math.ceil(y0 / 2) * 2; v <= y1; v += 2) sc.append(el('line', { svg: 1, class: 'axis', x1: pad.l - 5, x2: pad.l, y1: Y(v), y2: Y(v) }), el('text', { svg: 1, x: pad.l - 9, y: Y(v) + 4.5, 'text-anchor': 'end', text: String(v) }));
    const placed = [], hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
    const boxOf = (x, y, w, pos) => pos === 'r' ? [x + 10, y - 9, w, 18] : pos === 'l' ? [x - 10 - w, y - 9, w, 18] : pos === 't' ? [x - w / 2, y - 28, w, 18] : pos === 'br' ? [x + 4, y + 9, w, 18] : [x - w / 2, y + 10, w, 18];
    const pts = pts0.map(p => Object.assign(p, { x: X(p.c), y: Y(p.p) })); pts.forEach(p => placed.push([p.x - 8, p.y - 8, 16, 16]));
    const op = pts.find(p => p.m === ours), say = p => p.m.label + ': ' + fmt(p.p, 2) + ' dB, ' + fmt(p.c, 1) + ' %';
    if (op) { const big = fmt(op.p, 2) + ' dB · ' + fmt(op.c, 1) + ' %', bw = big.length * 12; placed.push([op.x - 12 - bw, op.y - 14, bw, 26], [op.x - 12 - bw, op.y - 44, bw, 24]); }
    pts.filter(p => p.m !== ours).sort((a, b) => a.y - b.y).forEach(p => {
      const w = p.m.label.length * 8.4 + 4;
      const pos = ['r', 'l', 'br', 'b', 't'].map(k => ({ k, b: boxOf(p.x, p.y, w, k) })).filter(c => c.b[0] > pad.l + 2 && c.b[0] + c.b[2] < W - 2 && c.b[1] > pad.t - 12 && c.b[1] + c.b[3] < H - pad.b)
        .map(c => Object.assign(c, { n: placed.filter(q => hit(c.b, q)).length })).sort((a, b) => a.n - b.n)[0] || { b: boxOf(p.x, p.y, w, 'r') };
      placed.push(pos.b);
      sc.append(el('circle', { svg: 1, class: 'pt', 'data-k': p.m.key, cx: p.x, cy: p.y, r: 6.5, tabindex: 0, on: { mouseenter: () => { tip.textContent = say(p); }, focus: () => { tip.textContent = say(p); } } }, el('title', { svg: 1, text: say(p) })),
        el('text', { svg: 1, class: 'lab', 'data-for': p.m.key, x: pos.b[0] + 2, y: pos.b[1] + 13.5, text: p.m.label }));
    });
    if (op) sc.append(el('circle', { svg: 1, class: 'pt ours', 'data-k': ours.key, cx: op.x, cy: op.y, r: 10, style: 'fill:' + Th.ink(ours), tabindex: 0, on: { mouseenter: () => { tip.textContent = say(op); }, focus: () => { tip.textContent = say(op); } } }, el('title', { svg: 1, text: say(op) })),
      el('text', { svg: 1, class: 'big', 'data-for': ours.key, x: op.x - 16, y: op.y + 8, 'text-anchor': 'end', text: fmt(op.p, 2) + ' dB · ' + fmt(op.c, 1) + ' %' }),
      el('text', { svg: 1, class: 'lab', 'data-for': ours.key, x: op.x - 16, y: op.y - 22, 'text-anchor': 'end', style: 'font-weight:600', text: ours.label }));
    if (scStage && !Mo.still()) { if (scStage.played) moveScatter(before); else { scStage.reset(); enterScatter(); } }
  };
  $('#pick-scope').append(pill('', [['all', 'all flights'], ['one level', levels.map(l => [l.key, l.label])], ['one scene', scenes.map(s => [s.key, sceneName(s.key)])]], () => scope.key, k => { scope.key = k; drawScatter(); }, 'Flights in the plot'));
  drawScatter();
  if (scStage) Mo.onVisible(sc, () => scStage.play(), .4);

  /* summary 2: in motion. When first seen, each ring fills clockwise from 12 o'clock to its value and its number counts up */
  const motionStage = Mo ? Mo.stage() : null;
  const ring = (size, width, value, color, inner, delay = 0, dur = 820) => {
    const r = (size - width) / 2, c = 2 * Math.PI * r, s = el('svg', { svg: 1, viewBox: '0 0 ' + size + ' ' + size, width: size, height: size, role: 'img', 'aria-label': fmt(value, 0) + ' of 300 seconds in motion' });
    const len = (c * (value || 0) / 300).toFixed(2) + ' ' + c.toFixed(2);
    const arc = el('circle', { svg: 1, class: 'ring-arc', cx: size / 2, cy: size / 2, r, fill: 'none', style: 'stroke:' + color, 'stroke-width': width, 'stroke-dasharray': len, transform: 'rotate(-90 ' + size / 2 + ' ' + size / 2 + ')' });
    s.append(el('circle', { svg: 1, class: 'ring-track', cx: size / 2, cy: size / 2, r, fill: 'none', 'stroke-width': width }), arc, ...inner);
    if (motionStage) motionStage.add(arc, [{ strokeDasharray: '0 ' + c.toFixed(2) }, { strokeDasharray: len }], { duration: dur, delay });
    return s;
  };
  const countIn = (node, v, delay, dur, unit = '') => { if (motionStage && !Mo.still()) { node.textContent = '0' + unit; motionStage.then(() => Mo.countUp(node, v, { delay, dur, text: x => Math.round(x) + unit })); } };
  const bigNum = el('text', { svg: 1, class: 'ring-num', x: 95, y: 100, 'text-anchor': 'middle', text: fmt(ours.main.moving_s, 0) + ' s' });
  $('#donut').append(ring(190, 24, num(ours.main.moving_s), Th.ink(ours), [bigNum, el('text', { svg: 1, class: 'ring-of', x: 95, y: 124, 'text-anchor': 'middle', text: 'of 300 s' })]), el('b', { text: ours.label }));
  countIn(bigNum, num(ours.main.moving_s), 0, 820, ' s');
  [...M].filter(m => m !== ours).sort((a, b) => num(b.main.moving_s) - num(a.main.moving_s)).forEach((m, i) => {
    const t = el('text', { svg: 1, class: 'ring-small', x: 20, y: 24.5, 'text-anchor': 'middle', text: fmt(m.main.moving_s, 0) }), delay = 160 + 40 * i;
    $('#rings').append(el('div', {}, ring(40, 5, num(m.main.moving_s), 'currentColor', [t], delay, 560), el('span', { text: m.label })));
    countIn(t, num(m.main.moving_s), delay, 560);
  });
  if (motionStage) Mo.onVisible($('#donut'), () => motionStage.play(), .5);

  /* summary 3: inputs, with the video's marks; the rows come in one after another when first seen */
  const extra = Object.keys(inputLabels).filter(k => M.some(m => uses(m, k)) && M.some(m => m.ours && !uses(m, k))), free = site.free_labels || {}, ticks = $('#ticks');
  if (extra.length) {
    ticks.append(el('thead', {}, el('tr', {}, el('th', { text: '' }), ...extra.map(k => el('th', { text: free[k] || ('no ' + inputLabels[k]) })))));
    const rowsIn = (site.inputs_order || []).map(k => M.find(m => m.key === k)).filter(Boolean), body = el('tbody');
    (rowsIn.length === M.length ? rowsIn : [ours, ...M.filter(m => m !== ours)]).forEach(m => body.append(el('tr', { class: m.ours ? 'ours' : '' }, el('td', { text: m.label }),
      ...extra.map(k => uses(m, k) ? (raw(m, k) === 'generic' ? el('td', { class: 'gen', text: '○', title: 'generic box, not the scene’s' }) : el('td', { class: 'no', text: '–', title: 'given: ' + inputLabels[k] }))
                                   : el('td', { class: 'yes', text: '✓', title: 'not given: ' + inputLabels[k] })))));
    ticks.append(body);
    if (Mo) { const ts = Mo.stage();
      ticks.querySelectorAll('tr').forEach((tr, i) => ts.add(tr, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: 40 * i }));
      Mo.onVisible(ticks, () => ts.play(), .4); }
  } else ticks.closest('.panel').hidden = true;
  const flights = M.reduce((s, m) => s + (num(m.main.flights) || 0), 0);
  $('#count').textContent = (flights || 648) + ' flights = ' + M.length + ' methods × ' + scenes.length + ' scenes × ' + levels.length + ' levels × 3 repeats';

  /* all results */
  const inputKeys = Object.keys(inputLabels);
  const COLS = [{ key: 'psnr', label: 'PSNR', sd: 'psnr_sd', d: 2, up: true, sep: true }, { key: 'ssim', label: 'SSIM', d: 3, up: true }, { key: 'lpips', label: 'LPIPS', d: 3, up: false },
    { key: 'coverage', label: 'Coverage %', sd: 'coverage_sd', d: 1, up: true, sep: true }, { key: 'native_psnr', label: 'Own map PSNR', d: 2, up: true, extra: 'native_refined', sep: true },
    { key: 'W', label: 'W', d: 2, up: false, sep: true }, { key: 'moving_s', label: 'In motion s', d: 0, up: true }];
  const board = $('#board'), sort = { key: null, dir: 1 };
  /* a table sorted by a measure: the pressed header keeps the focus, and the line under the table says how the measure is taken */
  const sorted = (table, key, line) => { const b = table.querySelector('th button[data-key="' + key + '"]'); if (b) b.focus({ preventScroll: true }); miLine($(line), key); };
  const drawBoard = () => {
    const rows = [...M];
    if (sort.key) rows.sort((a, b) => { const x = num(a.main[sort.key]), y = num(b.main[sort.key]); return (x == null) - (y == null) || sort.dir * (x - y); });
    const best = Object.fromEntries(COLS.map(c => { const vs = M.map(m => num(m.main[c.key])).filter(v => v != null); return [c.key, c.up ? Math.max(...vs) : Math.min(...vs)]; }));
    board.textContent = '';
    board.append(el('thead', {}, el('tr', {}, el('th', { text: 'Method' }), ...inputKeys.map((k, i) => el('th', { class: i ? '' : 'sep', text: inputLabels[k] })),
      ...COLS.map(c => el('th', { class: c.sep ? 'sep' : '', 'aria-sort': sort.key === c.key ? (sort.dir > 0 ? 'ascending' : 'descending') : null },
        el('button', { type: 'button', 'data-key': c.key, 'aria-controls': 'board-how', title: 'Sort by ' + c.label, text: c.label + (c.up ? ' ↑' : ' ↓'), on: { click: () => { sort.dir = sort.key === c.key ? -sort.dir : (c.up ? -1 : 1); sort.key = c.key; drawBoard(); sorted(board, c.key, '#board-how'); } } }))))));
    const body = el('tbody');
    rows.forEach(m => body.append(el('tr', { class: m.ours ? 'ours' : '' }, el('td', {}, el('i', { style: 'background:' + Th.ink(m) }), m.label),
      ...inputKeys.map((k, i) => el('td', { class: 'inp ' + (uses(m, k) ? 'on' : 'off') + (i ? '' : ' sep'), text: !uses(m, k) ? '–' : typeof raw(m, k) === 'string' ? boxWord(raw(m, k)) : '●' })),
      ...COLS.map(c => { const v = num(m.main[c.key]);
        return el('td', { class: (c.sep ? 'sep ' : '') + (v != null && v === best[c.key] ? 'best' : '') }, fmt(v, c.d),
          c.sd && num(m.main[c.sd]) != null ? el('span', { class: 'sd', text: ' ± ' + fmt(m.main[c.sd], c.d) }) : null,
          c.extra && num(m.main[c.extra]) != null ? el('span', { class: 'sd', text: ' (' + fmt(m.main[c.extra], c.d) + ')' }) : null); }))));
    board.append(body);
  };
  drawBoard();
  $('#board-note').textContent = site.board_note || 'PSNR, SSIM, LPIPS: common backend. Mean ± standard deviation over the three repeats. Own map PSNR: at the end of the flight; in parentheses after +30 s refinement, not ranked. W: seconds the drone stands still for the method per second in motion. ● input given.';

  /* by scene and by level */
  const MX = [{ key: 'coverage', label: 'Coverage %', d: 1 }, { key: 'psnr', label: 'PSNR', d: 2 }], mx = { key: 'coverage' }, matrix = $('#matrix');
  const drawMatrix = () => {
    const bs = AB.by_scene || {}, bl = AB.by_level || {}, d = MX.find(m => m.key === mx.key).d;
    const cols = [...scenes.map((s, i) => ({ label: sceneName(s.key), sep: i === 0, get: m => ((bs[m.key] || {})[s.key] || {})[mx.key] })), ...levels.map((l, i) => ({ label: l.label, sep: i === 0, get: m => ((bl[m.key] || {})[l.key] || {})[mx.key] }))];
    const all = M.flatMap(m => cols.map(c => num(c.get(m)))).filter(v => v != null), lo = Math.min(...all), hi = Math.max(...all);
    matrix.textContent = '';
    matrix.append(el('thead', {}, el('tr', {}, el('th', { text: 'Method' }), ...cols.map(c => el('th', { class: c.sep ? 'sep' : '', text: c.label })))));
    const body = el('tbody');
    M.forEach(m => body.append(el('tr', { class: m.ours ? 'ours' : '' }, el('td', {}, el('i', { style: 'background:' + Th.ink(m) }), m.label),
      ...cols.map(c => { const v = num(c.get(m)), top = Math.max(...M.map(o => num(c.get(o))).filter(x => x != null));
        return el('td', { class: 'h' + (c.sep ? ' sep' : '') + (v != null && v === top ? ' best' : ''), style: v == null ? null : '--a:' + (.03 + .3 * (v - lo) / ((hi - lo) || 1)).toFixed(3) }, el('span', { text: fmt(v, d) })); }))));
    matrix.append(body);
  };
  seg($('#pick-mx'), MX.map(m => [m.key, m.label]), () => mx.key, k => { mx.key = k; drawMatrix(); });
  if (AB.by_scene) drawMatrix(); else $('#fold-matrix').hidden = true;

  /* the scored views, and every method at the same view */
  const V = window.ABViews, planOf = scene => R.load(scene, 'd3').then(cell => { const first = Object.values(cell.methods).find(m => m.valid && m.X); return { plan: cell.plan, get img() { return cell.pic(); }, redraw: f => cell.redraws.add(f), takeoff: first ? [first.X[0], first.Y[0]] : null }; });   // img: the plan picture of the current theme, null until loaded
  if (V && R) {
    const ex = V.Explorer($('#views-explorer'), Object.assign(Sel.get(), { methods: M, label: k => (M.find(m => m.key === k) || {}).label || k, plan: planOf }));
    nearby($('#views'), now => ex.show(now.scene, now.level).catch(() => {}));
  }

  /* the reconstructions as navigable scenes */
  const S3 = window.ABScene3D, splats = window.ABSplats, s3host = $('#scene3d');
  if (S3 && splats && V && R && Object.keys(splats.cells || {}).length) {
    const s3 = S3.mount(s3host, Object.assign({ index: splats, gt: window.ABGroundTruth, methods: M, camera: site.camera, reference: 'random-walk', scenes, levels, sceneName, views: V.load, plan: planOf }, Sel.get()));
    const chip = () => { const c = $('#chip-3d'); c.textContent = chipOf(s3.state.scene, s3.state.level); c.hidden = false; };       // the cell the viewer shows
    chip(); s3host.addEventListener('click', () => setTimeout(chip, 0)); Sel.on(() => setTimeout(chip, 0));
    window.__s3 = s3;
  } else if (s3host) {                                    // a copy without the 3D models: the recorded camera path takes the section
    const sec = $('#recon'), more = sec.querySelector('details.more'); sec.classList.add('no3d'); if (more) more.open = true;
    $('#recon-h').textContent = 'Reconstructions on one camera path';
  }

  /* every scene, level and method */
  const FULL = [['coverage', 'Coverage %', 1, 'coverage_sd'], ['psnr', 'PSNR', 2, 'psnr_sd'], ['ssim', 'SSIM', 3], ['lpips', 'LPIPS', 3], ['native_psnr', 'Own map PSNR', 2], ['path_m', 'Path m', 1],
    ['moving_s', 'Moving s', 0], ['thinking_s', 'Thinking s', 0], ['refused_s', 'Refused s', 0], ['waiting_s', 'Waiting s', 0], ['W', 'W', 2], ['refused_share', 'Refused %', 1], ['valid', 'Flights', 0]];
  const fl = { scene: 'all', level: 'all', method: 'all', sort: null, dir: 1 }, full = $('#full');
  const fullRows = () => { const rows = [];
    scenes.forEach(s => levels.forEach(l => M.forEach(m => { const c = (((AB.cells || {})[s.key] || {})[l.key] || {})[m.key] || {};
      if ((fl.scene === 'all' || fl.scene === s.key) && (fl.level === 'all' || fl.level === l.key) && (fl.method === 'all' || fl.method === m.key)) rows.push({ s, l, m, c }); })));
    const val = (r, k) => k === 'refused_share' ? (num(r.c[k]) == null ? null : 100 * num(r.c[k])) : num(r.c[k]);
    if (fl.sort) rows.sort((a, b) => { const x = val(a, fl.sort), y = val(b, fl.sort); return (x == null) - (y == null) || fl.dir * (x - y); });
    return rows.map(r => Object.assign(r, { val: k => val(r, k) })); };
  const drawFull = () => {
    full.textContent = '';
    full.append(el('thead', {}, el('tr', {}, el('th', { text: 'Scene' }), el('th', { text: 'Level' }), el('th', { text: 'Method' }),
      ...FULL.map(([k, label], i) => el('th', { class: i === 0 ? 'sep' : '', 'aria-sort': fl.sort === k ? (fl.dir > 0 ? 'ascending' : 'descending') : null },
        el('button', { type: 'button', 'data-key': k, 'aria-controls': 'full-how', text: label, title: 'Sort by ' + label, on: { click: () => { fl.dir = fl.sort === k ? -fl.dir : -1; fl.sort = k; drawFull(); sorted(full, k, '#full-how'); } } }))))));
    const body = el('tbody');
    fullRows().forEach(r => body.append(el('tr', { class: r.m.ours ? 'ours' : '' }, el('td', { text: sceneName(r.s.key) }), el('td', { text: r.l.label }), el('td', {}, el('i', { style: 'display:inline-block;width:3px;height:14px;border-radius:2px;margin-right:8px;vertical-align:-2px;background:' + Th.ink(r.m) }), r.m.label),
      ...FULL.map(([k, , d, sd], i) => el('td', { class: i === 0 ? 'sep' : '' }, r.c.note && k === 'coverage' ? 'no valid flight' : fmt(r.val(k), d), sd && num(r.c[sd]) != null ? el('span', { class: 'sd', text: ' ± ' + fmt(r.c[sd], d) }) : null)))));
    full.append(body);
  };
  $('#full-scene').append(pill('Scene', [['all', 'all'], ...scenes.map(s => [s.key, sceneName(s.key)])], () => fl.scene, k => { fl.scene = k; drawFull(); }));
  $('#full-level').append(pill('Level', [['all', 'all'], ...levels.map(l => [l.key, l.label])], () => fl.level, k => { fl.level = k; drawFull(); }));
  $('#full-method').append(pill('Method', [['all', 'all'], ...M.map(m => [m.key, m.label])], () => fl.method, k => { fl.method = k; drawFull(); }));
  drawFull();

  /* the three tables are folded away; a line says what each holds */
  $('#sum-board').textContent = 'inputs, image quality, coverage, W, time in motion';
  $('#sum-matrix').textContent = 'coverage or PSNR, by scene and by level';
  $('#sum-full').textContent = 'scene × level × method: ' + scenes.length * levels.length * M.length + ' rows, ' + FULL.length + ' measures, CSV';
  if (Mo) ['#fold-board', '#fold-matrix', '#fold-full'].forEach(id => Mo.fold($(id)));
  else document.querySelectorAll('#results .fold-body').forEach(b => { b.hidden = false; });
  $('#csv').addEventListener('click', () => {
    const save = { scene: fl.scene, level: fl.level, method: fl.method }; Object.assign(fl, { scene: 'all', level: 'all', method: 'all' });
    const lines = [['scene', 'level', 'method', ...FULL.map(f => f[0]), 'coverage_sd', 'psnr_sd'].join(',')];
    fullRows().forEach(r => lines.push([r.s.key, r.l.key, r.m.key, ...FULL.map(f => r.val(f[0]) == null ? '' : r.val(f[0])), r.c.coverage_sd ?? '', r.c.psnr_sd ?? ''].join(',')));
    Object.assign(fl, save);
    const a = el('a', { href: URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' })), download: 'activebench_cells.csv' }); document.body.append(a); a.click(); a.remove();
  });

  /* closing */
  if (site.closing) $('#closing-line').textContent = site.closing;
  if (paper.bibtex && !site.anonymous) {
    $('#cite').hidden = false; $('#bib').textContent = paper.bibtex;
    $('#copy-bib').addEventListener('click', e => navigator.clipboard.writeText(paper.bibtex).then(() => { e.target.textContent = 'Copied'; },
      () => { const r = document.createRange(); r.selectNodeContents($('#bib')); getSelection().removeAllRanges(); getSelection().addRange(r); }));
  }
  $('#foot-2').textContent = site.footer || '';

  /* the visit counter: every visit is one flight of this page. site.counter names a counting service (hit: add one
     and read, get: read only) and the hosts that count; a browser counts once per day and only there.
     On another host the count is only read. Without the setting, or when the service does not answer, the line
     stays hidden. The number rolls up like a stopwatch when the line comes into view. */
  const counter = site.counter, flightLine = $('#flight-no');
  if (counter && counter.hit && counter.get && 'fetch' in window) {
    const home = (counter.hosts || []).includes(location.hostname), today = new Date().toISOString().slice(0, 10);
    let seen = false;
    try { seen = localStorage.getItem('ab-flight') === today; } catch (e) { /* storage unavailable: count the visit */ }
    fetch(home && !seen ? counter.hit : counter.get).then(r => r.ok ? r.json() : Promise.reject(new Error('no count'))).then(d => {
      const n = Math.round(Number(d.value));
      if (!(n > 0)) return;
      if (home) try { localStorage.setItem('ab-flight', today); } catch (e) { /* as above */ }
      const out = $('#flight-n'), show = v => { out.textContent = '№ ' + Math.round(v).toLocaleString('en-US'); };
      show(n); flightLine.hidden = false; ask();
      if (!('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const watch = new IntersectionObserver(entries => {
        if (!entries.some(e => e.isIntersecting)) return;
        watch.disconnect();
        const from = Math.max(0, n - Math.min(n, 60)), t0 = performance.now();
        const roll = t => { const k = Math.min(1, (t - t0) / 1100); show(from + (n - from) * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(roll); };
        show(from); requestAnimationFrame(roll);
      }, { threshold: 0.6 });
      watch.observe(flightLine);
    }).catch(() => { /* no counter: the page is complete without the line */ });
  }
  tick(); addEventListener('load', ask);
})();
