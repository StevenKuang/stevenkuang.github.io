/* Navigable reconstructions. The models of a scene stand side by side in rows across the full width of the window,
   every one drawn with the SAME camera, and one way to move drives them all. The models are streamed level-of-detail
   copies (assets/splats, index in window.ABSplats); each pane draws within a budget of Gaussians that is a share of
   one total and follows the frame rate. Every pane has the aspect ratio of the drone's camera image. Nothing is loaded or drawn until the visitor asks for it, and nothing is
   drawn while the viewer is off screen. Libraries: three.js and Spark, from assets/vendor (loaded on demand). One
   canvas, one WebGL context; each pane has its own scene and Spark renderer (Spark sorts one set of Gaussians per
   renderer). The scored views (assets/views) are places to jump to: there the camera is the evaluation camera and
   the picture of the ground truth of that view is at hand. The first pane is the ground truth: the scene itself (its mesh,
   or its Gaussian scene; assets/gt, index in window.ABGroundTruth) drawn with the same camera, or, where the page does
   not carry the scene, the recorded picture at scored views. Colours (the ground between the panes, what a model
   never observed, the marks of the plan) are tokens of page.css, read through ABTheme when a frame is drawn. What a
   model never observed stays pale in the dark theme too: it is part of the picture, and the legend names it. */
