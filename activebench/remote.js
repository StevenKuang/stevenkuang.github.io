/* The large files of the 3D viewer on another host. The published copy of the page carries only the small indexes
   (assets/splats/index.js, assets/gt/index.js); the models and scenes themselves (.rad, .radc, .glb) come from the
   address in site.remote.url (site.config.json, block "public"), which stands for the page's own assets/ folder:
   assets/splats/<cell>/<model>/model-lod.rad is <url>splats/<cell>/<model>/model-lod.rad. Any static host works that
   answers cross-origin requests; the address is meant to name one fixed revision (on the Hugging Face Hub:
   https://huggingface.co/datasets/<account>/<repository>/resolve/<revision>/), so a file behind it never changes.

   Addresses are not rewritten: the viewer hands Spark the remote address of a model's .rad, and Spark resolves the
   names of the model's pieces against it (PagedSplats.fetchDecodeChunk: new URL(filename, rootUrl), fetched on the
   main thread). What this file adds sits around those requests, as a wrapper of fetch for addresses under the remote
   one and nothing else (installed when the viewer is loaded):
   - a model's .rad is asked for whole. Spark asks for its first 64 kB with a Range header, which makes a cross-origin
     request need a preflight in some browsers; the .rad of a model in pieces is a few kB. Other ranges pass as they are.
   - a host that answers "too many requests" (429; the Hub allows a visitor 3000 file requests in five minutes) is
     left alone until the time it names (RateLimit: t=, or Retry-After): every request waits, none fails, and the
     viewer says so in the panes that wait. Spark alone would ask again several times a second.
   - a host that does not answer (network, 5xx) is asked again after 1, 2, 4 ... 60 s, per model.
   - a file that is not there (other 4xx) fails once; the model's later requests are not sent.
   - files are kept in the browser's Cache Storage under their address (one cache per remote address, older ones are
     removed, at most site.remote.keep files, 360 unless set, 0 for none; the default view of one scene and level
     is about 340 files and 450 MB): the Hub's answers are not kept by the HTTP cache (no-store, signed addresses).
   Without a remote address this file does nothing. */
window.ABRemote = (function () {
  'use strict';
  const cfg = ((window.AB || {}).site || {}).remote || null;
  const base = cfg && cfg.url ? new URL(cfg.url, document.baseURI).href.replace(/\/*$/, '/') : null;
  const KEEP = cfg && cfg.keep != null ? Number(cfg.keep) : 360, NAME = 'ab3d ' + base;
  const url = path => base + String(path).replace(/^\/?assets\//, '');
  const dirOf = u => u.slice(base.length).split(/[?#]/)[0].split('/').slice(0, -1).join('/');   // splats/<cell>/<model>, gt/<scene>
  const subs = new Set(), states = new Map(), stats = { sent: 0, ok: 0, kept: 0, bytes: 0, limited: 0, retried: 0, failed: 0 };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /* what the viewer hears: a model's state, and every file that arrives (piece: one of a model's streamed pieces, so its pane has something to draw) */
  const say = (dir, state, until, u) => { const piece = !!u && /\.radc$/.test(u.split(/[?#]/)[0]); if (state === 'ok' && !states.has(dir)) { subs.forEach(f => f({ dir, state: 'file', piece })); return; }
    if (state === 'ok') states.delete(dir); else states.set(dir, { state, until }); subs.forEach(f => f({ dir, state, until, piece })); };
  let native = null, store = null, limit = null, puts = 0;

  /* the browser's Cache Storage, where there is one (secure contexts; some private windows refuse it) */
  function open() { if (store) return store; if (!window.caches || !(KEEP > 0)) return (store = Promise.resolve(null));
    return (store = caches.keys().then(names => Promise.all(names.filter(n => n.startsWith('ab3d ') && n !== NAME).map(n => caches.delete(n)))).then(() => caches.open(NAME)).catch(() => null)); }
  function keep(cache, u, res) { if (!cache || res.status !== 200) return;
    cache.put(u, res.clone()).then(() => { if (++puts % 24) return; return cache.keys().then(keys => Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map(k => cache.delete(k)))); }).catch(() => { /* no room: the file is used, not kept */ }); }

  /* how long the host asks to be left alone, in ms */
  function pause(res, n) { const t = /\bt=(\d+)/.exec(res.headers.get('RateLimit') || ''), after = Number(res.headers.get('Retry-After'));
    const s = t ? Number(t[1]) : after > 0 ? after : Math.min(60, 2 ** n); return Math.min(330, Math.max(1, s)) * 1000 + Math.random() * 400; }

  async function get(u, range, signal) {
    const dir = dirOf(u), was = states.get(dir);
    if (was && was.state === 'gone') { if (/\.rad$/.test(u.split(/[?#]/)[0])) throw new TypeError('not available: ' + u); return new Promise(() => { /* a piece of a model that is not there: asked once, not again */ }); }
    const cache = range ? null : await open(), hit = cache && await cache.match(u).catch(() => null);
    if (hit) { stats.kept++; say(dir, 'ok', 0, u); return hit; }
    for (let n = 0; ; n++) {
      while (limit) { say(dir, 'limit', limit.until); await limit.over; }
      let res = null;
      try { stats.sent++; res = await native(u, { mode: 'cors', credentials: 'omit', headers: range ? { Range: range } : undefined, signal }); }
      catch (err) { if (signal && signal.aborted) throw err; }
      if (res && res.ok) { stats.ok++; stats.bytes += Number(res.headers.get('Content-Length')) || 0; keep(cache, u, res); say(dir, 'ok', 0, u); return res; }
      if (res && res.status === 429) {                                 // the host's limit: everything waits for the time it names
        stats.limited++; if (!limit) { const ms = pause(res, n); limit = { until: Date.now() + ms, over: sleep(ms).then(() => { limit = null; }) }; }
        continue; }
      if (res && res.status >= 400 && res.status < 500) { stats.failed++; say(dir, 'gone'); return res; }
      stats.retried++; const ms = Math.min(60, 2 ** n) * 1000 + Math.random() * 400; say(dir, 'down', Date.now() + ms); await sleep(ms);
    }
  }

  function install() {
    if (!base || native) return;
    native = window.fetch.bind(window);
    window.fetch = function (input, init) {
      const req = typeof Request === 'function' && input instanceof Request ? input : null, u = req ? req.url : new URL(String(input), document.baseURI).href;
      if (!u.startsWith(base) || ((req ? req.method : (init && init.method) || 'GET').toUpperCase() !== 'GET')) return native(input, init);
      let range = req ? req.headers.get('Range') : new Headers((init && init.headers) || {}).get('Range');
      if (range && /^bytes=0-\d*$/.test(range) && /\.rad$/.test(u.split(/[?#]/)[0])) range = null;      // the head of a small file: the whole file, as a plain request
      return get(u, range, (init && init.signal) || (req && req.signal) || undefined);
    };
  }
  return { active: !!base, base, url, install, dirOf: path => dirOf(url(path)), on: f => { subs.add(f); }, state: dir => states.get(dir) || null, stats };
})();
