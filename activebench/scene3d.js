/* Navigable reconstructions. The models of a scene stand side by side in rows across the full width of the window,
   every one drawn with the SAME camera, and one way to move drives them all. The models are streamed level-of-detail
   copies (assets/splats, index in window.ABSplats); each pane draws within a budget of Gaussians that is a share of
   one total and follows the frame rate. Every pane has the aspect ratio of the drone's camera image. Libraries:
   three.js and Spark, from assets/vendor (loaded on demand). One canvas, one WebGL context; each pane has its own
   scene and Spark renderer (Spark sorts one set of Gaussians per renderer). The scored views (assets/views) are
   places to jump to: there the camera is the evaluation camera and the picture of the ground truth of that view is
   at hand. The first pane is the ground truth: the scene itself (its mesh, or its Gaussian scene; assets/gt, index in
   window.ABGroundTruth) drawn with the same camera, or, where the page does not carry the scene, the recorded
   picture at scored views. Colours (the ground between the panes, what a model never observed, the marks of the
   plan) are tokens of page.css, read through ABTheme when a frame is drawn. What a model never observed stays pale
   in the dark theme too: it is part of the picture, and the caption names it.

   What a visitor meets, in this order:
   - The entrance. Nothing of the scene is fetched and nothing is drawn in 3D until the visitor asks (a scene is 300
     to 450 MB of streamed data: too much to start unasked on any connection). Until then the panes show stills of
     themselves (assets/ui/s3: one small sheet per scene, rendered by this viewer at the scene's first scored view;
     posters.js makes them) under one action. The stills stay in the panes after the click until each model has
     arrived: a pane says "Loading" on a picture, not on a blank.
   - The demonstration. Once the models are there the camera sways calmly about the first scored view, a few times,
     marked "Demo", and rests on the view in between (there the panes carry their PSNR). The first input on the
     viewer (pointer, key, touch) ends it where the camera is: nothing jumps. A hint over the panes shows the two
     gestures of this device; each fades once the visitor has done it. With reduced motion: no demonstration, no
     glides, a still hint.
   - Things to do. "Next view" walks the few scored views where the methods' PSNR differs most (one per position,
     ordered as a walk from the start); "Start" goes back; the plan goes to any scored position. Everything else
     (which panes, detail, every scored view in turn, the frame rate) is behind "More", the keys behind "?".
   Nothing is drawn while the viewer is off screen, and a change of scene made elsewhere on the page (window.ABSel,
   the page's one selection of scene and level, where it exists) is fetched only when the viewer is seen again. */