window.ABScene3D = (function () {
  'use strict';
  const Th = window.ABTheme;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else n.setAttribute(k, v); }
    for (const kid of kids.flat()) if (kid != null) n.append(kid); return n; };
  const abs = p => new URL(p, document.baseURI).href;
  /* the models and scenes themselves may live on another host (remote.js): there a pane can wait for the host, or miss its files */
  const RM = window.ABRemote && window.ABRemote.active ? window.ABRemote : null, src = p => (RM ? RM.url(p) : abs(p));
  const SAY = { limit: 'Download limit reached. Loading resumes by itself.', down: 'No answer from the file host. Retrying.', gone: 'This model did not load.' };
  const NEAREST = 'Nearest scored view', VIEWS_ONLY = 'Scored views only for this scene.', GT_TAG = 'Ground truth';
  let libs = null;
  const loadLibs = () => libs || (libs = Promise.all([import(abs('assets/vendor/three.module.min.js')), import(abs('assets/vendor/spark.module.min.js'))]).then(([THREE, SPARK]) => ({ THREE, SPARK })));
  const loadGltf = () => import(abs('assets/vendor/GLTFLoader.js'));
  const coarse = matchMedia('(pointer: coarse)').matches, small = coarse || (navigator.deviceMemory && navigator.deviceMemory <= 4);
  const TOTAL = small ? 900000 : 3000000, PER_PANE = small ? 450000 : 1100000;      // Gaussians drawn: all panes together, and at most per pane
  const PAGES = small ? 32 : 72;                                                    // streamed pieces (65 536 Gaussians each) a pane keeps on the GPU
  const DETAIL = [['low', 'low', .5], ['medium', 'medium', 1], ['high', 'high', 2]];
  const WALK = 1.6, GAP = 3;
  const fmt = (v, d = 1) => v == null || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(d);

  function mount(host, cfg) {
    const cells = (cfg.index || {}).cells || {}, scenesInfo = (cfg.index || {}).scenes || {}, M = cfg.methods;
    /* the drone's camera: the panes take its aspect ratio, and the free view its field of view */
    const cam0 = cfg.camera || { width: 640, height: 480, hfov_deg: 75.178 }, ASPECT = cam0.width / cam0.height, ROAM_FOV = 2 * Math.atan(Math.tan(cam0.hfov_deg * Math.PI / 360) / ASPECT) * 180 / Math.PI, REF = cfg.reference || 'random-walk';
    const meth = k => M.find(m => m.key === k) || { key: k, label: k, color: 'var(--think)' };
    const has = (s, l) => (cells[s + '_' + l] || []).length > 0;
    const st = { scene: cfg.scene, level: cfg.level, kind: 'common', off: new Set(), detail: 'medium', steady: false, on: false, engaged: false, view: null, yaw: 0, pitch: 0, roll: 0, fov: ROAM_FOV, fovTo: ROAM_FOV, factor: 1 };
    if (!has(st.scene, st.level)) { const first = Object.keys(cells).find(k => cells[k].length); if (first) { st.level = first.slice(first.lastIndexOf('_') + 1); st.scene = first.slice(0, first.lastIndexOf('_')); } }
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
    /* the ground truth of a scene: its entry in the index with the scene's file; an entry without a file (or none) leaves
       the first pane to the recorded pictures of the scored views. A scene marked views_only that has no model either
       is shown without any 3D: the pictures of the four level directions at a scored position, chosen on the plan. */
    const gtEntry = (s = st.scene) => ((cfg.gt || {}).scenes || {})[s] || null;
    const gtInfo = () => { const g = gtEntry(); return g && g.url && !(G && G.gt.failed === st.scene) ? g : null; };
    const flatScene = s => !!(gtEntry(s) || {}).views_only && !cfg.levels.some(l => has(s, l.key)), flat = () => flatScene(st.scene);
    const dirOf = e => String(e.url || '').replace(/^assets\//, '').replace(/\/[^/]*$/, '');

    /* ---- elements ---- */
    const canvas = el('canvas', { class: 's3-canvas' }), tiles = el('div', { class: 's3-tiles' }), hud = el('div', { class: 's3-hud' });
    const posterNote = el('p', { class: 's3-poster-note' }), posterBtn = el('button', { type: 'button', class: 'btn', text: 'Load the 3D scenes', on: { click: () => start() } });
    const poster = el('div', { class: 's3-poster' }, posterBtn, posterNote);
    const touchBtn = el('button', { type: 'button', class: 'btn s3-touch', hidden: '', text: 'Tap to explore', on: { click: () => engage(true) } });
    const exitBtn = el('button', { type: 'button', class: 's3-exit', hidden: '', text: 'Done', on: { click: () => engage(false) } });
    const view = el('div', { class: 's3-view', tabindex: 0, role: 'application', 'aria-label': 'Navigable 3D reconstructions, all drawn with one camera. Drag to look around; W A S D or the arrow keys to move; Q and E to move down and up.' }, canvas, tiles, hud, touchBtn, exitBtn, poster);
    const prevBtn = el('button', { type: 'button', class: 'btn ghost', text: '←', title: 'Previous scored view', 'aria-label': 'Previous scored view', on: { click: () => stepView(-1) } });
    const nextBtn = el('button', { type: 'button', class: 'btn ghost', text: '→', title: 'Next scored view', 'aria-label': 'Next scored view', on: { click: () => stepView(1) } });
    const resetBtn = el('button', { type: 'button', class: 'btn ghost', text: 'Reset', on: { click: () => { data.at = data.home || 0; stepView(0); } } });
    const viewLab = el('span', { class: 's3-viewlab' });
    const steady = el('label', { class: 's3-steady' }, el('input', { type: 'checkbox', on: { change: e => { st.steady = e.target.checked; kick(); } } }), 'draw continuously');
    const bar = el('div', { class: 's3-bar' }, el('span', { class: 'lab', text: 'Scored view' }), prevBtn, nextBtn, resetBtn, viewLab, steady);
    const hint = el('p', { class: 'note s3-hint' }), why = el('p', { class: 's3-why' });
    const map = el('canvas', { class: 's3-map', role: 'img', 'aria-label': 'Plan of the scene with the camera and the scored positions' });
    const chips = el('div', { class: 's3-chips' });
    const sceneSeg = el('div', { class: 'seg' }), levelSeg = el('div', { class: 'levels' }), kindSeg = el('div', { class: 'seg' }), detailSeg = el('div', { class: 'seg' });
    host.textContent = '';
    host.append(el('div', { class: 'controls' }, el('div', {}, el('span', { class: 'lab', text: 'Scene' }), sceneSeg), el('div', {}, el('span', { class: 'lab', text: 'Level' }), levelSeg)),
      el('div', { class: 'controls' }, el('div', {}, el('span', { class: 'lab', text: 'Show' }), kindSeg), el('div', {}, el('span', { class: 'lab', text: 'Detail' }), detailSeg)),
      view,
      el('div', { class: 's3-under' }, el('div', { class: 'panel s3-mapbox' }, map), el('div', { class: 's3-ctl' }, why, bar, el('span', { class: 'lab', text: 'Methods' }), chips, hint)));
    /* the scene's source and terms, where the index gives them; what a scene without 3D does not need */
    const credit = el('p', { class: 'note s3-credit', hidden: '' }); hint.after(credit);
    const only3d = [levelSeg.parentNode, kindSeg.parentNode.parentNode, chips.previousElementSibling, chips, hint, steady];

    /* ---- pickers ---- */
    const segOf = (box, items, cur, set) => { box.textContent = ''; items.forEach(([key, label, ok = true]) => box.append(el('button', { type: 'button', 'aria-pressed': String(key === cur), disabled: ok ? null : '', text: label, on: { click: () => set(key) } }))); };
    function pickers() {
      sceneSeg.textContent = '';
      cfg.scenes.forEach(s => { const ok = cfg.levels.some(l => has(s.key, l.key)) || flatScene(s.key);
        sceneSeg.append(el('button', { type: 'button', 'aria-pressed': String(s.key === st.scene), disabled: ok ? null : '', title: ok ? null : 'no models of this scene on this page', text: cfg.sceneName(s.key),
          on: { click: () => { const lv = has(s.key, st.level) ? st.level : (cfg.levels.slice().reverse().find(l => has(s.key, l.key)) || {}).key; setCell(s.key, lv || st.level); } } })); });
      levelSeg.textContent = '';
      cfg.levels.forEach(l => levelSeg.append(el('button', { type: 'button', 'aria-pressed': String(l.key === st.level), disabled: has(st.scene, l.key) ? null : '', text: l.label, on: { click: () => setCell(st.scene, l.key) } })));
      const kinds = [['common', 'Common backend', list().some(e => e.kind === 'common')], ['own', 'Own maps', list().some(e => e.kind !== 'common')]];
      if (!kinds.find(k => k[0] === st.kind)[2]) st.kind = (kinds.find(k => k[2]) || kinds[0])[0];
      segOf(kindSeg, kinds, st.kind, k => { st.kind = k; refresh(); });
      segOf(detailSeg, DETAIL, st.detail, k => { st.detail = k; st.factor = 1; pickers(); kick(); });
      chips.textContent = '';
      entries().forEach(e => { const m = meth(e.method);
        chips.append(el('button', { type: 'button', class: 's3-chip' + (m.ours ? ' ours' : ''), 'aria-pressed': String(!st.off.has(id(e))), on: { click: () => { st.off.has(id(e)) ? st.off.delete(id(e)) : st.off.add(id(e)); refresh(); } } }, el('i', { style: 'background:' + Th.ink(m) }), nameOf(e))); });
      const gi = gtInfo(), tot = shown().reduce((s, e) => s + (e.bytes || 0), 0) + (gi ? gi.bytes || 0 : 0);
      posterNote.textContent = (gi ? 'The scene and ' : '') + shown().length + (shown().length === 1 ? ' model' : ' models') + ', about ' + Math.round(tot / 1e6) + ' MB, streamed coarse first.';
      const full = Object.keys(cells).filter(k => new Set(cells[k].filter(e => e.kind === 'common').map(e => e.method)).size >= M.length).map(k => cfg.sceneName(k.slice(0, k.lastIndexOf('_'))) + ' ' + k.slice(k.lastIndexOf('_') + 1).toUpperCase());
      const here = new Set(entries().map(e => e.method)), none = M.filter(m => !here.has(m.key)).map(m => m.label);
      /* which models are missing here (empty otherwise); the legend under the viewer, in page.html, says what pale means */
      why.textContent = (none.length && st.kind === 'own' && here.size > 1 ? 'No own map: ' + none.join(', ') + '.' : '')
        + (none.length && here.size <= 1 ? 'This scene and level: only ' + [...here].map(k => meth(k).label).join(', ') + (full.length ? '. All ' + M.length + ' methods: ' + full.join(', ') + '.' : '.') : '');
      hint.replaceChildren(...(coarse ? [['1 finger', 'look'], ['2 fingers', 'move'], ['tap plan', 'scored view']] : [['drag', 'look'], ['right-drag', 'pan'], ['wheel', 'forward'], ['W A S D', 'move'], ['Q E', 'down / up'], ['Shift', 'faster'], ['click plan', 'scored view']]).map(([k, does]) => el('span', {}, el('kbd', { text: k }), does)));
      const f = flat(), parts = (gtEntry() || {}).credit;
      only3d.forEach(n => { n.hidden = f; }); poster.hidden = st.on || f; if (f) why.textContent = VIEWS_ONLY;
      const sec = host.closest('section'); if (sec) sec.classList.toggle('views-only', f);      // the legend of the models (page.html) goes with them
      if (f && st.engaged) engage(false); touchBtn.hidden = f || st.engaged || !coarse || !st.on; exitBtn.hidden = f || !st.engaged;
      credit.textContent = ''; credit.hidden = !parts; (parts || []).forEach(([text, href]) => credit.append(href ? el('a', { href, target: '_blank', rel: 'noopener', text }) : text));
    }
    function refresh() { pickers(); layout(); if (st.on) { assign(); loadGt(); kick(6000); } labels(); }
    function setCell(scene, level) {
      if (!scene || !level) return; st.scene = scene; st.level = level; st.view = null; refresh();
      return Promise.all([cfg.views(scene).catch(() => null), cfg.views(scene + '_' + level).catch(() => null), cfg.plan(scene).catch(() => null)]).then(([v, c, p]) => {
        if (scene !== st.scene || level !== st.level) return;
        data.views = v; data.cell = c; data.plan = p && p.plan; data.pic = p; data.takeoff = p && p.takeoff; if (p) p.redraw(minimap);
        data.order = v ? v.cube.views.filter(q => q.dir < 4) : [];
        /* start where every flight starts: the scored position nearest to the take-off (every method has seen that place),
           looking the way most of the scene lies; without a take-off position, the view that looks farthest across the scene */
        const cx = data.order.reduce((a, q) => a + q.x, 0) / (data.order.length || 1), cy = data.order.reduce((a, q) => a + q.y, 0) / (data.order.length || 1);
        const ahead = q => (cx - q.x) * Math.cos(q.yaw * Math.PI / 180) + (cy - q.y) * Math.sin(q.yaw * Math.PI / 180);
        const off = q => data.takeoff ? Math.hypot(q.pos[0] - data.takeoff[0], q.pos[2] - data.takeoff[1]) : 0, nearest = data.order.reduce((d, q) => Math.min(d, off(q)), Infinity);
        data.home = data.order.reduce((best, q, k) => off(q) > nearest + .01 ? best : best < 0 || ahead(q) > ahead(data.order[best]) ? k : best, -1); if (data.home < 0) data.home = 0; data.at = data.home;
        if (st.on || flat()) stepView(0); minimap(); labels(); });
    }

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
          el('div', { class: 's3-tag', style: '--c:' + (mm ? Th.ink(mm) : 'var(--world)') }, el('span', { text: e ? (e.missing ? mm.label : nameOf(e)) : 'Ground truth' }), el('b', {})));
        if (!e) { gtTile = tile; gtImg = tile.firstChild; tile.append(el('button', { type: 'button', class: 'btn ghost s3-near', text: NEAREST, on: { click: nearest } })); }
        tile.dataset.dir = e ? (e.missing ? '' : dirOf(e)) : gtInfo() ? dirOf(gtInfo()) : ''; tile.append(el('p', { class: 's3-state', hidden: '' })); tiles.append(tile); });
      tiles.classList.toggle('tight', w < 170);                // panes too small for a sentence: the way back is a mark, a pane's state is said once for all
      if (G) G.w = 0; markGt(); paint();
    }
    function markGt() { if (gtTile) gtTile.classList.toggle('live', !!(G && G.gt.ready)); }
    /* what the remote host makes a pane wait for, or fail at (remote.js) */
    const banner = el('p', { class: 's3-state', hidden: '' }); view.append(banner);
    function paint() { const said = [];
      [...tiles.children].forEach(tile => { const p = tile.querySelector('.s3-state'), s = RM && tile.dataset.dir ? RM.state(tile.dataset.dir) : null; if (!p) return; p.hidden = !s; p.textContent = s ? SAY[s.state] || '' : ''; if (s) said.push(p.textContent); });
      banner.hidden = !said.length || !tiles.classList.contains('tight'); banner.textContent = said[0] || ''; }
    if (RM) RM.on(() => { paint(); kick(2500); });
    const spotOf = v => v.x + ',' + v.y;
    function sheet(node, i) { for (const s of data.views.cube.gt) { const k = s.order.indexOf(i); if (k < 0) continue; const c = k % s.cols, r = Math.floor(k / s.cols);
      node.style.backgroundImage = 'url("' + s.image + '")'; node.style.backgroundSize = (s.cols * 100) + '% ' + (s.rows * 100) + '%';
      node.style.backgroundPosition = (s.cols > 1 ? c / (s.cols - 1) * 100 : 0) + '% ' + (s.rows > 1 ? r / (s.rows - 1) * 100 : 0) + '%'; } }
    function flatLabels() { const v = st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null; viewLab.textContent = '';
      if (!v || !data.order) { [...tiles.children].forEach(tile => tile.classList.remove('has')); return; }
      const spots = [...new Set(data.order.map(spotOf))], here = data.order.filter(q => spotOf(q) === spotOf(v)).sort((a, b) => a.yaw - b.yaw);
      viewLab.textContent = (spots.indexOf(spotOf(v)) + 1) + ' of ' + spots.length;
      [...tiles.children].forEach((tile, k) => { tile.classList.toggle('has', !!here[k]); if (here[k]) sheet(tile.firstChild, here[k].i); }); }
    function labels() { if (flat()) return flatLabels(); const es = panes(), v = st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null;
      viewLab.textContent = v ? (data.order.indexOf(v) + 1) + ' of ' + data.order.length + ' · PSNR per pane' : st.on ? 'free view' : '';
      [...tiles.children].forEach((tile, k) => { const b = tile.querySelector('.s3-tag b'); if (!k) { b.textContent = ''; return; } const e = es[k - 1], p = v && e && !e.missing && data.cell && data.cell.psnr[e.method] && data.cell.psnr[e.method][e.kind];
        b.textContent = p ? fmt(p[v.i], 1) + ' dB' : ''; });
      if (!gtTile) return; gtTile.classList.toggle('has', !!v); markGt(); if (!v) return;
      for (const s of data.views.cube.gt) { const k = s.order.indexOf(st.view); if (k < 0) continue; const c = k % s.cols, r = Math.floor(k / s.cols);
        gtImg.style.backgroundImage = 'url("' + s.image + '")'; gtImg.style.backgroundSize = (s.cols * 100) + '% ' + (s.rows * 100) + '%';
        gtImg.style.backgroundPosition = (s.cols > 1 ? c / (s.cols - 1) * 100 : 0) + '% ' + (s.rows > 1 ? r / (s.rows - 1) * 100 : 0) + '%'; } }

    /* ---- scored views ---- */
    function jump(v) { if (v && flat()) { st.view = v.i; labels(); minimap(); return; } if (!T || !v) return; const r = v.rot, m = new T.Matrix4().set(r[0][0], r[0][1], r[0][2], 0, r[1][0], r[1][1], r[1][2], 0, r[2][0], r[2][1], r[2][2], 0, 0, 0, 0, 1);
      const e = new T.Euler().setFromQuaternion(new T.Quaternion().setFromRotationMatrix(m), 'YXZ');
      G.camera.position.set(v.pos[0], v.pos[1], v.pos[2]); st.yaw = e.y; st.pitch = e.x; st.roll = e.z; st.view = v.i; st.fov = st.fovTo = data.views.cube.camera.vfov_deg; labels(); kick(); }
    function stepView(d) { if (!data.order || !data.order.length) return;
      if (flat() && d) { const spots = [...new Set(data.order.map(spotOf))], k = (spots.indexOf(spotOf(data.order[data.at])) + d + spots.length) % spots.length; data.at = data.order.findIndex(v => spotOf(v) === spots[k]); }   // without 3D: from position to position
      else data.at = (data.at + d + data.order.length) % data.order.length;
      if (st.on || flat()) jump(data.order[data.at]); }
    /* back to the ground truth in one step: the scored view nearest to the camera, of its directions the one the camera turns to least */
    function nearest() { if (!G || !data.order || !data.order.length) return; const c = G.camera.position, heading = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)) * 180 / Math.PI;
      const turn = v => Math.abs(((v.yaw - heading + 540) % 360) - 180), far = v => Math.hypot(v.pos[0] - c.x, v.pos[1] - c.y, v.pos[2] - c.z);
      const v = data.order.slice().sort((p, q) => far(p) - far(q) || turn(p) - turn(q))[0]; data.at = data.order.indexOf(v); jump(v); }
    function left() { if (st.view == null) return; st.view = null; st.roll = 0; st.fovTo = ROAM_FOV; labels(); }

    /* ---- the viewer ---- */
    let raf = 0, until = 0, lastT = 0, ema = 16, frames = 0, visible = false; const keys = new Set(), pts = new Map();
    function kick(ms = 4000) { until = Math.max(until, performance.now() + ms); if (!raf && visible && st.on && G) raf = requestAnimationFrame(tick); }
    /* preBlurAmount 0.3, blurAmount 0: the models were trained with the classic 0.3 px dilation and no opacity compensation;
       Spark's default (compensated) draws their small Gaussians too thin (measured at a scored view: 23.5 against 27.8 dB to the ground truth) */
    function makeSlot() { const scene = new T.Scene(), spark = new G.SPARK.SparkRenderer({ renderer: G.renderer, lodSplatCount: 1000000, maxPagedSplats: PAGES * 65536, preBlurAmount: 0.3, blurAmount: 0 }); scene.add(spark); return { scene, spark, mesh: null, entry: null }; }
    /* a slot keeps its renderer for good (a streamed model stays bound to the renderer that first drew it); models come and go */
    function assign() { if (!G) return; const es = shown();
      for (let k = 0; k < Math.max(es.length, G.slots.length); k++) { const e = es[k] || null; let S = G.slots[k]; if (!S) { if (!e) continue; S = G.slots[k] = makeSlot(); }
        if (S.entry === e) continue; if (S.mesh) { S.scene.remove(S.mesh); if (S.mesh.dispose) S.mesh.dispose(); S.mesh = null; }
        S.entry = e; if (!e) continue; S.mesh = new G.SPARK.SplatMesh({ url: src(e.url), paged: true }); S.scene.add(S.mesh);
        S.mesh.initialized.then(() => kick(6000), err => { hud.textContent = 'The model of ' + nameOf(e) + ' did not load.'; console.warn(err); }); } }
    /* the scene itself in the first pane: a mesh is drawn unlit (base colour only, as the simulator draws its stages), a Gaussian scene like the models */
    function loadGt() { if (!G) return; const info = gtInfo(), key = info ? st.scene : null, g = G.gt; if (g.key === key) return;
      if (g.node) { g.scene.remove(g.node); if (g.node.isGroup) g.node.traverse(o => { if (o.geometry) o.geometry.dispose(); [].concat(o.material || []).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); }); }); else if (g.node.dispose) g.node.dispose(); g.node = null; }
      g.key = key; g.ready = false; markGt(); if (!info) return;
      const done = () => { if (g.key !== key) return; g.ready = true; markGt(); kick(6000); };
      const lost = err => { console.warn(err); if (g.key !== key) return; g.failed = key; loadGt(); layout(); labels(); };          // the scene did not come: the pane is left to the scored views
      if (info.kind === 'splat') { if (!g.spark) { g.spark = new G.SPARK.SparkRenderer({ renderer: G.renderer, lodSplatCount: 1000000, maxPagedSplats: PAGES * 65536 }); g.scene.add(g.spark); }
        const sd = ((cfg.gt || {}).draw || {}).splat || {}; g.spark.preBlurAmount = sd.preBlurAmount == null ? 0 : sd.preBlurAmount; g.spark.blurAmount = sd.blurAmount == null ? 0.3 : sd.blurAmount;   // the reference scenes were checked against the simulator's pictures with these
        g.node = new G.SPARK.SplatMesh({ url: src(info.url), paged: true }); g.scene.add(g.node); g.node.initialized.then(done, lost); return; }
      loadGltf().then(({ GLTFLoader }) => new GLTFLoader().load(src(info.url), gltf => { if (g.key !== key) return; const group = new T.Group();
        if (info.matrix) { group.matrix.set(...info.matrix); group.matrixAutoUpdate = false; }
        /* the simulator multiplies the base colour factor into the texture values as they are: the factor goes in as an sRGB-space colour */
        const unlit = m => new T.MeshBasicMaterial({ map: m.map || null, color: new T.Color().setRGB(m.color.r, m.color.g, m.color.b, T.SRGBColorSpace), vertexColors: m.vertexColors, side: m.side, transparent: m.transparent, opacity: m.opacity, alphaTest: m.alphaTest });
        gltf.scene.traverse(o => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(unlit) : unlit(o.material); });
        group.add(gltf.scene); g.scene.add(group); g.node = group; done(); }, undefined, lost)); }
    async function start() {
      if (flat()) return; if (RM) RM.install();
      if (st.on) return; posterBtn.disabled = true; posterBtn.textContent = 'Loading the viewer…';
      try {
        const { THREE, SPARK } = await loadLibs(); T = THREE;
        const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1 : 1.5));
        const camera = new THREE.PerspectiveCamera(ROAM_FOV, 1, 0.03, 300); camera.rotation.order = 'YXZ';
        G = { renderer, camera, SPARK, w: 0, h: 0, slots: [], gt: { scene: new THREE.Scene(), spark: null, node: null, key: null, ready: false }, tint: {} };
      } catch (err) { posterBtn.hidden = true; posterNote.textContent = 'This browser cannot show the 3D scenes (it needs WebGL 2). The recorded camera path below shows the same comparison.'; console.warn(err); return; }
      st.on = true; poster.hidden = true; touchBtn.hidden = !coarse; assign(); loadGt();
      if (data.order && data.order.length) jump(data.order[data.at]); else { const s = (scenesInfo[st.scene] || {}).start; if (s) { G.camera.position.set(...s.pos); const d = [s.look[0] - s.pos[0], s.look[2] - s.pos[2]]; st.yaw = Math.atan2(-d[0], -d[1]); } }
      try { new PerformanceObserver(l => { if (l.getEntries().some(en => /\.radc?$/.test(en.name))) kick(2500); }).observe({ type: 'resource', buffered: false }); } catch (err) { /* pieces that arrive late are drawn by the heartbeat */ }
      kick(8000);
    }
    function step(dt) { let moved = false; const cam = G.camera;
      if (keys.size) { const sp = WALK * (keys.has('shift') ? 3 : 1) * dt, f = [-Math.sin(st.yaw), -Math.cos(st.yaw)], r = [Math.cos(st.yaw), -Math.sin(st.yaw)];
        const a = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0), b = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0), u = (keys.has('e') ? 1 : 0) - (keys.has('q') ? 1 : 0);
        if (a || b || u) { cam.position.x += (f[0] * a + r[0] * b) * sp; cam.position.z += (f[1] * a + r[1] * b) * sp; cam.position.y += u * sp; moved = true; left(); } }
      if (Math.abs(st.fov - st.fovTo) > .05) { st.fov += (st.fovTo - st.fov) * Math.min(1, dt * 8); moved = true; } else st.fov = st.fovTo;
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
      if (step(dt)) until = Math.max(until, now + 4000); draw();
      if (++frames % 20 === 0 && document.visibilityState === 'visible') {            // keep the frame rate: lower the budget when frames get long, raise it again when there is room
        if (ema > 42 && st.factor > .2) st.factor *= .85; else if (ema < 22 && st.factor < 1) st.factor = Math.min(1, st.factor * 1.1);
        const n = shown().length; hud.textContent = Math.round(1000 / ema) + ' fps · ' + n + (n === 1 ? ' model' : ' models') + ' · ' + (perPane() * st.factor / 1e6).toFixed(2) + ' M Gaussians each'; }
      if (visible && (st.steady || now < until)) raf = requestAnimationFrame(tick); else lastT = 0; }
    setInterval(() => { if (visible && st.on && G && !raf) draw(); }, 900);          // at rest: one frame now and then, for pieces that arrive late
    new IntersectionObserver(es => { visible = es[0].isIntersecting; if (visible) kick(1500); }, { threshold: .02 }).observe(view);
    addEventListener('resize', () => { layout(); labels(); kick(500); minimap(); });
    Th.on(() => { if (G) G.tint = {}; minimap(); kick(600); });

    /* ---- one way to move. A finger takes hold of the scene (the picture follows it); a mouse turns the camera (the view goes where the drag goes). ---- */
    function look(dx, dy, hold) { const k = .0042 * st.fov / ROAM_FOV * (hold ? 1 : -1); st.yaw += dx * k; st.pitch = Math.max(-1.45, Math.min(1.45, st.pitch + dy * k)); left(); kick(); }
    function slide(right, up, fwd) { if (!G) return; const cam = G.camera, cy = Math.cos(st.yaw), sy = Math.sin(st.yaw), cp = Math.cos(st.pitch), sp = Math.sin(st.pitch);
      cam.position.x += cy * right + -sy * cp * fwd; cam.position.y += up + sp * fwd; cam.position.z += -sy * right + -cy * cp * fwd; left(); kick(); }
    function engage(on) { st.engaged = on; view.classList.toggle('engaged', on); touchBtn.hidden = on || !coarse || !st.on; exitBtn.hidden = !on; }
    view.addEventListener('pointerdown', e => { if (!st.on || flat() || e.target.closest('button')) return; if (e.pointerType === 'touch' && !st.engaged) return;
      view.focus({ preventScroll: true }); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button }); view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', e => { const p = pts.get(e.pointerId); if (!p) return; const dx = e.clientX - p.x, dy = e.clientY - p.y, hold = e.pointerType === 'touch', s = hold ? 1 : -1;
      if (pts.size === 1) { if (p.b === 2 || e.shiftKey) slide(-dx * .006 * s, dy * .006 * s, 0); else look(dx, dy, hold); }
      else { const o = [...pts.entries()].find(([pid]) => pid !== e.pointerId)[1], d0 = Math.hypot(p.x - o.x, p.y - o.y), d1 = Math.hypot(e.clientX - o.x, e.clientY - o.y); slide(-dx * .004, dy * .004, (d1 - d0) * .012); }
      p.x = e.clientX; p.y = e.clientY; });
    ['pointerup', 'pointercancel'].forEach(n => view.addEventListener(n, e => pts.delete(e.pointerId)));
    view.addEventListener('contextmenu', e => e.preventDefault());
    view.addEventListener('wheel', e => { if (!st.on || flat() || document.activeElement !== view) return; e.preventDefault(); slide(0, 0, -Math.sign(e.deltaY) * Math.min(.6, Math.abs(e.deltaY) * .0035)); }, { passive: false });
    view.addEventListener('keydown', e => { const k = e.key.toLowerCase(); if (!st.on || flat()) return; if (k === 'escape') { view.blur(); engage(false); return; }
      if (['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(k)) { keys.add(k); if (k !== 'shift') e.preventDefault(); kick(); } });
    view.addEventListener('keyup', e => keys.delete(e.key.toLowerCase())); view.addEventListener('blur', () => keys.clear());

    /* ---- the plan: where the camera is, where the scored positions are ---- */
    let hits = [];
    function minimap() { const p = data.plan; if (!p) return; const b = p.bounds, box = map.parentNode, cs = getComputedStyle(box), r = Math.min(2, devicePixelRatio || 1);
      let w = Math.max(80, box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)); const asp = (b[3] - b[1]) / (b[2] - b[0]); if (w * asp > 280) w = Math.round(280 / asp); const h = Math.round(w * asp);
      if (map.width !== Math.round(w * r) || map.height !== Math.round(h * r)) { map.width = Math.round(w * r); map.height = Math.round(h * r); map.style.width = w + 'px'; map.style.height = h + 'px'; }
      const g = map.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h); const s = w / (b[2] - b[0]), px = x => (x - b[0]) * s, py = z => (z - b[1]) * s;
      const pic = data.pic && data.pic.img, ink = Th.css('--ink'), halo = Th.css('--plan-floor'); if (pic) g.drawImage(pic, 0, 0, w, h);
      hits = []; const seen = new Set();
      (data.order || []).forEach(v => { const key = v.x + ',' + v.y; if (seen.has(key)) return; seen.add(key); const x = px(v.pos[0]), y = py(v.pos[2]);
        g.fillStyle = halo; g.beginPath(); g.arc(x, y, 4.5, 0, 6.2832); g.fill(); g.fillStyle = Th.css('--bench'); g.beginPath(); g.arc(x, y, 3, 0, 6.2832); g.fill(); hits.push({ x, y, key }); });
      if (data.takeoff) { const x = px(data.takeoff[0]), y = py(data.takeoff[1]); g.strokeStyle = Th.css('--raum'); g.lineWidth = 2; g.beginPath(); g.arc(x, y, 8, 0, 6.2832); g.stroke(); g.fillStyle = ink; g.font = '11px IBM Plex Sans, sans-serif'; g.fillText('takeoff', Math.min(w - 44, x + 11), Math.max(11, y + 4)); }
      if (G && st.on && rects.length) { const c = G.camera.position, x = px(c.x), y = py(c.z), a = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)), half = Math.atan(Math.tan(st.fov * Math.PI / 360) * (rects[0].w / Math.max(1, rects[0].h)));
        g.fillStyle = ink; g.globalAlpha = .16; g.beginPath(); g.moveTo(x, y); g.arc(x, y, 34, a - half, a + half); g.closePath(); g.fill(); g.globalAlpha = 1;
        g.fillStyle = halo; g.beginPath(); g.arc(x, y, 6.5, 0, 6.2832); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(x, y, 4.5, 0, 6.2832); g.fill(); }
      const at = flat() && st.view != null && data.views ? data.views.cube.views.find(q => q.i === st.view) : null;          // without 3D: the position whose pictures are shown
      if (at) { const x = px(at.pos[0]), y = py(at.pos[2]); g.fillStyle = halo; g.beginPath(); g.arc(x, y, 7.5, 0, 6.2832); g.fill(); g.fillStyle = ink; g.beginPath(); g.arc(x, y, 5.5, 0, 6.2832); g.fill(); } }
    map.addEventListener('click', e => { if (!st.on && !flat()) { start(); return; } const r = map.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const best = hits.map(h => [Math.hypot(h.x - x, h.y - y), h]).sort((a, b) => a[0] - b[0])[0]; if (!best || best[0] > 24) return;
      const heading = Math.atan2(-Math.cos(st.yaw), -Math.sin(st.yaw)) * 180 / Math.PI, at = data.order.filter(v => v.x + ',' + v.y === best[1].key);
      const turn = v => Math.abs(((v.yaw - heading + 540) % 360) - 180), v = at.sort((p, q) => turn(p) - turn(q))[0]; data.at = data.order.indexOf(v); jump(v); });

    setCell(st.scene, st.level);
    return { start, state: st, debug: () => ({ on: st.on, factor: st.factor, ema, frames, view: st.view, panes: shown().length, each: Math.round(perPane() * st.factor), rects: rects.length, yaw: st.yaw, pos: G ? G.camera.position.toArray() : null }) };
  }
  return { mount };
})();
