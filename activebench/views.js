/* The scored views and the reconstructions at them. Data: assets/views/<scene>.js (the views of a scene, their
   ground truth in sheets) and assets/views/<scene>_<level>.js (per-view PSNR of every method), loaded as scripts into
   window.ABViewsData. One component: Explorer (which views are scored, where
   they stand, how a method does at each). The reconstructions themselves are shown by scene3d.js. Colours are
   tokens of page.css, read through ABTheme when the plan is drawn; a change of theme draws it again. */
window.ABViews = (function () {
  'use strict';
  const T = window.ABTheme;
  const el = (tag, attrs = {}, ...kids) => { const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'text') n.textContent = v; else if (k === 'on') for (const [e, f] of Object.entries(v)) n.addEventListener(e, f); else n.setAttribute(k, v); }
    for (const kid of kids.flat()) if (kid != null) n.append(kid); return n; };
  const pending = {};
  function load(stem) {
    window.ABViewsData = window.ABViewsData || {};
    if (!pending[stem]) pending[stem] = new Promise((resolve, reject) => {
      if (window.ABViewsData[stem]) return resolve(window.ABViewsData[stem]);
      const s = el('script', { src: 'assets/views/' + stem + '.js' });
      s.onload = () => window.ABViewsData[stem] ? resolve(window.ABViewsData[stem]) : reject(new Error('no data for ' + stem));
      s.onerror = () => reject(new Error(stem + ' did not load'));
      document.head.append(s);
    });
    return pending[stem];
  }
  /* a view is named by where it looks on the plan (the evaluator's own names, front / right / ..., are not a viewer's left and right) */
  const heading = v => v.yaw == null ? (v.dir === 4 ? 'ceiling' : 'floor') : ['\u2192', '\u2198', '\u2193', '\u2199', '\u2190', '\u2196', '\u2191', '\u2197'][((Math.round(v.yaw / 45) % 8) + 8) % 8] + ' on the plan';
  /* one tile of a sheet as the background of an element */
  function show(node, sheet, index) {
    const c = index % sheet.cols, r = Math.floor(index / sheet.cols);
    node.style.backgroundImage = 'url("' + sheet.image + '")';
    node.style.backgroundSize = (sheet.cols * 100) + '% ' + (sheet.rows * 100) + '%';
    node.style.backgroundPosition = (sheet.cols > 1 ? c / (sheet.cols - 1) * 100 : 0) + '% ' + (sheet.rows > 1 ? r / (sheet.rows - 1) * 100 : 0) + '%';
  }
  const gtOf = (set, i) => { for (const s of set.gt || []) { const k = s.order.indexOf(i); if (k >= 0) return [s, k]; } return null; };
  /* PSNR to colour: one teal ramp from --ramp-lo (10 dB, close to the ground of the plan) to --ramp-hi (30 dB, standing out) */
  const ramp = v => { if (v == null) return T.css('--ramp-none'); const u = Math.max(0, Math.min(1, (v - 10) / 20)), lo = T.rgb('--ramp-lo'), hi = T.rgb('--ramp-hi');
    return 'rgb(' + lo.map((a, i) => Math.round(a + (hi[i] - a) * u)).join(',') + ')'; };
  const CLASS = { severe: '--refused', clean: '--world', other: '--ink-3' };          // regional views by how much a distractor covers them
  const fmt = (v, d = 1) => v == null || Number.isNaN(Number(v)) ? '–' : Number(v).toFixed(d);
  const seg = (host, items, get, set) => { host.textContent = '';
    items.forEach(([key, label]) => host.append(el('button', { type: 'button', 'data-key': key, 'aria-pressed': String(get() === key), text: label,
      on: { click: () => { set(key); [...host.children].forEach(b => b.setAttribute('aria-pressed', String(b.dataset.key === key))); } } }))); };
  function fitPlan(canvas, bounds) {
    const box = canvas.parentNode, cs = getComputedStyle(box), r = Math.min(2, devicePixelRatio || 1);
    let w = Math.max(80, box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight));
    const aspect = Math.max(.5, Math.min(1.15, (bounds[3] - bounds[1]) / (bounds[2] - bounds[0])));
    if (w * aspect > 560) w = Math.round(560 / aspect);
    const h = Math.round(w * aspect);
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    if (canvas.width !== Math.round(w * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); }
    const g = canvas.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0);
    const pad = 10, s = Math.min((w - 2 * pad) / (bounds[2] - bounds[0]), (h - 2 * pad) / (bounds[3] - bounds[1]));
    const ox = (w - s * (bounds[2] - bounds[0])) / 2, oy = (h - s * (bounds[3] - bounds[1])) / 2;
    return { g, w, h, ox, oy, pw: s * (bounds[2] - bounds[0]), ph: s * (bounds[3] - bounds[1]), px: x => ox + (x / 100 - bounds[0]) * s, py: y => oy + (y / 100 - bounds[1]) * s };
  }

  /* Explorer: where the scored views stand and what they see */
  function Explorer(host, cfg) {
    const st = { scene: cfg.scene, level: cfg.level || 'd3', set: 'cube', method: '', pos: 0, view: null }, data = {};
    const canvas = el('canvas', { class: 'vw-plan', tabindex: 0, role: 'img', 'aria-label': 'Plan of the scene with the scored views' });
    const side = el('div', { class: 'vw-side' }), head = el('p', { class: 'vw-head' }), sets = el('div', { class: 'seg' }), by = el('div', { class: 'seg small-left' }), legend = el('div', { class: 'vw-legend' });
    host.textContent = '';
    host.append(el('div', { class: 'controls' }, el('div', {}, el('span', { class: 'lab', text: 'Views' }), sets), el('div', {}, el('span', { class: 'lab', text: 'Color by PSNR' }), by)),
      el('div', { class: 'vw-grid' }, el('div', { class: 'panel vw-stage' }, canvas, legend), side));
    seg(sets, [['cube', 'Main scores'], ['regional', 'Distractor regions']], () => st.set, k => { st.set = k; st.view = null; draw(); });
    seg(by, [['', 'none'], ...cfg.methods.map(m => [m.key, m.label])], () => st.method, k => { st.method = k; draw(); });
    const positions = () => { const groups = []; (data.scene.cube.views || []).forEach(v => { let g = groups.find(q => Math.hypot(q.x - v.x, q.y - v.y) < 3 && Math.abs((q.h || 0) - (v.h || 0)) < 3); if (!g) groups.push(g = { x: v.x, y: v.y, h: v.h, views: [] }); g.views.push(v); }); return groups; };
    const psnrOf = i => { const p = ((data.cell || {}).psnr || {})[st.method]; return p && p.common ? p.common[i] : null; };
    const regionalPsnr = i => { const p = (((data.cell || {}).regional || {})[st.method] || {}).common; return p ? p[i] : null; };
    function draw() {
      if (!data.scene || !data.plan) return;
      const f = fitPlan(canvas, data.plan.bounds), g = f.g;
      const pic = data.pic.img, bench = T.css('--bench'), ink = T.css('--ink'), halo = T.css('--plan-floor');
      g.clearRect(0, 0, f.w, f.h); if (pic) g.drawImage(pic, f.ox, f.oy, f.pw, f.ph);
      st.hits = [];
      if (st.set === 'cube') {
        const groups = positions();
        groups.forEach((p, k) => { const x = f.px(p.x), y = f.py(p.y), on = k === st.pos;
          p.views.forEach(v => { if (v.yaw == null) return; const a = v.yaw * Math.PI / 180; g.strokeStyle = st.method ? ramp(psnrOf(v.i)) : bench; g.lineWidth = on ? 4 : 3; g.lineCap = 'round';
            g.beginPath(); g.moveTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5); g.lineTo(x + Math.cos(a) * (on ? 15 : 12), y + Math.sin(a) * (on ? 15 : 12)); g.stroke(); });
          g.fillStyle = halo; g.beginPath(); g.arc(x, y, on ? 6.5 : 5, 0, 6.2832); g.fill(); g.fillStyle = on ? ink : bench; g.beginPath(); g.arc(x, y, on ? 4.5 : 3.2, 0, 6.2832); g.fill();
          st.hits.push({ x, y, k }); });
        const p = groups[st.pos] || groups[0];
        head.textContent = data.scene.cube.count + ' views: ' + groups.length + ' positions × 6 directions. Position ' + (st.pos + 1) + ' of ' + groups.length + '.';
        side.textContent = ''; side.append(head, el('div', { class: 'vw-tiles' }, (p ? [...p.views].sort((a, b) => a.dir - b.dir) : []).map(v => tileOf(data.scene.cube, v, heading(v), psnrOf(v.i)))),
          el('div', { class: 'vw-nav' }, el('button', { type: 'button', class: 'btn ghost', text: '← previous', on: { click: () => { st.pos = (st.pos + groups.length - 1) % groups.length; draw(); } } }),
            el('button', { type: 'button', class: 'btn ghost', text: 'next →', on: { click: () => { st.pos = (st.pos + 1) % groups.length; draw(); } } })));
      } else {
        const views = data.scene.regional.views || [], counts = (data.scene.regional.counts || {})[st.level] || {};
        views.forEach(v => { const cls = (v.class || {})[st.level] || 'other', x = f.px(v.x), y = f.py(v.y), a = (v.yaw || 0) * Math.PI / 180, on = st.view === v.i;
          if (cls === 'other' && st.level !== 'd0') g.globalAlpha = .3;
          g.fillStyle = st.method ? ramp(regionalPsnr(v.i)) : T.css(CLASS[cls] || CLASS.other);
          g.beginPath(); g.moveTo(x + Math.cos(a) * (on ? 13 : 10), y + Math.sin(a) * (on ? 13 : 10)); g.lineTo(x + Math.cos(a + 2.5) * 7, y + Math.sin(a + 2.5) * 7); g.lineTo(x + Math.cos(a - 2.5) * 7, y + Math.sin(a - 2.5) * 7); g.closePath(); g.fill();
          if (on) { g.strokeStyle = ink; g.lineWidth = 2; g.stroke(); } g.globalAlpha = 1; st.hits.push({ x, y, k: v.i }); });
        const v = views.find(q => q.i === st.view) || views.find(q => ((q.class || {})[st.level] || 'other') !== 'other') || views[0];
        head.textContent = views.length + ' regional views. ' + (st.level === 'd0' ? 'D0 is static: none is severe or clean.'
          : 'At ' + st.level.toUpperCase() + ': ' + (counts.severe ?? '–') + ' severe (distractors cover much of the image over the flight), ' + (counts.clean ?? '–') + ' clean (none of it).');
        side.textContent = ''; side.append(head, v ? el('div', { class: 'vw-tiles one' }, tileOf(data.scene.regional, v, st.level === 'd0' ? 'regional view' : { severe: 'severe', clean: 'clean' }[(v.class || {})[st.level]] || 'neither', regionalPsnr(v.i))) : null);
      }
      legend.textContent = '';
      if (st.method) legend.append(el('span', { text: '10 dB' }), el('i', { class: 'vw-ramp' }), el('span', { text: '30 dB' }), el('span', { class: 'vw-of', text: 'common backend' }));
      else if (st.set === 'regional') legend.append(el('span', {}, el('i', { class: 'vw-dot', style: 'background:var(' + CLASS.severe + ')' }), 'severe'), el('span', {}, el('i', { class: 'vw-dot', style: 'background:var(' + CLASS.clean + ')' }), 'clean'), el('span', {}, el('i', { class: 'vw-dot', style: 'background:var(' + CLASS.other + ')' }), 'neither'));
      else legend.append(el('span', {}, el('i', { class: 'vw-dot', style: 'background:var(--bench)' }), 'scored position'));
    }
    function tileOf(set, v, label, psnr) {
      const img = el('div', { class: 'vw-img', role: 'img', 'aria-label': 'Ground truth, ' + label }), hit = gtOf(set, v.i);
      if (hit) show(img, hit[0], hit[1]);
      return el('figure', { class: 'vw-tile' }, img, el('figcaption', {}, el('span', { text: label }), st.method ? el('b', { text: fmt(psnr, 1) + ' dB' }) : null));
    }
    canvas.addEventListener('click', e => { const r = canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      const best = (st.hits || []).map(h => [Math.hypot(h.x - x, h.y - y), h]).sort((a, b) => a[0] - b[0])[0];
      if (best && best[0] < 26) { if (st.set === 'cube') st.pos = best[1].k; else st.view = best[1].k; draw(); } });
    canvas.addEventListener('keydown', e => { if (st.set !== 'cube') return; const n = positions().length; if (e.key === 'ArrowRight') { st.pos = (st.pos + 1) % n; draw(); } if (e.key === 'ArrowLeft') { st.pos = (st.pos + n - 1) % n; draw(); } });
    addEventListener('resize', draw); T.on(draw);
    const api = { show(scene, level) { st.scene = scene; st.level = level; st.view = null;
      return Promise.all([load(scene), load(scene + '_' + level), cfg.plan(scene)]).then(([s, c, plan]) => { data.scene = s; data.cell = c; data.plan = plan.plan; data.pic = plan; plan.redraw(draw); if (st.pos >= 24) st.pos = 0; draw(); }); } };
    return api;
  }

  return { load, Explorer };
})();