window.ABScene3D = (function () {
  'use strict';
  const Th = window.ABTheme;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else n.setAttribute(k, v); }
    for (const kid of kids.flat()) if (kid != null) n.append(kid); return n; };
  const abs = p => new URL(p, document.baseURI).href;
  /* the models and scenes themselves may live on another host (remote.js): there a pane can wait for the host, or miss its files */
  const RM = window.ABRemote && window.ABRemote.active ? window.ABRemote : null, src = p => (RM ? RM.url(p) : abs(p));
  const SAY = { load: 'Loading…', limit: 'Download limit reached. Loading resumes by itself.', down: 'No answer from the file host. Retrying.', gone: 'This model did not load.' };
  const GO = 'Explore in 3D', NEAREST = 'Nearest scored view', VIEWS_ONLY = 'Scored views only for this scene.', GT_TAG = 'Ground truth', NO_GL = 'This browser cannot show the 3D scenes (it needs WebGL 2).';
  let libs = null;
  const loadLibs = () => libs || (libs = Promise.all([import(abs('assets/vendor/three.module.min.js')), import(abs('assets/vendor/spark.module.min.js'))]).then(([THREE, SPARK]) => ({ THREE, SPARK }), err => { libs = null; throw err; }));
  const loadGltf = () => import(abs('assets/vendor/GLTFLoader.js'));
  const coarse = matchMedia('(pointer: coarse)').matches, small = coarse || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const TOTAL = small ? 900000 : 3000000, PER_PANE = small ? 450000 : 1100000;      // Gaussians drawn: all panes together, and at most per pane
  const PAGES = small ? 32 : 72;                                                    // streamed pieces (65 536 Gaussians each) a pane keeps on the GPU
  const DETAIL = [['low', 'low', .5], ['medium', 'medium', 1], ['high', 'high', 2]];
  const WALK = 1.6, GAP = 3, STOPS = 5;
  const SWAY = 8, REST = 3, ROUNDS = 3, TURN = .15, TRUCK = .22;                    // the demonstration: seconds of one sway and of the rest after it, how often, and how far (rad, m)
  const fmt = (v, d = 1) => v == null || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(d);
  /* the gestures as small drawings; what moves in them moves by CSS (.s3-g in page.css), and stands still with reduced motion */
  const ARROWS = '<path class="r" d="M6 20h32M9.5 16.5 6 20l3.5 3.5M34.5 16.5 38 20l-3.5 3.5"/>';
  const key = (x, y, c, n) => '<g class="k k' + n + '"><rect x="' + x + '" y="' + y + '" width="12" height="10.5" rx="2.5"/><text x="' + (x + 6) + '" y="' + (y + 8) + '">' + c + '</text></g>';
  const GLYPH = { drag: ARROWS + '<path class="m slide" d="M19 1.5v12.6l3.1-2.8 2.5 5.4 2.1-1-2.5-5.3h4.3z"/>', keys: key(16, .5, 'W', 1) + key(3, 13, 'A', 2) + key(16, 13, 'S', 3) + key(29, 13, 'D', 4),
    one: ARROWS + '<g class="slide"><circle class="m" cx="22" cy="8" r="5.5"/></g>', two: '<path class="r" d="M7 3v18M3.5 6.5 7 3l3.5 3.5M3.5 17.5 7 21l3.5-3.5"/><g class="lift"><circle class="m" cx="21" cy="12" r="5.5"/><circle class="m" cx="35" cy="12" r="5.5"/></g>' };
  const glyph = name => { const t = document.createElement('template'); t.innerHTML = '<svg class="s3-g" viewBox="0 0 44 24" aria-hidden="true">' + GLYPH[name] + '</svg>'; return t.content.firstChild; };
  const HINTS = coarse ? [['look', 'one', '1 finger: look'], ['move', 'two', '2 fingers: move']] : [['look', 'drag', 'Drag to look'], ['move', 'keys', 'W A S D to move']];
  const LEGEND = coarse ? [['1 finger', 'look'], ['2 fingers', 'move'], ['pinch', 'forward / back'], ['tap plan', 'scored view']]
    : [['drag', 'look'], ['right-drag', 'pan'], ['wheel', 'forward'], ['W A S D', 'move'], ['Q E', 'down / up'], ['Shift', 'faster'], ['click plan', 'scored view']];

  function mount(host, cfg) {
    const cells = (cfg.index || {}).cells || {}, scenesInfo = (cfg.index || {}).scenes || {}, M = cfg.methods;
    /* the drone's camera: the panes take its aspect ratio, and the free view its field of view */
    const cam0 = cfg.camera || { width: 640, height: 480, hfov_deg: 75.178 }, ASPECT = cam0.width / cam0.height, ROAM_FOV = 2 * Math.atan(Math.tan(cam0.hfov_deg * Math.PI / 360) / ASPECT) * 180 / Math.PI, REF = cfg.reference || 'random-walk';
    const meth = k => M.find(m => m.key === k) || { key: k, label: k, color: 'var(--think)' };
    const has = (s, l) => (cells[s + '_' + l] || []).length > 0;
    /* the ground truth of a scene: its entry in the index with the scene's file; an entry without a file (or none) leaves
       the first pane to the recorded pictures of the scored views. A scene marked views_only that has no model either
       is shown without any 3D: the pictures of the four level directions at a scored position, chosen on the plan. */
    const gtEntry = (s = st.scene) => ((cfg.gt || {}).scenes || {})[s] || null;
    const gtInfo = () => { const g = gtEntry(); return g && g.url && !(G && G.gt.failed === st.scene) ? g : null; };
    const flatScene = s => !!(gtEntry(s) || {}).views_only && !cfg.levels.some(l => has(s, l.key)), flat = () => flatScene(st.scene);
    /* the level a scene is shown at: the one asked for, or the highest this copy has models of */
    const levelFor = (s, l) => has(s, l) || flatScene(s) ? l : (cfg.levels.slice().reverse().find(x => has(s, x.key)) || {}).key || null;
    /* the page's one selection of scene and level (state.js), where there is one: the viewer starts from it, follows it, and writes its own choices back */
    const Sel = window.ABSel && typeof window.ABSel.get === 'function' ? window.ABSel : null, asked = (Sel && Sel.get()) || {};
    const st = { scene: asked.scene || cfg.scene, level: asked.level || cfg.level, kind: 'common', off: new Set(), detail: 'medium', steady: false, on: false, engaged: false, took: false, view: null, yaw: 0, pitch: 0, roll: 0, fov: ROAM_FOV, fovTo: ROAM_FOV, factor: 1 };
    if (levelFor(st.scene, st.level)) st.level = levelFor(st.scene, st.level);
    else { const first = Object.keys(cells).find(k => cells[k].length); if (first) { st.level = first.slice(first.lastIndexOf('_') + 1); st.scene = first.slice(0, first.lastIndexOf('_')); } }
    const data = {}; let T = null, G = null;
    const list = () => cells[st.scene + '_' + st.level] || [];
    const ofKind = e => st.kind === 'common' ? e.kind === 'common' : e.kind !== 'common';
    const id = e => e.method + ':' + e.kind;
    const nameOf = e => meth(e.method).label + (e.kind === 'native_refined' ? ', +30 s refinement' : '');
    /* the panes of the current choice, in the page's method order; the refined map follows the map it refines */
    const entries = () => M.flatMap(m => list().filter(e => e.method === m.key && ofKind(e)).sort((a, b) => a.kind.localeCompare(b.kind)));
    const shown = () => entries().filter(e => !st.off.has(id(e)));
    /* a method that has a model of this kind in some cell is expected in every cell: where its model is not on this copy, its pane stays, empty and marked */
    const expected = () => M.filter(m => Object.values(cells).some(es => es.some(e => e.method === m.key && ofKind(e))));
    const panes = () => expected().flatMap(m => { const own = entries().filter(e => e.method === m.key); return own.length ? own.filter(e => !st.off.has(id(e))) : [{ method: m.key, kind: 'none', missing: true }]; });
    const dirOf = e => String(e.url || '').replace(/^assets\//, '').replace(/\/[^/]*$/, '');

    /* ---- elements ---- */
    const canvas = el('canvas', { class: 's3-canvas' }), tiles = el('div', { class: 's3-tiles' });
    const goBtn = el('button', { type: 'button', class: 'btn s3-go', text: GO }), posterNote = el('p', { class: 's3-poster-note' });
    const warm = () => { if (!flat() && !st.on) loadLibs().catch(() => { /* said when the visitor asks */ }); };          // the libraries, once the pointer shows interest: the click then starts at once
    const poster = el('div', { class: 's3-poster', on: { click: () => start(), pointerenter: warm, focusin: warm } }, el('div', { class: 's3-entry' }, goBtn, posterNote));
    const demoTag = el('span', { class: 's3-demo', hidden: '' }, el('i', {}), 'Demo');
    const coach = el('div', { class: 's3-coach', hidden: '' }, demoTag, HINTS.map(([k, g, text]) => el('span', { class: 's3-tip', 'data-k': k }, glyph(g), text)));
    const touchBtn = el('button', { type: 'button', class: 'btn s3-touch', hidden: '', text: 'Tap to steer', on: { click: () => engage(true) } });
    const exitBtn = el('button', { type: 'button', class: 's3-exit', hidden: '', text: 'Done', on: { click: () => engage(false) } });
    const view = el('div', { class: 's3-view', tabindex: 0, role: 'application', 'aria-label': 'Navigable 3D reconstructions, all drawn with one camera. Drag to look around; W A S D or the arrow keys to move; Q and E to move down and up.' }, canvas, tiles, coach, touchBtn, exitBtn, poster);
    const fold = (btn, panel) => { panel.hidden = !panel.hidden; btn.setAttribute('aria-expanded', String(!panel.hidden)); };
    const prevBtn = el('button', { type: 'button', class: 'btn ghost s3-ic', text: '←', title: 'Previous view', 'aria-label': 'Previous view', on: { click: () => tourStep(-1) } });
    const nextBtn = el('button', { type: 'button', class: 'btn s3-next', title: 'The next of the scored views where the methods differ most', on: { click: () => tourStep(1) } }, 'Next view', el('span', { 'aria-hidden': 'true', text: '→' }));
    const homeBtn = el('button', { type: 'button', class: 'btn ghost', text: 'Start', title: 'Back to the start', on: { click: () => goHome() } });
    const keysBtn = el('button', { type: 'button', class: 'btn ghost s3-ic', text: '?', title: 'Controls', 'aria-label': 'Controls', 'aria-expanded': 'false', on: { click: () => fold(keysBtn, legend) } });
    const moreBtn = el('button', { type: 'button', class: 'btn ghost', text: 'More', 'aria-expanded': 'false', on: { click: () => fold(moreBtn, more) } });
    const bar = el('div', { class: 's3-bar' }, prevBtn, nextBtn, homeBtn, el('span', { class: 's3-gap' }), keysBtn, moreBtn);
    const viewLab = el('span', { class: 's3-viewlab' }), pale = el('span', { class: 's3-pale' }, el('i', {}), 'pale: never observed'), cap = el('p', { class: 's3-cap' }, viewLab, pale);
    const why = el('p', { class: 's3-why' }), legend = el('p', { class: 'note s3-hint', hidden: '' }, LEGEND.map(([k, does]) => el('span', {}, el('kbd', { text: k }), does)));
    const chips = el('div', { class: 's3-chips' }), detailSeg = el('div', { class: 'seg' }), allLab = el('span', { class: 's3-viewlab' }), stats = el('p', { class: 's3-stats' });
    const allPrev = el('button', { type: 'button', class: 'btn ghost s3-ic', text: '←', title: 'Previous scored view', 'aria-label': 'Previous scored view', on: { click: () => { take(); stepView(-1); } } });
    const allNext = el('button', { type: 'button', class: 'btn ghost s3-ic', text: '→', title: 'Next scored view', 'aria-label': 'Next scored view', on: { click: () => { take(); stepView(1); } } });
    const row = (name, ...kids) => el('div', { class: 's3-row' }, el('span', { class: 'lab', text: name }), kids);
    const more = el('div', { class: 's3-more', hidden: '' }, row('Panes', chips), row('Detail', detailSeg), row('Every scored view', allPrev, allNext, allLab), stats);
    const map = el('canvas', { class: 's3-map', role: 'img', 'aria-label': 'Plan of the scene with the camera and the scored positions' });
    const sceneSeg = el('div', { class: 'seg' }), levelSeg = el('div', { class: 'levels' }), kindSeg = el('div', { class: 'seg' });
    const sceneBox = el('div', { class: 's3-scenes' }, el('span', { class: 'lab', text: 'Scene' }), sceneSeg), levelBox = el('div', {}, el('span', { class: 'lab', text: 'Level' }), levelSeg), kindBox = el('div', {}, el('span', { class: 'lab', text: 'Maps' }), kindSeg);
    /* the scene's source and terms, where the index gives them: under the viewer from the first picture on */
    const credit = el('p', { class: 'note s3-credit', hidden: '' });
    host.textContent = '';
    host.append(el('div', { class: 'controls' }, sceneBox, levelBox, kindBox), view,
      el('div', { class: 's3-under' }, el('div', { class: 'panel s3-mapbox' }, map), el('div', { class: 's3-ctl' }, bar, cap, why, legend, more)), credit);
    const only3d = [levelBox, kindBox, keysBtn, moreBtn, legend, more, pale];          // what a scene without 3D does not need

    /* ---- pickers ---- */
    const segOf = (box, items, cur, set) => { box.textContent = ''; items.forEach(([key, label, ok = true]) => box.append(el('button', { type: 'button', 'aria-pressed': String(key === cur), disabled: ok ? null : '', text: label, on: { click: () => set(key) } }))); };
    /* what the first view streams at the default detail, measured (apartment and supermarket, D3, nine models): about 0.6 of the
       models' bytes with the budgets of a desktop (455 and 369 MB), 0.36 with the small ones (296 MB); a mesh whole, a Gaussian
       scene 0.8. The way through the scored views adds to it (apartment: 610 of 733 MB after the five views of "Next view"). */
    const firstBytes = e => (e.bytes || 0) * (/\.rad$/.test(e.url || '') ? (e.method ? (small ? .36 : .6) : .8) : 1);
    function note() { const gi = gtInfo(), tot = shown().reduce((s, e) => s + firstBytes(e), 0) + (gi ? firstBytes(gi) : 0), P = PO.index, off = P && P.scenes[st.scene] && st.kind === P.kind && st.level !== P.level;
      if (!st.on && !starting && !goBtn.hidden) posterNote.textContent = 'Streams ' + Math.round(tot / 1e7) * 10 + ' MB or more.' + (off ? ' Picture: ' + P.level.toUpperCase() + '.' : ''); }
    function pickers() {
      sceneSeg.textContent = '';
      cfg.scenes.forEach(s => { const ok = cfg.levels.some(l => has(s.key, l.key)) || flatScene(s.key);
        sceneSeg.append(el('button', { type: 'button', 'aria-pressed': String(s.key === st.scene), disabled: ok ? null : '', title: ok ? null : 'no models of this scene on this page', text: cfg.sceneName(s.key),
          on: { click: () => choose(s.key, levelFor(s.key, st.level) || st.level) } })); });
      levelSeg.textContent = '';
      cfg.levels.forEach(l => levelSeg.append(el('button', { type: 'button', 'aria-pressed': String(l.key === st.level), disabled: has(st.scene, l.key) ? null : '', text: l.label, on: { click: () => choose(st.scene, l.key) } })));
      const kinds = [['common', 'Common backend', list().some(e => e.kind === 'common')], ['own', 'Own maps', list().some(e => e.kind !== 'common')]];
      if (!kinds.find(k => k[0] === st.kind)[2]) st.kind = (kinds.find(k => k[2]) || kinds[0])[0];
      segOf(kindSeg, kinds, st.kind, k => { st.kind = k; refresh(); });
      segOf(detailSeg, DETAIL, st.detail, k => { st.detail = k; st.factor = 1; pickers(); kick(); });
      chips.textContent = '';
      entries().forEach(e => { const m = meth(e.method);
        chips.append(el('button', { type: 'button', class: 's3-chip' + (m.ours ? ' ours' : ''), 'aria-pressed': String(!st.off.has(id(e))), on: { click: () => { st.off.has(id(e)) ? st.off.delete(id(e)) : st.off.add(id(e)); refresh(); } } }, el('i', { style: 'background:' + Th.ink(m) }), nameOf(e))); });
      note();
      const full = Object.keys(cells).filter(k => new Set(cells[k].filter(e => e.kind === 'common').map(e => e.method)).size >= M.length).map(k => cfg.sceneName(k.slice(0, k.lastIndexOf('_'))) + ' ' + k.slice(k.lastIndexOf('_') + 1).toUpperCase());
      const here = new Set(entries().map(e => e.method)), none = M.filter(m => !here.has(m.key)).map(m => m.label);
      /* which models are missing here (empty otherwise) */
      why.textContent = (none.length && st.kind === 'own' && here.size > 1 ? 'No own map: ' + none.join(', ') + '.' : '')
        + (none.length && here.size <= 1 ? 'This scene and level: only ' + [...here].map(k => meth(k).label).join(', ') + (full.length ? '. All ' + M.length + ' methods: ' + full.join(', ') + '.' : '.') : '');
      pale.lastChild.textContent = st.kind === 'own' ? 'pale: not in the map' : 'pale: never observed';
      const f = flat(), parts = (gtEntry() || {}).credit;
      only3d.forEach(n => { n.hidden = f || ((n === legend || n === more) && n.hidden); }); if (f) [keysBtn, moreBtn].forEach(b => b.setAttribute('aria-expanded', 'false'));
      poster.hidden = st.on || f; host.classList.toggle('idle', !st.on && !f); if (f) why.textContent = VIEWS_ONLY;
      const sec = host.closest('section'); if (sec) sec.classList.toggle('views-only', f);      // the legend of the models (page.html) goes with them
      if (f && st.engaged) engage(false); touchBtn.hidden = f || st.engaged || !coarse || !st.on; exitBtn.hidden = f || !st.engaged; coachSync();
      credit.textContent = ''; credit.hidden = !parts; (parts || []).forEach(([text, href]) => credit.append(href ? el('a', { href, target: '_blank', rel: 'noopener', text }) : text));
    }
    /* a new scene is fetched when the viewer is on screen: a choice made elsewhere on the page costs nothing until then */
    let stale = false;
    function apply() { if (!st.on) return; if (!visible) { stale = true; return; } stale = false; assign(); loadGt(); kick(6000); }
    function refresh() { pickers(); layout(); apply(); tourMake(); labels(); }
    function setCell(scene, level) {
      if (!scene || !level) return; st.scene = scene; st.level = level; st.view = null; anim = null; demoStop(); demo.done = false; demo.armed = 0; t0 = performance.now(); tour = []; tourAt = -1; data.order = null; data.cell = null; refresh();
      return Promise.all([cfg.views(scene).catch(() => null), cfg.views(scene + '_' + level).catch(() => null), cfg.plan(scene).catch(() => null)]).then(([v, c, p]) => {
        if (scene !== st.scene || level !== st.level) return;
        data.views = v; data.cell = c; data.plan = p && p.plan; data.pic = p; data.takeoff = p && p.takeoff; if (p) p.redraw(planCame);
        data.order = v ? v.cube.views.filter(q => q.dir < 4) : [];
        /* start where every flight starts: the scored position nearest to the take-off (every method has seen that place),
           looking the way most of the scene lies; without a take-off position, the view that looks farthest across the scene */
        const cx = data.order.reduce((a, q) => a + q.x, 0) / (data.order.length || 1), cy = data.order.reduce((a, q) => a + q.y, 0) / (data.order.length || 1);
        const ahead = q => (cx - q.x) * Math.cos(q.yaw * Math.PI / 180) + (cy - q.y) * Math.sin(q.yaw * Math.PI / 180);
        const off = q => data.takeoff ? Math.hypot(q.pos[0] - data.takeoff[0], q.pos[2] - data.takeoff[1]) : 0, nearest = data.order.reduce((d, q) => Math.min(d, off(q)), Infinity);
        data.home = data.order.reduce((best, q, k) => off(q) > nearest + .01 ? best : best < 0 || ahead(q) > ahead(data.order[best]) ? k : best, -1); if (data.home < 0) data.home = 0; data.at = data.home;
        tourMake(); stepView(0); minimap(); labels(); });
    }
    /* the plan's picture comes after the plan (and again with the other theme): the plan is drawn again, and the views of "Next view", which are chosen on it, unless the visitor is among them */
    function planCame() { if (tourAt < 0 && data.order) { tourMake(); labels(); } minimap(); }
    function choose(scene, level) { if (!scene || !level) return; setCell(scene, level); if (Sel) Sel.set({ scene, level }, 'recon'); }
    if (Sel && typeof Sel.on === 'function') Sel.on(now => { if (!now || now.source === 'recon') return; const s = now.scene || st.scene, lv = cfg.scenes.some(x => x.key === s) ? levelFor(s, now.level || st.level) : null;
      if (lv && (s !== st.scene || lv !== st.level)) setCell(s, lv); });

    /* ---- panes: the ground truth first, then one per model ---- */
    let rects = [], gtTile = null, gtImg = null;
    /* Every pane has the shape of the drone's camera image. The ground truth and the reference walk form a pair of their
       own; the other models stand in rows of at least four. Three arrangements, the one with the largest panes that
       fits the window's height wins: all in one row; the pair as a column beside the rows; the pair as a row above. */
    const isRef = e => e.method === REF;
    /* a scene without 3D: the four level pictures of a scored position side by side (two by two on a narrow window), turning right from pane to pane */
    function flatLayout() { const W = document.documentElement.clientWidth, maxH = innerHeight * .86, cols = W < 600 ? 2 : 4, rows = 4 / cols;
      view.style.marginLeft = '0px'; const r0 = view.getBoundingClientRect(); view.style.width = W + 'px'; view.style.marginLeft = (-r0.left) + 'px';
      const w = Math.floor(Math.min((W - GAP * (cols - 1)) / cols, (maxH - GAP * (rows - 1)) / rows)), x0 = Math.round((W - cols * w - GAP * (cols - 1)) / 2);
      view.style.height = (rows * w + GAP * (rows - 1)) + 'px'; rects = []; gtTile = gtImg = null; tiles.textContent = ''; tiles.classList.remove('tight'); banner.hidden = true;
      for (let k = 0; k < 4; k++) tiles.append(el('div', { class: 's3-tile gt', style: 'left:' + (x0 + (k % cols) * (w + GAP)) + 'px;top:' + (Math.floor(k / cols) * (w + GAP)) + 'px;width:' + w + 'px;height:' + w + 'px' },
        el('div', { class: 's3-gtimg', style: 'width:' + w + 'px;height:' + w + 'px' }), k ? null : el('div', { class: 's3-tag', style: '--c:var(--world)' }, el('span', { text: GT_TAG }))));
    }
    function layout() {
      canvas.hidden = flat(); if (flat()) return flatLayout();
      const es = panes(), refs = es.filter(isRef).length + 1, m = es.length - (refs - 1), W = document.documentElement.clientWidth, maxH = innerHeight * .86;
      view.style.marginLeft = '0px'; const r0 = view.getBoundingClientRect(); view.style.width = W + 'px'; view.style.marginLeft = (-r0.left) + 'px';   // the full width of the window
      const c = m <= 4 ? Math.max(1, m) : Math.max(4, Math.ceil(m / 2)), r = Math.max(1, Math.ceil(m / c));
      const cand = [{ kind: 'row', cols: refs + m, rows: 1 }];
      if (m > 0 && r >= refs) cand.push({ kind: 'side', cols: c + 1, rows: r });
      if (m > 0) cand.push({ kind: 'top', cols: Math.max(c, refs), rows: r + 1 });
      cand.forEach(q => { q.w = (W - GAP * (q.cols - 1)) / q.cols; q.h = q.w / ASPECT; q.H = q.rows * q.h + GAP * (q.rows - 1); });
      const fit = cand.filter(q => q.H <= maxH).sort((x, y) => y.w - x.w)[0], L = fit || cand.slice().sort((x, y) => x.H - y.H)[0];
      if (!fit) { L.h = (maxH - GAP * (L.rows - 1)) / L.rows; L.w = L.h * ASPECT; L.H = maxH; }                 // too tall even so: smaller panes, centred
      const w = Math.floor(L.w), h = Math.round(w / ASPECT), block = L.cols * w + GAP * (L.cols - 1), x0 = Math.max(0, Math.round((W - block) / 2)), H = L.rows * h + GAP * (L.rows - 1);
      view.style.height = H + 'px';
      const at = (col, row) => ({ x: x0 + col * (w + GAP), y: row * (h + GAP), w, h });
      let ri = 0, mi = 0;
      const place = isReference => { if (L.kind === 'row') return at(isReference ? ri++ : refs + mi++, 0);
        if (isReference) { const k = ri++; if (L.kind === 'side') { const cell = at(0, k); if (refs < L.rows) cell.y = Math.round((H - (refs * h + GAP * (refs - 1))) / 2) + k * (h + GAP); return cell; }
          const cell = at(0, 0); cell.x = Math.round((W - (refs * w + GAP * (refs - 1))) / 2) + k * (w + GAP); return cell; }
        const k = mi++; return L.kind === 'side' ? at(1 + k % c, Math.floor(k / c)) : at(k % c, 1 + Math.floor(k / c)); };
      rects = [place(true), ...es.map(e => place(isRef(e)))];
      tiles.textContent = '';
      rects.forEach((q, k) => { const e = k ? es[k - 1] : null, mm = e && meth(e.method);
        const tile = el('div', { class: 's3-tile' + (e ? (mm.ours ? ' ours' : '') + (e.missing ? ' none' : '') : ' gt'), style: 'left:' + q.x + 'px;top:' + q.y + 'px;width:' + q.w + 'px;height:' + q.h + 'px' },
          e ? null : el('div', { class: 's3-gtimg', style: 'width:' + q.h + 'px;height:' + q.h + 'px' }), e ? (e.missing ? el('p', { class: 's3-gtnote', text: 'Model not on this page.' }) : null) : el('p', { class: 's3-gtnote', text: 'Ground truth at scored views only.' }),
          e && e.missing ? null : el('div', { class: 's3-still' }),
          el('div', { class: 's3-tag', style: '--c:' + (mm ? Th.ink(mm) : 'var(--world)') }, el('span', { text: e ? (e.missing ? mm.label : nameOf(e)) : GT_TAG }), el('b', { title: 'PSNR against the ground truth at this scored view' })));
        if (!e) { gtTile = tile; gtImg = tile.firstChild; tile.append(el('button', { type: 'button', class: 'btn ghost s3-near', text: NEAREST, on: { click: nearest } })); }
        tile.dataset.dir = e ? (e.missing ? '' : dirOf(e)) : gtInfo() ? dirOf(gtInfo()) : ''; tile.append(el('p', { class: 's3-state', hidden: '' })); tiles.append(tile); });
      tiles.classList.toggle('tight', w < 170);                // panes too small for a sentence: the way back is a mark, a pane's state is said once for all
      if (G) G.w = 0; markGt(); paint();
    }
    function markGt() { if (!gtTile) return; gtTile.classList.toggle('live', !!(G && G.gt.ready)); gtTile.classList.toggle('wait', !!(G && G.gt.key && !G.gt.ready)); }          // wait: the scene is on its way

    /* ---- what a pane has: its model (asked for, there, or failed), the pieces that arrived, a still in the meantime ---- */
    const got = new Set();                                    // models and scenes of which a streamed piece has arrived
    const slotOf = e => (G ? G.slots.find(S => S.entry === e) : null) || null;
    /* a pane has something of its own to show: its scene is there; its model is, and a piece of it has arrived (or, where no piece is
       ever reported, a while has passed, unless the remote host is holding the model up) */
    const ready = e => { if (!G) return false; if (!e) return G.gt.ready; const S = slotOf(e), dir = dirOf(e); return !!S && S.state === 'ok' && (got.has(dir) || (performance.now() - S.t > 4000 && !(RM && RM.state(dir)))); };
    /* the models that have something to show, of those that can come: all of them, or (share) enough of them */
    const arrived = (share = 1) => { if (!G || stale) return false; const due = G.slots.filter(S => S.entry && S.state !== 'fail'); return due.filter(S => S.state === 'ok' && got.has(dirOf(S.entry))).length >= due.length * share; };
    /* what a pane waits for: its own files, or the remote host (remote.js). The host's limit holds every pane up, so it is said once,
       over the panes, and the panes say that they are loading; so is any state where the panes are too small for a sentence. */
    const banner = el('p', { class: 's3-state', hidden: '' }); view.append(banner);
    function paint() { const said = [], es = panes(); let held = false;
      [...tiles.children].forEach((tile, k) => { const p = tile.querySelector('.s3-state'); if (!p) return; const e = k ? es[k - 1] : null, r = RM && tile.dataset.dir ? RM.state(tile.dataset.dir) : null;
        let text = r && r.state !== 'limit' ? SAY[r.state] || '' : ''; if (r && r.state === 'limit') held = true;
        if (!text && st.on && G && !stale) { if (!e) { if (G.gt.key && !G.gt.ready) text = SAY.load + (G.gt.pct ? ' ' + G.gt.pct + ' %' : ''); } else if (!e.missing) { const S = slotOf(e); text = S && S.state === 'fail' ? SAY.gone : ready(e) ? '' : SAY.load; } }
        p.hidden = !text; p.textContent = text; p.classList.toggle('load', text.startsWith(SAY.load)); if (text) said.push(text); });
      const once = held ? SAY.limit : tiles.classList.contains('tight') ? said.find(t => !t.startsWith(SAY.load)) || said[0] || '' : '';
      banner.hidden = !once; banner.textContent = once; banner.classList.toggle('load', once.startsWith(SAY.load)); stills(); }
    if (RM) RM.on(ev => { if (ev && ev.piece) got.add(ev.dir); paint(); kick(2500); });
    /* the stills of the panes (assets/ui/s3): the index when the viewer comes near the window, a scene's sheet when it is the scene shown */
    const PO = { asked: false, index: null, pics: {} }; let near = false;
    function posters() { if (PO.asked) return; PO.asked = true; const s = el('script', { src: 'assets/ui/s3/index.js' });
      s.onload = () => { PO.index = window.ABPosters || null; note(); labels(); }; s.onerror = () => { /* a copy without stills: the entrance is the panes' names and the action */ }; document.head.append(s); }
    function posterOf() { const P = PO.index, p = near && P && P.scenes[st.scene]; if (!p) return null; let pic = PO.pics[p.image];
      if (!pic) { pic = PO.pics[p.image] = { ok: false }; const im = new Image(); im.onload = () => { pic.ok = true; labels(); }; im.src = p.image; }
      return pic.ok ? p : null; }
    /* a still stands in a pane while the camera is at the still's own view and the pane has nothing of its own yet: before
       loading (there for any level: the note says which level the picture is of), and after it until the pane's model has arrived */
    const share = (k, n) => (n > 1 ? k / (n - 1) * 100 : 0);
    function stills() { const P = PO.index, p = P && st.kind === P.kind ? posterOf() : null, es = panes(), at = !!p && st.view === p.view && (!st.on || st.level === P.level);
      [...tiles.children].forEach((tile, k) => { const s = tile.querySelector('.s3-still'); if (!s) return; const e = k ? es[k - 1] : null, n = at ? p.tiles.indexOf(e ? e.method : gtInfo() ? 'gt' : '') : -1, lost = !!e && st.on && (slotOf(e) || {}).state === 'fail', show = n >= 0 && !(st.on && ready(e)) && !lost;
        if (show && s.dataset.n !== p.image + n) { s.dataset.n = p.image + n; s.style.backgroundImage = 'url("' + p.image + '")'; s.style.backgroundSize = (P.cols * 100) + '% ' + (p.rows * 100) + '%'; s.style.backgroundPosition = share(n % P.cols, P.cols) + '% ' + share(Math.floor(n / P.cols), p.rows) + '%'; }
        tile.classList.toggle('still', show); }); }
    const spotOf = v => v.x + ',' + v.y;
    function sheet(node, i) { for (const s of data.views.cube.gt) { const k = s.order.indexOf(i); if (k < 0) continue; const c = k % s.cols, r = Math.floor(k / s.cols);
      node.style.backgroundImage = 'url("' + s.image + '")'; node.style.backgroundSize = (s.cols * 100) + '% ' + (s.rows * 100) + '%'; node.style.backgroundPosition = share(c, s.cols) + '% ' + share(r, s.rows) + '%'; } }
    function flatLabels() { const v = st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null; viewLab.textContent = '';
      if (!v || !data.order) { [...tiles.children].forEach(tile => tile.classList.remove('has')); return; }
      const spots = [...new Set(data.order.map(spotOf))], here = data.order.filter(q => spotOf(q) === spotOf(v)).sort((a, b) => a.yaw - b.yaw);
      viewLab.textContent = 'Position ' + (spots.indexOf(spotOf(v)) + 1) + ' / ' + spots.length;
      [...tiles.children].forEach((tile, k) => { tile.classList.toggle('has', !!here[k]); if (here[k]) sheet(tile.firstChild, here[k].i); }); }
    /* a method's PSNR at a scored view, and from the lowest to the highest of the panes shown: what "the methods differ" means here */
    const psnrOf = (e, v) => { const p = !e.missing && data.cell && data.cell.psnr[e.method] && data.cell.psnr[e.method][e.kind], x = p ? p[v.i] : null; return x == null || !Number.isFinite(Number(x)) ? null : Number(x); };
    const rangeAt = v => { const xs = shown().map(e => psnrOf(e, v)).filter(x => x != null); return xs.length > 1 ? [Math.min(...xs), Math.max(...xs)] : null; };
    function labels() { if (flat()) return flatLabels(); const es = panes(), v = st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null;
      /* before loading, a still of another level than the chosen one stands without numbers: they would not be its own */
      const P = PO.index, mute = !st.on && !!P && !!P.scenes[st.scene] && st.kind === P.kind && st.level !== P.level, k = v ? tour.findIndex(q => q.i === v.i) : -1, r = v && !mute ? rangeAt(v) : null;
      if (!anim) viewLab.textContent = v ? (k >= 0 ? (k + 1) + ' / ' + tour.length + ' where the methods differ most' : (data.order || []).indexOf(v) === data.home ? 'Start' : 'Scored view') + (r ? ' · PSNR ' + fmt(r[0]) + ' to ' + fmt(r[1]) + ' dB' : '') : st.on ? 'Free view' : '';
      allLab.textContent = v && data.order ? (data.order.indexOf(v) + 1) + ' / ' + data.order.length : '';
      [...tiles.children].forEach((tile, n) => { const b = tile.querySelector('.s3-tag b'); if (!n) { b.textContent = ''; return; } const e = es[n - 1], x = v && e && !mute ? psnrOf(e, v) : null; b.textContent = x != null ? fmt(x, 1) + ' dB' : ''; });
      if (gtTile) { gtTile.classList.toggle('has', !!v); markGt(); if (v) sheet(gtImg, st.view); }
      stills(); }

    /* ---- scored views: the camera is put on one, or glides to it ---- */
    let anim = null, zoom = null, tour = [], tourAt = -1;
    const evalFov = () => data.views.cube.camera.vfov_deg;
    const quatOf = v => { const r = v.rot; return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().set(r[0][0], r[0][1], r[0][2], 0, r[1][0], r[1][1], r[1][2], 0, r[2][0], r[2][1], r[2][2], 0, 0, 0, 0, 1)); };
    function jump(v) { if (!v) return; if (flat() || !G) { st.view = v.i; labels(); minimap(); return; }
      const e = new T.Euler().setFromQuaternion(quatOf(v), 'YXZ');
      G.camera.position.set(v.pos[0], v.pos[1], v.pos[2]); st.yaw = e.y; st.pitch = e.x; st.roll = e.z; st.view = v.i; st.fov = st.fovTo = evalFov(); labels(); kick(); }
    /* the way to a view as a short glide (position, direction and field of view together); a cut with reduced motion, or off screen */
    function go(v, ms = 700) { if (!v) return; if (flat() || !G || calm.matches || !visible) return jump(v);
      const c = G.camera.position, far = Math.hypot(v.pos[0] - c.x, v.pos[1] - c.y, v.pos[2] - c.z);
      anim = { v, t: 0, ms: Math.min(1500, ms + far * 110), p0: c.clone(), p1: new T.Vector3(v.pos[0], v.pos[1], v.pos[2]), q0: new T.Quaternion().setFromEuler(new T.Euler(st.pitch, st.yaw, st.roll, 'YXZ')), q1: quatOf(v), f0: st.fov, f1: evalFov() };
      if (st.view != null) { st.view = null; labels(); } kick(anim.ms + 600); }
    function stepView(d) { if (!data.order || !data.order.length) return;
      if (flat() && d) { const spots = [...new Set(data.order.map(spotOf))], k = (spots.indexOf(spotOf(data.order[data.at])) + d + spots.length) % spots.length; data.at = data.order.findIndex(v => spotOf(v) === spots[k]); }   // without 3D: from position to position
      else data.at = (data.at + d + data.order.length) % data.order.length;
      jump(data.order[data.at]); }
    /* how far a scored view sees: the free way on the plan picture from its position to the next wall (or the end of the plan),
       the mean of three rays across the picture, in m. The plan has four tones (floor, low and high furniture, walls); a
       pixel nearest to the wall tone stops a ray. Null while the plan picture is not there. */
    function sight() { const im = data.pic && data.pic.img, p = data.plan; if (!im || !p) return null;
      try { const c = document.createElement('canvas'), W = c.width = im.naturalWidth, H = c.height = im.naturalHeight, g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
        const px = g.getImageData(0, 0, W, H).data, tones = ['--plan-wall', '--plan-floor', '--plan-soft', '--plan-mid'].map(Th.rgb), b = p.bounds, s = W / (b[2] - b[0]);
        const wall = k => { if (px[k + 3] < 128) return true; const d = tones.map(t => Math.abs(px[k] - t[0]) + Math.abs(px[k + 1] - t[1]) + Math.abs(px[k + 2] - t[2])); return d[0] < Math.min(d[1], d[2], d[3]); };
        const ray = (v, a) => { let d = 0; for (; d < 15; d += .6 / s) { const x = Math.round((v.pos[0] + Math.cos(a) * d - b[0]) * s), y = Math.round((v.pos[2] + Math.sin(a) * d - b[1]) * s); if (x < 0 || y < 0 || x >= W || y >= H || wall((y * W + x) * 4)) break; } return d; };
        return v => [-.45, 0, .45].reduce((m, o) => m + ray(v, v.yaw * Math.PI / 180 + o), 0) / 3; } catch (err) { return null; } }
    /* the views worth a look: of the views that see at least as far as the middle one (not a wall at arm's length), those where
       the PSNR of the panes shown lies farthest apart, one per position, walked from the start to the nearest stop left each
       time. Without scores (a cell whose table did not load): positions spread over the scene. */
    function tourMake() { const order = data.order || [], home = order[data.home] || order[0], spots = new Set(), pick = []; tour = []; if (!order.length || flat()) return;
      const see = sight(), far0 = see ? order.map(see).sort((a, b) => a - b)[Math.floor(order.length / 2)] : 0, open = see ? order.filter(v => see(v) >= far0) : order;
      const wide = open.map(v => [v, rangeAt(v)]).filter(q => q[1]).sort((a, b) => (b[1][1] - b[1][0]) - (a[1][1] - a[1][0])).map(q => q[0]);
      for (const v of (wide.length ? wide : order.filter((v, k) => k % Math.max(1, Math.floor(order.length / STOPS)) === 0))) { if (spots.has(spotOf(v))) continue; spots.add(spotOf(v)); pick.push(v); if (pick.length === STOPS) break; }
      const far = (a, b) => Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2]); let at = home;
      while (pick.length) { pick.sort((a, b) => far(a, at) - far(b, at)); at = pick.shift(); tour.push(at); } }
    function tourStep(d) { if (flat()) return stepView(d); if (!tour.length || !st.on) return; take();
      const cur = st.view != null ? tour.findIndex(v => v.i === st.view) : -1, k = (((cur >= 0 ? cur + d : d > 0 ? tourAt + 1 : tourAt) % tour.length) + tour.length) % tour.length;
      tourAt = k; data.at = data.order.indexOf(tour[k]); go(tour[k]); }
    function goHome() { if (!data.order || !data.order.length) return; take(); tourAt = -1; data.at = data.home; go(data.order[data.at]); }
    /* back to the ground truth in one step: the scored view nearest to the camera, of its directions the one the camera turns to least */
    function nearest() { if (!G || !data.order || !data.order.length) return; take(); const c = G.camera.position, heading = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)) * 180 / Math.PI;
      const turn = v => Math.abs(((v.yaw - heading + 540) % 360) - 180), far = v => Math.hypot(v.pos[0] - c.x, v.pos[1] - c.y, v.pos[2] - c.z);
      const v = data.order.slice().sort((p, q) => far(p) - far(q) || turn(p) - turn(q))[0]; data.at = data.order.indexOf(v); go(v, 400); }
    function left() { if (st.view == null) return; st.view = null; st.roll = 0; st.fovTo = ROAM_FOV; labels(); }

    /* ---- the demonstration and the hint ---- */
    const demo = { on: false, done: false, armed: 0, t: 0, base: null }; let t0 = 0;
    const waits = () => st.on && !st.took && !demo.done && !calm.matches && !flat() && !!(data.order && data.order.length) && performance.now() - t0 < 120000;
    /* it starts on a scored view once every model has something to show (after 20 s: once half of them have), a moment later;
       it does not wait for the scene itself, which can be the largest file: its pane shows the recorded picture until then */
    function demoDue(now) { if (demo.on || anim || !waits() || stale || st.view == null) return false;
      if (!demo.armed) { if (arrived(now - t0 > 20000 ? .5 : 1)) demo.armed = now + 1200; return false; } return now >= demo.armed; }
    function demoStart() { const c = G.camera.position; demo.on = true; demo.t = 0; demo.base = { x: c.x, y: c.y, z: c.z, yaw: st.yaw, v: data.views.cube.views.find(q => q.i === st.view) }; coachSync(); }
    function demoStop(finished) { if (finished) demo.done = true; if (!demo.on) return; demo.on = false; coachSync(); }
    /* the visitor's first input on the viewer: the demonstration and any glide end where the camera is, and do not come back */
    function take() { const moving = demo.on || !!anim; anim = null; demoStop(); if (moving && st.view == null) { st.fovTo = ROAM_FOV; labels(); }
      if (!st.took) { st.took = true; setTimeout(() => HINTS.forEach(h => taught(h[0])), 20000); } }          // a hint not followed leaves too, after a while
    const done = new Set();
    function taught(k) { if (done.has(k)) return; done.add(k); const n = coach.querySelector('[data-k="' + k + '"]'); n.classList.add('done'); setTimeout(() => { n.hidden = true; coachSync(); }, 600); }
    function coachSync() { const bare = coarse && !st.engaged, open = [...coach.querySelectorAll('.s3-tip')].some(n => !n.hidden);          // a finger first takes hold of the viewer: its gestures are shown then
      demoTag.hidden = !demo.on; view.classList.toggle('demo', demo.on); coach.classList.toggle('bare', bare); coach.hidden = !st.on || flat() || !(demo.on || (open && !bare)); }

    /* ---- the viewer ---- */
    let raf = 0, until = 0, lastT = 0, ema = 16, frames = 0, visible = false, mostly = false, starting = false; const keys = new Set(), pts = new Map();
    function kick(ms = 4000) { until = Math.max(until, performance.now() + ms); if (!raf && visible && st.on && G) raf = requestAnimationFrame(tick); }
    /* preBlurAmount 0.3, blurAmount 0: the models were trained with the classic 0.3 px dilation and no opacity compensation;
       Spark's default (compensated) draws their small Gaussians too thin (measured at a scored view: 23.5 against 27.8 dB to the ground truth) */
    function makeSlot() { const scene = new T.Scene(), spark = new G.SPARK.SparkRenderer({ renderer: G.renderer, lodSplatCount: 1000000, maxPagedSplats: PAGES * 65536, preBlurAmount: 0.3, blurAmount: 0 }); scene.add(spark); return { scene, spark, mesh: null, entry: null, state: null, t: 0 }; }
    /* a slot keeps its renderer for good (a streamed model stays bound to the renderer that first drew it); models come and go */
    function assign() { if (!G) return; const es = shown();
      for (let k = 0; k < Math.max(es.length, G.slots.length); k++) { const e = es[k] || null; let S = G.slots[k]; if (!S) { if (!e) continue; S = G.slots[k] = makeSlot(); }
        if (S.entry === e) continue; if (S.mesh) { S.scene.remove(S.mesh); if (S.mesh.dispose) S.mesh.dispose(); S.mesh = null; }
        S.entry = e; S.state = e ? 'load' : null; if (!e) continue; const mesh = S.mesh = new G.SPARK.SplatMesh({ url: src(e.url), paged: true }); S.scene.add(mesh);
        mesh.initialized.then(() => { if (S.mesh !== mesh) return; S.state = 'ok'; S.t = performance.now(); setTimeout(paint, 4100); paint(); kick(6000); },
          err => { console.warn(err); if (S.mesh !== mesh) return; S.state = 'fail'; paint(); }); }
      paint(); }
    /* the scene itself in the first pane: a mesh is drawn unlit (base colour only, as the simulator draws its stages), a Gaussian scene like the models */
    function loadGt() { if (!G) return; const info = gtInfo(), key = info ? st.scene : null, g = G.gt; if (g.key === key) return;
      if (g.node) { g.scene.remove(g.node); if (g.node.isGroup) g.node.traverse(o => { if (o.geometry) o.geometry.dispose(); [].concat(o.material || []).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }); else if (g.node.dispose) g.node.dispose(); g.node = null; }
      g.key = key; g.ready = false; g.pct = 0; markGt(); paint(); if (!info) return;
      const done = () => { if (g.key !== key) return; g.ready = true; markGt(); paint(); kick(6000); };
      const lost = err => { console.warn(err); if (g.key !== key) return; g.failed = key; loadGt(); layout(); labels(); };          // the scene did not come: the pane is left to the scored views
      if (info.kind === 'splat') { if (!g.spark) { g.spark = new G.SPARK.SparkRenderer({ renderer: G.renderer, lodSplatCount: 1000000, maxPagedSplats: PAGES * 65536 }); g.scene.add(g.spark); }
        const sd = ((cfg.gt || {}).draw || {}).splat || {}; g.spark.preBlurAmount = sd.preBlurAmount == null ? 0 : sd.preBlurAmount; g.spark.blurAmount = sd.blurAmount == null ? 0.3 : sd.blurAmount;   // the reference scenes were checked against the simulator's pictures with these
        g.node = new G.SPARK.SplatMesh({ url: src(info.url), paged: true }); g.scene.add(g.node); g.node.initialized.then(done, lost); return; }
      const part = ev => { const pct = ev && ev.total ? Math.min(99, Math.round(100 * ev.loaded / ev.total)) : 0; if (g.key === key && pct !== g.pct) { g.pct = pct; paint(); } };
      loadGltf().then(({ GLTFLoader }) => new GLTFLoader().load(src(info.url), gltf => { if (g.key !== key) return; const group = new T.Group();
        if (info.matrix) { group.matrix.set(...info.matrix); group.matrixAutoUpdate = false; }
        /* the simulator multiplies the base colour factor into the texture values as they are: the factor goes in as an sRGB-space colour */
        const unlit = m => new T.MeshBasicMaterial({ map: m.map || null, color: new T.Color().setRGB(m.color.r, m.color.g, m.color.b, T.SRGBColorSpace), vertexColors: m.vertexColors, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest });
        gltf.scene.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(unlit) : unlit(o.material); });
        group.add(gltf.scene); g.scene.add(group); g.node = group; done(); }, part, lost), lost); }
    async function start() {
      if (flat() || st.on || starting) return; starting = true; if (RM) RM.install();
      goBtn.disabled = true; goBtn.textContent = SAY.load; posterNote.textContent = '';
      try {
        const { THREE, SPARK } = await loadLibs(); T = THREE;
        const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1 : 1.5));
        const camera = new THREE.PerspectiveCamera(ROAM_FOV, 1, 0.03, 300); camera.rotation.order = 'YXZ';
        G = { renderer, camera, SPARK, w: 0, h: 0, slots: [], gt: { scene: new THREE.Scene(), spark: null, node: null, key: null, ready: false, pct: 0 }, tint: {} };
      } catch (err) { starting = false; goBtn.hidden = true; posterNote.textContent = NO_GL; console.warn(err); return; }
      st.on = true; starting = false; t0 = performance.now(); demo.armed = 0;
      if (data.order && data.order.length) jump(data.order[data.at]); else { const s = (scenesInfo[st.scene] || {}).start; if (s) { G.camera.position.set(...s.pos); const d = [s.look[0] - s.pos[0], s.look[2] - s.pos[2]]; st.yaw = Math.atan2(-d[0], -d[1]); } }
      refresh(); view.focus({ preventScroll: true });
      /* a piece that arrives: its pane has something to show, and is drawn */
      try { new PerformanceObserver(l => { let hit = false; l.getEntries().forEach(en => { const m = /((?:splats\/[^/]+\/[^/]+)|(?:gt\/[^/]+))\/[^/]+\.radc?(?:[?#].*)?$/.exec(en.name); if (!m) return; hit = true; if (/\.radc(?:[?#].*)?$/.test(en.name)) got.add(m[1]); }); if (hit) { paint(); kick(2500); } }).observe({ type: 'resource', buffered: false }); } catch (err) { /* pieces that arrive late are drawn by the heartbeat */ }
      kick(8000);
    }
    function step(dt) { let moved = false; const cam = G.camera;
      if (anim) { const a = anim; a.t += dt * 1000; const u = Math.min(1, a.t / a.ms), s = u * u * (3 - 2 * u), e = new T.Euler().setFromQuaternion(new T.Quaternion().slerpQuaternions(a.q0, a.q1, s), 'YXZ');
        cam.position.lerpVectors(a.p0, a.p1, s); st.yaw = e.y; st.pitch = e.x; st.roll = e.z; st.fov = st.fovTo = a.f0 + (a.f1 - a.f0) * s; moved = true; if (u >= 1) { anim = null; jump(a.v); } }
      /* the demonstration: a sway about the view it started on (to the side and turning the other way, as around a point ahead), then a rest on the view itself */
      else if (demo.on) { const b = demo.base, c = demo.t % (SWAY + REST), n = Math.floor(demo.t / (SWAY + REST)); demo.t += dt; moved = true;
        if (n >= ROUNDS) demoStop(true);
        else if (c < SWAY) { const u = c / SWAY, s = Math.sin(2 * Math.PI * u * u * (3 - 2 * u)); if (st.view != null) { st.view = null; labels(); }
          st.yaw = b.yaw + s * TURN; cam.position.set(b.x + Math.cos(b.yaw) * s * TRUCK, b.y, b.z - Math.sin(b.yaw) * s * TRUCK); }
        else if (st.view == null) jump(b.v); }
      if (keys.size) { const sp = WALK * (keys.has('shift') ? 3 : 1) * dt, f = [-Math.sin(st.yaw), -Math.cos(st.yaw)], r = [Math.cos(st.yaw), -Math.sin(st.yaw)];
        const a = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0), b = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0), u = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
        if (a || b || u) { cam.position.x += (f[0] * a + r[0] * b) * sp; cam.position.z += (f[1] * a + r[1] * b) * sp; cam.position.y += u * sp; moved = true; left(); } }
      /* the field of view changes softly (off a scored view: from the evaluation camera's to the drone camera's) */
      if (st.fov !== st.fovTo) { if (!zoom || zoom.to !== st.fovTo) zoom = { from: st.fov, to: st.fovTo, t: 0 }; zoom.t += dt; const u = Math.min(1, zoom.t / .9); st.fov = u >= 1 ? zoom.to : zoom.from + (zoom.to - zoom.from) * u * u * (3 - 2 * u); moved = true; } else zoom = null;
      const bnd = (scenesInfo[st.scene] || {}).bounds; if (bnd) for (let k = 0; k < 3; k++) { const key = 'xyz'[k]; cam.position[key] = Math.max(bnd[0][k] - 1.5, Math.min(bnd[1][k] + 1.5, cam.position[key])); }
      return moved; }
    const tint = name => G.tint[name] || (G.tint[name] = new T.Color(Th.css(name)));        // a token as a clear colour; looked up again after a change of theme
    const perPane = () => { const n = Math.max(1, shown().length + ((gtInfo() || {}).kind === 'splat' ? 1 : 0)); return Math.min(PER_PANE * 1.5, Math.min(PER_PANE, TOTAL / n) * DETAIL.find(d => d[0] === st.detail)[2]); };
    function draw() { const W = view.clientWidth, H = view.clientHeight, cam = G.camera, R = G.renderer; if (!W || !H || rects.length < 2) return;
      if (G.w !== W || G.h !== H) { R.setSize(W, H, false); G.w = W; G.h = H; }
      const r0 = rects[0]; cam.aspect = r0.w / r0.h; cam.fov = st.fov; cam.rotation.set(st.pitch, st.yaw, st.roll); cam.updateProjectionMatrix();
      R.setScissorTest(false); R.setViewport(0, 0, W, H); R.setClearColor(tint('--bg'), 1); R.clear(); R.setClearColor(tint('--s3-unseen'), 1); R.setScissorTest(true);
      const scale = perPane() * st.factor / 1000000;
      if (G.gt.ready && G.gt.node) { const r = rects[0]; if (G.gt.spark) G.gt.spark.lodSplatScale = scale; R.setViewport(r.x, H - r.y - r.h, r.w, r.h); R.setScissor(r.x, H - r.y - r.h, r.w, r.h);
        R.setClearColor(tint('--gt-void'), 1); R.render(G.gt.scene, cam); R.setClearColor(tint('--s3-unseen'), 1); }                 // the simulator clears to black: holes of the scene are black in its pictures too
      let slot = 0; panes().forEach((e, k) => { if (e.missing) return; const S = G.slots[slot++], r = rects[k + 1]; if (!S || !r) return; S.spark.lodSplatScale = scale;
        R.setViewport(r.x, H - r.y - r.h, r.w, r.h); R.setScissor(r.x, H - r.y - r.h, r.w, r.h); R.render(S.scene, cam); });
      R.setScissorTest(false); minimap(); }
    function tick(now) { raf = 0; const dt = lastT ? Math.min(.1, (now - lastT) / 1000) : .016; if (lastT) ema = ema * .9 + (now - lastT) * .1; lastT = now;
      if (demoDue(now)) demoStart();
      if (step(dt)) until = Math.max(until, now + 4000); draw();
      if (++frames % 20 === 0 && document.visibilityState === 'visible') {            // keep the frame rate: lower the budget when frames get long, raise it again when there is room
        if (ema > 42 && st.factor > .2) st.factor *= .85; else if (ema < 22 && st.factor < 1) st.factor = Math.min(1, st.factor * 1.1);
        const n = shown().length; stats.textContent = Math.round(1000 / ema) + ' fps · ' + n + (n === 1 ? ' model' : ' models') + ' · ' + (perPane() * st.factor / 1e6).toFixed(2) + ' M Gaussians each'; }
      if (visible && (st.steady || now < until || waits())) raf = requestAnimationFrame(tick); else lastT = 0; }
    setInterval(() => { if (visible && st.on && G && !raf) draw(); }, 900);          // at rest: one frame now and then, for pieces that arrive late
    new IntersectionObserver(es => { const en = es[es.length - 1]; visible = en.isIntersecting; mostly = en.intersectionRatio >= .5; if (!visible) return; if (stale) { apply(); labels(); } kick(1500); }, { threshold: [.02, .5] }).observe(view);
    new IntersectionObserver((es, io) => { if (!es.some(en => en.isIntersecting)) return; io.disconnect(); near = true; posters(); labels(); }, { rootMargin: '900px 0px' }).observe(view);
    addEventListener('resize', () => { layout(); labels(); kick(500); minimap(); });
    Th.on(() => { if (G) G.tint = {}; minimap(); kick(600); });

    /* ---- one way to move. A finger takes hold of the scene (the picture follows it); a mouse turns the camera (the view goes where the drag goes). ---- */
    function look(dx, dy, hold) { const k = .0042 * st.fov / ROAM_FOV * (hold ? 1 : -1); st.yaw += dx * k; st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch + dy * k)); left(); kick(); }
    function slide(right, up, fwd) { if (!G) return; const cam = G.camera, cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
      cam.position.x += cy * right + -sy * cp * fwd; cam.position.y += up + sp * fwd; cam.position.z += -sy * right + -cy * cp * fwd; left(); kick(); }
    function engage(on) { if (on) take(); st.engaged = on; view.classList.toggle('engaged', on); touchBtn.hidden = on || !coarse || !st.on; exitBtn.hidden = !on; coachSync(); }
    view.addEventListener('pointerdown', e => { if (!st.on || flat() || e.target.closest('button')) return; if (e.pointerType === 'touch' && !st.engaged) return;
      take(); view.focus({ preventScroll: true }); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button, far: 0 }); view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y, hold = e.pointerType === 'touch', s = hold ? 1 : -1;
      if (pts.size === 1) { if (p.b === 2 || e.shiftKey) { slide(-dx * .006 * s, dy * .006 * s, 0); taught('move'); } else { look(dx, dy, hold); if ((p.far += Math.abs(dx) + Math.abs(dy)) > 24) taught('look'); } }
      else { const o = [...pts.entries()].find(([pid]) => pid !== e.pointerId)[1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y); slide(-dx * .004, dy * .004, (d1 - d0) * .012); taught('move'); }
      p.x = e.clientX; p.y = e.clientY; });
    ['pointerup', 'pointercancel'].forEach(n => view.addEventListener(n, e => pts.delete(e.pointerId)));
    view.addEventListener('contextmenu', e => e.preventDefault());
    view.addEventListener('wheel', e => { if (!st.on || flat() || document.activeElement !== view) return; e.preventDefault(); take(); taught('move'); slide(0, 0, -Math.sign(e.deltaY) * Math.min(.6, Math.abs(e.deltaY) * .0035)); }, { passive: false });
    /* the keys: W A S D, Q and E move as soon as the viewer fills most of the window and the focus is nowhere else on the page (the hint
       says so before the visitor has clicked anything, and a click on one of the viewer's buttons does not take the keys away); the
       arrow keys, which scroll the page, only once the viewer itself has the focus */
    const LETTERS = ['w', 'a', 's', 'd', 'q', 'e'], ARROW_KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright'];
    addEventListener('keydown', e => { if (!st.on || flat() || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(), a = document.activeElement, own = a === view, free = own || (mostly && (!a || a === document.body || host.contains(a)));
      if (k === 'escape') { if (own || st.engaged) { view.blur(); engage(false); } return; }
      if (k === 'shift') { if (free) keys.add(k); return; }
      if (!(free && LETTERS.includes(k)) && !(own && ARROW_KEYS.includes(k))) return;
      e.preventDefault(); take(); taught('move'); keys.add(k); kick(); });
    addEventListener('keyup', e => keys.delete(e.key.toLowerCase())); addEventListener('blur', () => keys.clear()); view.addEventListener('blur', () => keys.clear());

    /* ---- the plan: where the camera is, where the scored positions are, which of them "Next view" visits ---- */
    let hits = [];
    function minimap() { const p = data.plan; if (!p) return; const b = p.bounds, box = map.parentNode, cs = getComputedStyle(box), r = Math.min(2, devicePixelRatio || 1);
      let w = Math.max(80, box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)); const asp = (b[3] - b[1]) / (b[2] - b[0]); if (w * asp > 280) w = Math.round(280 / asp); const h = Math.round(w * asp);
      if (map.width !== Math.round(w * r) || map.height !== Math.round(h * r)) { map.width = Math.round(w * r); map.height = Math.round(h * r); map.style.width = w + 'px'; map.style.height = h + 'px'; }
      const g = map.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); const s = w / (b[2] - b[0]), px = x => (x - b[0]) * s, py = z => (z - b[1]) * s;
      const pic = data.pic && data.pic.img, ink = Th.css('--ink'), halo = Th.css('--plan-floor'); if (pic) g.drawImage(pic, 0, 0, w, h);
      hits = []; const seen = new Set(), stops = new Set(tour.map(spotOf));
      (data.order || []).forEach(v => { const key = spotOf(v); if (seen.has(key)) return; seen.add(key); const x = px(v.pos[0]), y = py(v.pos[2]);
        g.fillStyle = halo; g.beginPath(); g.arc(x, y, 4.5, 0, 6.2832); g.fill(); g.fillStyle = Th.css('--bench'); g.beginPath(); g.arc(x, y, 3, 0, 6.2832); g.fill();
        if (stops.has(key)) { g.strokeStyle = Th.css('--bench'); g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 7, 0, 6.2832); g.stroke(); } hits.push({ x, y, key }); });
      if (data.takeoff) { const x = px(data.takeoff[0]), y = py(data.takeoff[1]); g.strokeStyle = Th.css('--raum'); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 8, 0, 6.2832); g.stroke(); g.fillStyle = ink; g.font = '11px IBM Plex Sans, sans-serif'; g.fillText('takeoff', Math.min(w - 44, x + 11), Math.max(11, y + 4)); }
      if (G && st.on && rects.length) { const c = G.camera.position, x = px(c.x), y = py(c.z), a = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)), half = Math.atan(Math.tan(st.fov * Math.PI / 360) * (rects[0].w / Math.max(1, rects[0].h)));
        g.fillStyle = ink; g.globalAlpha = .16; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 34, a - half, a + half); g.closePath(); g.fill(); g.globalAlpha = 1;
        g.fillStyle = halo; g.beginPath(); g.arc(x, y, 6.5, 0, 6.2832); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(x, y, 4.5, 0, 6.2832); g.fill(); }
      const at = flat() && st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null;          // without 3D: the position whose pictures are shown
      if (at) { const x = px(at.pos[0]), y = py(at.pos[2]); g.fillStyle = halo; g.beginPath(); g.arc(x, y, 7.5, 0, 6.2832); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(x, y, 5.5, 0, 6.2832); g.fill(); } }
    /* a click on a scored position: the view there that the camera turns to least; on the position the camera stands on, the next direction round */
    map.addEventListener('click', e => { if (!st.on && !flat()) { start(); return; } const r = map.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const best = hits.map(h => [Math.hypot(h.x - x, h.y - y), h]).sort((a, b) => a[0] - b[0])[0]; if (!best || best[0] > 24 || !data.order) return; take();
      const heading = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)) * 180 / Math.PI, at = data.order.filter(v => spotOf(v) === best[1].key).sort((p, q) => p.yaw - q.yaw), cur = at.findIndex(v => v.i === st.view);
      const turn = v => Math.abs(((v.yaw - heading + 540) % 360) - 180), v = cur >= 0 && !flat() ? at[(cur + 1) % at.length] : at.slice().sort((p, q) => turn(p) - turn(q))[0]; data.at = data.order.indexOf(v); go(v); });

    setCell(st.scene, st.level);
    return { start, show: setCell, state: st, debug: () => ({ on: st.on, factor: st.factor, ema, frames, view: st.view, panes: shown().length, each: Math.round(perPane() * st.factor), rects: rects.length, yaw: st.yaw, pitch: st.pitch, fov: st.fov,
      pos: G ? G.camera.position.toArray() : null, demo: demo.on, demoDone: demo.done, took: st.took, gliding: !!anim, settled: arrived() && (!G.gt.key || G.gt.ready), home: data.order && data.order[data.home] ? data.order[data.home].i : null, tour: tour.map(v => v.i),
      stills: tiles.querySelectorAll('.s3-tile.still').length, loading: [...tiles.querySelectorAll('.s3-state')].filter(p => !p.hidden).map(p => p.textContent) }) };
  }
  let live = null;                                            // the viewer of this page, for posters.js and for tests
  return { mount: (host, cfg) => (live = mount(host, cfg)), get live() { return live; } };
})();
