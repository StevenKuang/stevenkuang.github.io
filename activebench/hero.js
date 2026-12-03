/* The first screen (hero.css): the numbers of the two halves and of the TL;DR are read from the data, so that they
   follow the tables; the dial, the drone and the actors rest while the first screen is out of sight. */
window.ABHero = (function () {
  'use strict';
  const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  const hero = document.getElementById('hero');

  /* out of sight, or in a hidden tab: every animation of the first screen stops where it is */
  if (hero && 'IntersectionObserver' in window) {
    let seen = true;
    const set = () => hero.toggleAttribute('data-idle', !seen || document.hidden);
    new IntersectionObserver(es => { seen = es[es.length - 1].isIntersecting; set(); }).observe(hero);
    document.addEventListener('visibilitychange', set);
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
  }
  return { init };
})();
