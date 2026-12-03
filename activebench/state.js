/* The page's one selection: a scene and a dynamic level. Every part of the page that shows one cell of the benchmark
   (the camera film and the plan, the replays, the scored views, the scores, the 3D viewer) reads it here and writes
   it here, so that a choice made in one section holds in all of them.

     ABSel.get()               -> { scene, level }
     ABSel.set(patch, source)  patch: { scene?, level? }; source: a short name of who asks (for listeners that want
                               to tell their own change from another's). Listeners are called once per actual change.
     ABSel.on(fn)              fn({ scene, level, source }) after every change

   Scene keys are those of the data ("apartment_1", ...), levels are "d0" to "d3". Nothing is kept in the address or
   in storage: a visit starts at the apartment at D3. An unknown level, or a scene the data does not hold, is ignored. */
window.ABSel = (function () {
  'use strict';
  const LEVELS = ['d0', 'd1', 'd2', 'd3'];
  const cur = { scene: 'apartment_1', level: 'd3' }, subs = [];
  const known = scene => { const list = (window.AB || {}).scenes;            // the data may arrive after this file: then any name passes
    return typeof scene === 'string' && scene !== '' && (!Array.isArray(list) || !list.length || list.some(s => s.key === scene)); };
  return {
    get() { return { scene: cur.scene, level: cur.level }; },
    set(patch, source) {
      patch = patch || {};
      const scene = known(patch.scene) ? patch.scene : cur.scene, level = LEVELS.includes(patch.level) ? patch.level : cur.level;
      if (scene === cur.scene && level === cur.level) return false;
      cur.scene = scene; cur.level = level;
      subs.slice().forEach(fn => { try { fn({ scene, level, source }); } catch (e) { console.error(e); } });
      return true;
    },
    on(fn) { if (typeof fn === 'function' && !subs.includes(fn)) subs.push(fn); },
  };
})();
