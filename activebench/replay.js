/* Replays of recorded flights, drawn in the browser from assets/tracks/<scene>_<level>.js (window.ABTracks).
   One cell holds, on a 0.5 s grid, the executed positions of the nine methods, their state per interval (m moving,
   t thinking, r refused, w waiting) and the tracks of the scene's people and objects. Three views share one clock
   each: Race (nine tiles), Solo (one method, the clock large) and SceneView (the world alone). Names, colours and
   glyphs are those of the video's legend. Colours are tokens of page.css, read through ABTheme when a frame is
   drawn; a change of theme draws every view again, with the plan picture of that theme.

   Every plan is drawn into a box whose size the stylesheet gives (the same for every scene), the plan as large as
   the box allows: nothing on the page moves when another scene is shown. A view plays while it is on screen and
   rests otherwise; one button plays and pauses it. Until its cell has arrived a view says so. */
window.ABReplay = (function () {
  'use strict';
  const T = window.ABTheme;
  const STATE = { m: null, t: '--think', r: '--refused', w: '--wait' }, NAME = { m: 'moving', t: 'thinking', r: 'refused', w: 'waiting' };
  const WORLD = '--world', LEVEL = ['--world', '--route-1', '--route-2', '--route-3'];
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else n.setAttribute(k, v); }
    for (const kid of kids.flat(Infinity)) if (kid != null) n.append(kid); return n; };

  /* cells arrive as scripts, so the page also opens from disk */
  const pending = {};
  function load(scene, level) {
    const key = scene + '_' + level;
    window.ABTracks = window.ABTracks || {};
    if (!pending[key]) pending[key] = new Promise((resolve, reject) => {
      if (window.ABTracks[key]) return resolve(prepare(window.ABTracks[key]));
      const s = el('script', { src: 'assets/tracks/' + key + '.js' });
      s.onload = () => window.ABTracks[key] ? resolve(prepare(window.ABTracks[key])) : reject(new Error('no tracks for ' + key));
      s.onerror = () => { delete pending[key]; reject(new Error('tracks of ' + key + ' did not load')); };      // asked again the next time
      document.head.append(s);
    });
    return pending[key];
  }
  function prepare(cell) {
    if (cell.ready) return cell;
    const n = cell.n, dt = cell.dt;
    for (const m of Object.values(cell.methods)) {
      if (!m.valid) continue;
      m.X = Float32Array.from(m.x, v => v / 100); m.Y = Float32Array.from(m.y, v => v / 100);
      m.path = new Float32Array(n); m.moved = new Float32Array(n);
      for (let i = 1; i < n; i++) {
        m.path[i] = m.path[i - 1] + Math.hypot(m.X[i] - m.X[i - 1], m.Y[i] - m.Y[i - 1]);
        m.moved[i] = m.moved[i - 1] + (m.state[i - 1] === 'm' ? dt : 0);
      }
    }
    for (const a of cell.actors) { a.X = Float32Array.from(a.x, v => v / 100); a.Y = Float32Array.from(a.y, v => v / 100); }
    /* the plan picture of the current theme (null until it has loaded); a scene without a dark picture keeps the light one */
    cell.redraws = new Set(); const pics = {}, again = () => cell.redraws.forEach(f => f());
    const pic = src => pics[src] || (pics[src] = Object.assign(new Image(), { onload: again, onerror: () => { if (src !== cell.plan.image) { pics[src] = pic(cell.plan.image); again(); } }, src }));
    cell.pic = () => { const im = pic(T.plan(cell.plan.image)); return im.complete && im.naturalWidth ? im : null; };
    cell.pic(); cell.ready = true; return cell;
  }

  /* one clock per view: scene time in seconds, advanced on animation frames */
  function Clock(duration, onTick) {
    const c = { t: still ? duration : 0, speed: 24, playing: false, duration };
    let last = 0, hold = 0, raf = 0;
    const frame = now => {
      if (!c.playing) return;
      const d = Math.min(.1, (now - last) / 1000); last = now;
      if (c.t >= c.duration) { hold += d; if (hold > 2.5) { c.t = 0; hold = 0; } }
      else c.t = Math.min(c.duration, c.t + d * c.speed);
      onTick(c.t); raf = requestAnimationFrame(frame);
    };
    c.play = () => { if (c.playing) return; c.playing = true; if (c.t >= c.duration) c.t = 0; last = performance.now(); raf = requestAnimationFrame(frame); onTick(c.t); };
    c.pause = () => { c.playing = false; cancelAnimationFrame(raf); onTick(c.t); };
    c.seek = t => { c.t = Math.max(0, Math.min(c.duration, t)); hold = 0; onTick(c.t); };
    return c;
  }
  const visible = (node, clock, wanted) => { if (!('IntersectionObserver' in window)) return;
    new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { if (wanted() && !still) clock.play(); } else clock.pause(); }), { threshold: .25 }).observe(node); };

  /* drawing: the canvas has its box from the stylesheet; its pixels follow the box */
  function fit(canvas) {
    const r = Math.min(2, devicePixelRatio || 1), w = Math.max(40, canvas.clientWidth), h = Math.max(8, canvas.clientHeight);
    if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    const g = canvas.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); return [g, w, h];
  }
  function frameOf(cell, w, h, pad) {
    const [x0, y0, x1, y1] = cell.plan.bounds, s = Math.min((w - 2 * pad) / (x1 - x0), (h - 2 * pad) / (y1 - y0));
    const ox = (w - s * (x1 - x0)) / 2, oy = (h - s * (y1 - y0)) / 2;
    return { s, px: x => ox + (x - x0) * s, py: y => oy + (y - y0) * s, ox, oy, pw: s * (x1 - x0), ph: s * (y1 - y0) };
  }
  const at = (arr, f) => { const i = Math.min(arr.length - 1, Math.floor(f)), j = Math.min(arr.length - 1, i + 1), u = f - i; return arr[i] + (arr[j] - arr[i]) * u; };
  function drawPlan(g, cell, fr) { const im = cell.pic(); if (im) g.drawImage(im, fr.ox, fr.oy, fr.pw, fr.ph); }
  function drawActors(g, cell, fr, f, level, size) {
    for (const a of cell.actors) {
      if (a.level > level) continue;
      const ax = at(a.X, f), ay = at(a.Y, f), b = cell.plan.bounds;
      if (ax < b[0] || ax > b[2] || ay < b[1] || ay > b[3]) continue;      // an actor that walks out of the drawn plan is not drawn there
      const x = fr.px(ax), y = fr.py(ay), i0 = Math.max(0, Math.floor(f) - 16);
      g.strokeStyle = T.css(LEVEL[a.level] || WORLD); g.globalAlpha = .35; g.lineWidth = size * .5; g.beginPath();
      for (let i = i0; i <= Math.floor(f); i++) { const X = fr.px(a.X[i]), Y = fr.py(a.Y[i]); i === i0 ? g.moveTo(X, Y) : g.lineTo(X, Y); }
      g.lineTo(x, y); g.stroke(); g.globalAlpha = 1; g.fillStyle = T.css(WORLD);
      if (a.kind === 'person') { g.beginPath(); g.arc(x, y, size, 0, 6.2832); g.fill(); } else g.fillRect(x - size * .9, y - size * .9, size * 1.8, size * 1.8);
    }
  }
  function drawTrack(g, m, fr, f, color, width, head) {
    const k = Math.floor(f), x = fr.px(at(m.X, f)), y = fr.py(at(m.Y, f));
    g.strokeStyle = color; g.lineWidth = width; g.lineJoin = g.lineCap = 'round'; g.globalAlpha = .9; g.beginPath(); g.moveTo(fr.px(m.X[0]), fr.py(m.Y[0]));
    for (let i = 1; i <= k; i++) g.lineTo(fr.px(m.X[i]), fr.py(m.Y[i]));
    g.lineTo(x, y); g.stroke(); g.globalAlpha = 1;
    if (m.yaw) { const a = at(m.yaw, f) * Math.PI / 180; g.fillStyle = color; g.globalAlpha = .28; g.beginPath(); g.moveTo(x, y); g.arc(x, y, head * 3.2, a - .5, a + .5); g.closePath(); g.fill(); g.globalAlpha = 1; }
    g.fillStyle = T.css('--plan-floor'); g.beginPath(); g.arc(x, y, head + 1.5, 0, 6.2832); g.fill(); g.fillStyle = color; g.beginPath(); g.arc(x, y, head, 0, 6.2832); g.fill();
    return [x, y];
  }
  function drawStrip(canvas, m, color, f, n) {
    const [g, w, H] = fit(canvas);
    g.clearRect(0, 0, w, H); g.fillStyle = T.css('--track-bg'); g.fillRect(0, 0, w, H);
    if (!m) return;
    const k = Math.floor(f), step = w / (n - 1); let i = 0;
    while (i < k) { let j = i; const c = m.state[i]; while (j < k && m.state[j] === c) j++;
      g.fillStyle = c === 'm' ? color : T.css(STATE[c]); const top = c === 'm' ? 0 : H / 2; g.fillRect(i * step, top, Math.max(.6, (j - i) * step), H - top); i = j; }
    g.fillStyle = T.css('--ink'); g.fillRect(Math.min(w - 1.5, f * step), 0, 1.5, H);
  }
  const mmss = t => Math.round(t) + ' s';
  /* the controls of a replay: one button (play, pause), the time of the flight, and a slider on it that follows the
     clock unless a finger or the pointer holds it */
  function playButton(clock) {
    return el('button', { class: 'rp-play', type: 'button', 'aria-label': 'Play the replay', on: { click: () => { clock.wanted = !clock.playing; clock.playing ? clock.pause() : clock.play(); } } });
  }
  function slider(clock, cls) {
    const range = el('input', { type: 'range', min: 0, max: clock.duration, step: .5, value: 0, class: cls, 'aria-label': 'Time in the flight', on: { input: e => { clock.seek(Number(e.target.value)); } } });
    let held = false;
    range.addEventListener('pointerdown', () => { held = true; }); ['pointerup', 'pointercancel', 'blur'].forEach(ev => range.addEventListener(ev, () => { held = false; }));
    range.sync = t => { if (!held) range.value = t; range.setAttribute('aria-valuetext', 'second ' + Math.round(t) + ' of ' + Math.round(clock.duration)); };
    return range;
  }
  function toolbar(clock) {
    const play = playButton(clock), range = slider(clock, 'rp-range'), time = el('span', { class: 'rp-time', text: 't = 0 s' });
    const bar = el('div', { class: 'rp-bar' }, play, range, time);
    bar.sync = t => { dress(play, clock); range.sync(t); time.textContent = 't = ' + mmss(t); };
    return bar;
  }
  const dress = (play, clock) => { play.dataset.state = clock.playing ? 'playing' : 'paused'; play.setAttribute('aria-label', clock.playing ? 'Pause the replay' : 'Play the replay'); };
  /* what a view says while its cell is on the way, or when it did not come */
  function waiter(box) {
    const p = el('p', { class: 'rp-wait', role: 'status', hidden: '' }); box.append(p);
    return { loading() { p.textContent = 'Loading the recorded flights…'; p.hidden = false; }, failed() { p.textContent = 'The recorded flights did not load.'; p.hidden = false; }, done() { p.hidden = true; } };
  }
  /* show(scene, level) of a view: the newest request wins, whatever order the cells arrive in */
  function shower(wait, take) {
    let asked = 0;
    return (scene, level) => { const mine = ++asked; wait.loading();
      return load(scene, level).then(cell => { if (mine !== asked) return cell; wait.done(); take(cell); return cell; }, err => { if (mine === asked) wait.failed(); throw err; }); };
  }

  /* Race: nine tiles on one clock */
  function Race(host, methods, opts = {}) {
    const view = { cell: null, level: 0 }, tiles = {};
    const clock = Clock(300, t => draw(t)); clock.wanted = true;
    const bar = toolbar(clock), grid = el('div', { class: 'rp-grid' });
    methods.forEach(m => { const t = tiles[m.key] = {};
      t.root = el('div', { class: 'rp-tile' + (m.ours ? ' ours' : '') },
        el('div', { class: 'rp-name' }, el('i', { style: 'background:' + T.ink(m) }), el('span', { text: m.label }), m.ours ? el('b', { text: 'ours' }) : null),
        el('div', { class: 'rp-body' }, t.plan = el('canvas', { class: 'rp-plan' }),
          el('div', { class: 'rp-stats' }, el('small', { text: 'in motion' }), t.moved = el('span', { text: '–' }), t.lab2 = el('small', { text: 'coverage' }), t.second = el('span', { text: '–' }))),
        t.strip = el('canvas', { class: 'rp-strip' }));
      grid.append(t.root); });
    host.textContent = ''; host.classList.add('rp-race'); host.append(bar, el('p', { class: 'rp-key', text: 'per method: seconds in motion, coverage' }), grid);      // the key of the two numbers where the tiles are too small to label them
    const wait = waiter(host);
    function draw(t) {
      const cell = view.cell; bar.sync(t); if (!cell) return;
      const f = t / cell.dt;
      methods.forEach(m => { const tile = tiles[m.key], d = cell.methods[m.key], [g, w, h] = fit(tile.plan), fr = frameOf(cell, w, h, 3);
        g.clearRect(0, 0, w, h); drawPlan(g, cell, fr); drawActors(g, cell, fr, f, view.level, 2.2);
        tile.root.classList.toggle('none', !d || !d.valid);
        if (!d || !d.valid) { tile.moved.textContent = '–'; tile.lab2.textContent = 'no valid flight'; tile.second.textContent = ''; drawStrip(tile.strip, null, null, 0, cell.n); return; }
        drawTrack(g, d, fr, f, T.series(m), 1.5, 3);
        tile.moved.textContent = Math.round(at(d.moved, f)) + ' s';
        if (d.coverage_t) { tile.lab2.textContent = 'coverage'; tile.second.textContent = (at(d.coverage_t, f) / 10).toFixed(1) + ' %'; }
        else { tile.lab2.textContent = 'coverage at 300 s'; tile.second.textContent = d.final && d.final.coverage != null ? Number(d.final.coverage).toFixed(1) + ' %' : '–'; }
        drawStrip(tile.strip, d, T.series(m), f, cell.n); });
    }
    const show = shower(wait, cell => { view.cell = cell; cell.redraws.add(() => { if (view.cell === cell) draw(clock.t); }); clock.duration = cell.duration_s; draw(clock.t); });
    const api = { clock, show(scene, level) { view.level = Number(level.slice(1)); return show(scene, level); } };
    addEventListener('resize', () => draw(clock.t)); T.on(() => draw(clock.t)); visible(host, clock, () => clock.wanted !== false && opts.autoplay !== false);
    return api;
  }

  /* Solo: one method, the clock and its state large. The strip of the flight's states under the plan is also the
     slider of its time; the legend of the four states says what each is. */
  const GLOSS = { m: 'a command is executing', t: 'the method computes its next move', r: 'time lost after a refused motion', w: 'for the next request' };
  function Solo(host, methods, opts = {}) {
    const view = { cell: null, level: 0, method: opts.method || methods[0].key };
    const clock = Clock(300, t => draw(t)); clock.wanted = true; clock.speed = opts.speed || 8;
    const plan = el('canvas', { class: 'rp-plan big' }), strip = el('canvas', { class: 'rp-strip big' }), big = el('div', { class: 'rp-clock', text: 't = 0 s' }), pill = el('div', { class: 'rp-pill', text: 'moving' });
    const moved = el('span'), stood = el('span'), play = playButton(clock), range = slider(clock, 'rp-over');
    const select = el('select', { 'aria-label': 'Method', on: { change: e => { view.method = e.target.value; draw(clock.t); } } }, methods.map(m => el('option', { value: m.key, text: m.label })));
    select.value = view.method;
    const stage = el('div', { class: 'rp-stage' }, plan, el('div', { class: 'rp-scrub' }, strip, range));
    host.textContent = '';
    host.append(el('div', { class: 'rp-solo' }, stage,
      el('div', { class: 'rp-side' }, el('div', { class: 'rp-now' }, play, big), pill, el('dl', { class: 'rp-facts' }, el('dt', { text: 'in motion' }), el('dd', {}, moved), el('dt', { text: 'standing still' }), el('dd', {}, stood)),
        el('label', { class: 'choice' }, el('span', { text: 'Method' }), select),
        el('dl', { class: 'rp-gloss' }, ['m', 't', 'r', 'w'].map(k => [el('dt', { 'data-k': k }, el('i'), NAME[k]), el('dd', { text: GLOSS[k] })])))));
    const wait = waiter(stage);
    function draw(t) {
      const cell = view.cell; dress(play, clock); range.sync(t); big.textContent = 't = ' + mmss(t); if (opts.onTick) opts.onTick(t); if (!cell) return;
      const m = methods.find(x => x.key === view.method), d = cell.methods[view.method], f = t / cell.dt, [g, w, h] = fit(plan), fr = frameOf(cell, w, h, 8);
      g.clearRect(0, 0, w, h); drawPlan(g, cell, fr); drawActors(g, cell, fr, f, view.level, 4.5);
      host.style.setProperty('--m', T.ink(m));
      if (!d || !d.valid) { pill.textContent = 'no valid flight'; pill.dataset.k = 'w'; moved.textContent = stood.textContent = '–'; drawStrip(strip, null, null, 0, cell.n); return; }
      const k = d.state[Math.min(d.state.length - 1, Math.floor(f))], [x, y] = drawTrack(g, d, fr, f, T.series(m), 2.6, 6);
      if (k !== 'm') { g.strokeStyle = T.css(k === 'w' ? '--ink-3' : STATE[k]); g.lineWidth = 2.5; g.beginPath(); g.arc(x, y, 13, 0, 6.2832); g.stroke(); }
      pill.textContent = NAME[k]; pill.dataset.k = k;
      moved.textContent = Math.round(at(d.moved, f)) + ' s'; stood.textContent = Math.round(t - at(d.moved, f)) + ' s';
      drawStrip(strip, d, T.series(m), f, cell.n);
    }
    const show = shower(wait, cell => { view.cell = cell; cell.redraws.add(() => { if (view.cell === cell) draw(clock.t); }); draw(clock.t); });
    const api = { clock, show(scene, level) { view.level = Number(level.slice(1)); return show(scene, level); } };
    addEventListener('resize', () => draw(clock.t)); T.on(() => draw(clock.t)); visible(host, clock, () => clock.wanted !== false);
    return api;
  }

  /* the camera of a film on a plan: its whole path, where it is now, and its field of view as a cone (3 m long, to scale) */
  function drawCamera(g, fr, cam) {
    const p = cam.path, now = cam.pose(); if (!p || !now) return;
    g.strokeStyle = T.css('--ink-2'); g.lineWidth = 1.5; g.lineJoin = g.lineCap = 'round'; g.globalAlpha = .6; g.setLineDash([1, 5]); g.beginPath();
    for (let i = 0; i < p.x.length; i++) { const X = fr.px(p.x[i] / 100), Y = fr.py(p.y[i] / 100); i ? g.lineTo(X, Y) : g.moveTo(X, Y); }
    g.stroke(); g.setLineDash([]);
    const x = fr.px(now.x), y = fr.py(now.y), a = now.yaw * Math.PI / 180, half = (p.hfov_deg || 75) * Math.PI / 360, r = 3 * fr.s;
    g.fillStyle = T.css('--ink'); g.globalAlpha = .14; g.beginPath(); g.moveTo(x, y); g.arc(x, y, r, a - half, a + half); g.closePath(); g.fill();
    g.strokeStyle = T.css('--ink'); g.globalAlpha = .45; g.lineWidth = 1; g.beginPath(); g.moveTo(x + r * Math.cos(a - half), y + r * Math.sin(a - half)); g.lineTo(x, y); g.lineTo(x + r * Math.cos(a + half), y + r * Math.sin(a + half)); g.stroke();
    g.globalAlpha = 1; g.fillStyle = T.css('--plan-floor'); g.beginPath(); g.arc(x, y, 6.5, 0, 6.2832); g.fill(); g.fillStyle = T.css('--ink'); g.beginPath(); g.arc(x, y, 5, 0, 6.2832); g.fill();
  }

  /* SceneView: the world alone, people and objects on their routes. A camera film can take its clock (follow): the
     plan then shows the scene at the film's time and where the film's camera is, and its own bar is put away. */
  function SceneView(host, opts = {}) {
    const view = { cell: null, level: 3, cam: null };
    const clock = Clock(300, t => draw(t)); clock.wanted = true; clock.speed = opts.speed || 8;
    const plan = el('canvas', { class: 'rp-plan big' }), bar = opts.bare ? null : toolbar(clock);
    const box = el('div', { class: 'rp-box' }, plan);                    // the plan fills this box, whose size the stylesheet gives
    host.textContent = ''; host.append(box); if (bar) host.append(bar);
    const wait = waiter(box);
    function draw(t) {
      const cell = view.cell; if (view.cam) t = view.cam.time(); if (bar) bar.sync(t); if (!cell) return;
      const [g, w, h] = fit(plan), fr = frameOf(cell, w, h, 8), f = t / cell.dt;
      g.clearRect(0, 0, w, h); drawPlan(g, cell, fr);
      for (const a of cell.actors) { if (a.level > view.level) continue; g.strokeStyle = T.css(LEVEL[a.level]); g.globalAlpha = .22; g.lineWidth = 1.2; g.setLineDash(a.kind === 'person' ? [] : [4, 4]); g.beginPath();
        for (let i = 0; i < cell.n; i += 2) { const X = fr.px(a.X[i]), Y = fr.py(a.Y[i]); i ? g.lineTo(X, Y) : g.moveTo(X, Y); } g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      drawActors(g, cell, fr, f, view.level, opts.bare ? 3 : 5);
      if (view.cam) drawCamera(g, fr, view.cam);
    }
    const show = shower(wait, cell => { view.cell = cell; cell.redraws.add(() => { if (view.cell === cell) draw(clock.t); }); draw(clock.t); });
    const api = { clock, show(scene, level) { view.level = Number(level.slice(1)); if (view.cell) draw(clock.t); return show(scene, 'd3'); },       // the D3 cell holds the actors of every level
      follow(cam) { const had = !!view.cam; view.cam = cam || null; if (bar) bar.hidden = !!cam; clock.wanted = !cam;
        if (cam) clock.pause(); else if (had && !still) clock.play(); draw(clock.t); },
      redraw() { draw(clock.t); } };
    addEventListener('resize', () => draw(clock.t)); T.on(() => draw(clock.t)); visible(host, clock, () => clock.wanted !== false);
    return api;
  }
  return { load, Race, Solo, SceneView };
})();
