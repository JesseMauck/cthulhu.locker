/* render-core.js: shared rules for the two 3D scenes (the app twin and the website's scroll journey).
 *
 * Conventions every scene here follows:
 *  - Units are metres, 1:1. Up is +Y. three.js is right-handed: +X runs toward the bow, +Z to starboard.
 *  - Simulation (anything that moves) advances in fixed steps of CONFIG.step seconds. Rendering happens
 *    once per display frame and never changes simulation state, so motion is the same at 30, 60 or 144 Hz.
 *  - Nothing in an update or render path allocates: scratch vectors are made once, up front.
 *  - Procedural detail uses a seeded generator (rng), so every visit builds the same scene.
 *  - Whatever a scene creates on the GPU it releases in dispose().
 *
 * Classic script (no modules), because the rest of the app is too. Exposes window.RenderCore.
 */
(function () {
  'use strict';

  /* ----------------------------------------------------------------- data, not magic numbers */
  const CONFIG = Object.freeze({
    units: 'm', up: '+Y', handedness: 'right',
    targetFps: 60,                 // the budget everything is tuned for: 16.7 ms a frame
    step: 1 / 120,                 // fixed simulation step, seconds. 120 Hz, not 60, so camera motion stays smooth on 120 Hz screens without interpolating every object; the sim is cheap
    maxFrameDelta: 0.25,           // a longer gap (tab switch, breakpoint) is clamped to this, so the sim never "catches up" for seconds
    maxSubSteps: 24,               // at most this many sim steps per rendered frame (200 ms of sim); beyond that the backlog is dropped (spiral-of-death guard). Steps cost microseconds, so slow GPUs still get real-time motion
    governor: { window: 90, windowMs: 1000, slowRatio: 1.3, fastRatio: 0.55, holdDown: 2, holdUp: 12 }, // a sample is 90 frames or 1 s, whichever comes first; ratios of budget; seconds
    drawCallWarn: 900,             // above this, ?stats shows the draw-call count in amber
    // Quality tiers, best first. The governor steps down one tier when frames run slow, and back up when they are fast.
    tiers: [
      { name: 'high',   pixelRatio: 2,    shadowMap: 4096, softShadows: true,  seaHz: 30, sparks: 1,   rimLight: true,  journeyShadows: true },
      { name: 'medium', pixelRatio: 1.5,  shadowMap: 2048, softShadows: true,  seaHz: 20, sparks: 0.6, rimLight: true,  journeyShadows: false },
      { name: 'low',    pixelRatio: 1,    shadowMap: 1024, softShadows: false, seaHz: 10, sparks: 0.3, rimLight: false, journeyShadows: false },
    ],
  });

  /* ----------------------------------------------------------------- determinism */
  // mulberry32: tiny, fast, good enough for texture noise and jitter. Same seed, same sequence.
  function rng(seed) {
    let a = seed >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 };
  }

  /* ----------------------------------------------------------------- guards */
  const finite = (v, fallback) => (Number.isFinite(v) ? v : fallback);
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  // Copies `good` back into `v` when any component of v has gone NaN or infinite. Returns true if it had to.
  function guardVec3(v, good) {
    if (Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)) { good.copy(v); return false }
    v.copy(good); return true;
  }

  /* ----------------------------------------------------------------- fixed-step loop */
  // update(step, simTime) runs zero or more times per frame at exactly CONFIG.step;
  // render(alpha, frameDt) runs once per frame. alpha in 0..1 is how far between sim steps the frame falls.
  function FixedLoop({ update, render, isActive = () => true, step = CONFIG.step }) {
    let acc = 0, last = 0, simTime = 0, raf = 0, running = false;
    const frame = now => {
      if (!running) return;
      raf = requestAnimationFrame(frame);
      const gap = last ? (now - last) / 1000 : 0; last = now;
      if (!isActive()) { acc = 0; return }                 // hidden: no sim, no render, no catch-up later
      const dt = clamp(finite(gap, 0), 0, CONFIG.maxFrameDelta);
      acc += dt; let n = 0;
      while (acc >= step && n < CONFIG.maxSubSteps) { update(step, simTime); simTime += step; acc -= step; n++ }
      if (n === CONFIG.maxSubSteps) acc = 0;               // too far behind: drop the backlog rather than spiral
      render(acc / step, dt);
    };
    return {
      start() { if (running) return; running = true; last = 0; raf = requestAnimationFrame(frame) },
      stop() { running = false; cancelAnimationFrame(raf) },
      get time() { return simTime },
    };
  }

  /* ----------------------------------------------------------------- quality governor */
  // Watches frame times against the budget and moves between CONFIG.tiers. apply(tier) does the work.
  // A ?quality=high|medium|low URL parameter pins the tier and turns the governor off.
  function QualityGovernor({ apply, start = 'high', budgetMs = 1000 / CONFIG.targetFps }) {
    const g = CONFIG.governor, pinned = new URLSearchParams(location.search).get('quality');
    const names = CONFIG.tiers.map(t => t.name);
    let i = Math.max(0, names.indexOf(pinned || start)), n = 0, sum = 0, slowFor = 0, fastFor = 0;
    const set = k => { i = clamp(k, 0, CONFIG.tiers.length - 1); apply(CONFIG.tiers[i]) };
    set(i);
    return {
      get tier() { return CONFIG.tiers[i] },
      // Call once per rendered frame with that frame's wall time in seconds.
      sample(dt) {
        if (pinned || !(dt > 0) || dt > 0.25) return;      // ignore tab switches and pinned runs
        sum += dt * 1000; if (++n < g.window && sum < g.windowMs) return;
        const avg = sum / n, span = sum / 1000; n = 0; sum = 0;
        if (avg > budgetMs * g.slowRatio) { slowFor += span; fastFor = 0 } else if (avg < budgetMs * g.fastRatio) { fastFor += span; slowFor = 0 } else { slowFor = fastFor = 0 }
        if (slowFor >= g.holdDown && i < CONFIG.tiers.length - 1) { slowFor = 0; set(i + 1) }
        else if (fastFor >= g.holdUp && i > 0) { fastFor = 0; set(i - 1) }
      },
    };
  }

  /* ----------------------------------------------------------------- state machine */
  // Machine('orbit', { orbit: ['fly', 'walk'], fly: ['orbit', 'walk'], walk: ['orbit'] }).
  // to(next) refuses (and warns once per pair) any transition the table does not list, so a stray call
  // cannot leave the camera half in one mode and half in another.
  function Machine(initial, table, onChange) {
    let state = initial; const warned = new Set();
    return {
      get state() { return state },
      is(s) { return state === s },
      can(next) { return next === state || (table[state] || []).includes(next) },
      to(next) {
        if (next === state) return true;
        if (!table[next] || !(table[state] || []).includes(next)) {
          const k = state + '>' + next; if (!warned.has(k)) { warned.add(k); console.warn('[render-core] refused transition', k) }
          return false;
        }
        const prev = state; state = next; onChange && onChange(next, prev); return true;
      },
    };
  }

  /* ----------------------------------------------------------------- teardown */
  // Releases every geometry, material and texture under root. Shared resources are released once.
  function disposeTree(root) {
    const seen = new Set();
    const tex = m => { for (const k in m) { const v = m[k]; if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose() } } if (m.uniforms) for (const k in m.uniforms) { const v = m.uniforms[k].value; if (v && v.isTexture && !seen.has(v)) { seen.add(v); v.dispose() } } };
    root.traverse(o => {
      if (o.geometry && !seen.has(o.geometry)) { seen.add(o.geometry); o.geometry.dispose() }
      const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of ms) if (!seen.has(m)) { seen.add(m); tex(m); m.dispose() }
    });
    if (root.isScene) { if (root.environment && root.environment.dispose) root.environment.dispose(); if (root.background && root.background.isTexture) root.background.dispose() }
  }

  /* ----------------------------------------------------------------- stats overlay (?stats) */
  function Stats(R, getTier) {
    if (!new URLSearchParams(location.search).has('stats')) return { frame() {} };
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99999;font:12px/1.35 ui-monospace,monospace;color:#e8f2f4;background:rgba(0,0,0,.6);padding:6px 8px;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.append(el);
    let n = 0, ms = 0, worst = 0;
    return {
      frame(dt) {
        const f = dt * 1000; ms += f; worst = Math.max(worst, f);
        if (++n < 30) return;
        const i = R.info.render, calls = i.calls;
        el.textContent = `${(1000 / (ms / n)).toFixed(0)} fps  avg ${(ms / n).toFixed(1)} ms  worst ${worst.toFixed(1)} ms\n${calls} draw calls  ${(i.triangles / 1000).toFixed(0)}k tris  tier ${getTier().name}`;
        el.style.color = calls > CONFIG.drawCallWarn ? '#ffbf5a' : '#e8f2f4';
        n = 0; ms = 0; worst = 0;
      },
    };
  }

  window.RenderCore = { CONFIG, rng, finite, clamp, guardVec3, FixedLoop, QualityGovernor, Machine, disposeTree, Stats };
})();
