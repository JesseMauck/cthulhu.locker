/* Cthulhu Locker · CVN digital twin, high-definition layer (three.js r128).
 *
 * Upgrades the foreground of the existing twin in place, without moving anything:
 * every position, deck elevation and outline comes from the twin that buildTwin()
 * already made (deck polygon DK, deck height DY, island boxes, hull loft). Units are
 * metres, +Y is up, +X is toward the bow.
 *
 *  - Geometry: non-skid flight deck with crisp marking geometry, flush tie-down fittings,
 *    catapult track slots, deck-edge catwalks with grating, stanchions and rails,
 *    beveled island blocks with watertight doors, inclined ladders, guard rails,
 *    cable conduits and floodlights. Near / mid / far levels of detail.
 *  - Materials: procedurally authored, tileable PBR sets (base colour, normal,
 *    occlusion-roughness-metalness packed as glTF expects) with maritime wear.
 *  - Light: physically based sky, image-based light from it, a sun shadow that tightens
 *    around the viewer up close, practical floodlights, sea haze and salt spray.
 *  - First-person walk on the flight deck, a stronger look for each view mode,
 *    and glTF (.glb) export of the upgraded ship.
 *
 * Generic shipboard fittings (doors, ladders, rails, lights, tie-downs) are representative,
 * not taken from drawings. No sensor, weapon or other sensitive equipment is modelled.
 */
(function () {
  'use strict';
  const HD = { ready: false, walking: false, quality: 0, log: [] };
  window.TwinHD = HD;

  /* ------------------------------------------------------------------ noise */
  function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 } }
  // Tileable value noise: `cells` lattice cells across the tile, bilinear with smoothstep.
  function vnoise(N, cellsX, cellsY, seed) {
    const r = rng(seed), lat = new Float32Array(cellsX * cellsY);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const out = new Float32Array(N * N), sx = cellsX / N, sy = cellsY / N;
    for (let y = 0; y < N; y++) {
      const fy = y * sy, y0 = fy | 0, ty = fy - y0, wy = ty * ty * (3 - 2 * ty), r0 = (y0 % cellsY) * cellsX, r1 = ((y0 + 1) % cellsY) * cellsX;
      for (let x = 0; x < N; x++) {
        const fx = x * sx, x0 = fx | 0, tx = fx - x0, wx = tx * tx * (3 - 2 * tx), c0 = x0 % cellsX, c1 = (x0 + 1) % cellsX;
        const a = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * wx, b = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * wx;
        out[y * N + x] = a + (b - a) * wy;
      }
    }
    return out;
  }
  function fbm(N, cells, oct, seed, aniso = 1) {
    const out = new Float32Array(N * N); let amp = 1, tot = 0;
    for (let o = 0; o < oct; o++) {
      const c = cells << o; if (c > N) break;
      const n = vnoise(N, c, Math.max(1, Math.round(c * aniso)), seed + o * 101);
      for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
      tot += amp; amp *= .5;
    }
    for (let i = 0; i < out.length; i++) out[i] /= tot;
    return out;
  }
  // Box blur with wrap-around (for cavity occlusion).
  function blur(src, N, r) {
    const tmp = new Float32Array(N * N), out = new Float32Array(N * N), k = 1 / (2 * r + 1);
    for (let y = 0; y < N; y++) { let s = 0; for (let i = -r; i <= r; i++) s += src[y * N + ((i + N) % N)]; for (let x = 0; x < N; x++) { tmp[y * N + x] = s * k; s += src[y * N + ((x + r + 1) % N)] - src[y * N + ((x - r + N) % N)] } }
    for (let x = 0; x < N; x++) { let s = 0; for (let i = -r; i <= r; i++) s += tmp[((i + N) % N) * N + x]; for (let y = 0; y < N; y++) { out[y * N + x] = s * k; s += tmp[((y + r + 1) % N) * N + x] - tmp[((y - r + N) % N) * N + x] } }
    return out;
  }
  const sat = v => v < 0 ? 0 : v > 1 ? 1 : v;
  const sstep = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t) };
  const tick = () => new Promise(r => setTimeout(r, 0));

  /* Pack generated channels into three canvas textures: base colour (sRGB), normal (from
   * height, tangent space, OpenGL convention), and ORM (R occlusion, G roughness, B metalness). */
  function bake(T, R, N, ch, o = {}) {
    const mk = () => { const c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); return [c, g, g.createImageData(N, N)] };
    const [cA, gA, iA] = mk(), [cN, gN, iN] = mk(), [cO, gO, iO] = mk();
    const { h, alb, rough, metal, ao, alpha } = ch, str = o.normalStrength || 4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, p = i * 4;
      const hl = h[y * N + (x - 1 + N) % N], hr = h[y * N + (x + 1) % N], hu = h[((y - 1 + N) % N) * N + x], hd = h[((y + 1) % N) * N + x];
      let nx = (hl - hr) * str, ny = (hd - hu) * str, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      iN.data[p] = (nx * .5 + .5) * 255; iN.data[p + 1] = (ny * .5 + .5) * 255; iN.data[p + 2] = (nz * .5 + .5) * 255; iN.data[p + 3] = 255;
      iA.data[p] = alb[i * 3] * 255; iA.data[p + 1] = alb[i * 3 + 1] * 255; iA.data[p + 2] = alb[i * 3 + 2] * 255; iA.data[p + 3] = alpha ? alpha[i] * 255 : 255;
      iO.data[p] = (ao ? ao[i] : 1) * 255; iO.data[p + 1] = rough[i] * 255; iO.data[p + 2] = (metal ? metal[i] : 0) * 255; iO.data[p + 3] = 255;
    }
    gA.putImageData(iA, 0, 0); gN.putImageData(iN, 0, 0); gO.putImageData(iO, 0, 0);
    const tex = (c, srgb, name) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = Math.min(16, R.capabilities.getMaxAnisotropy()); if (srgb) t.encoding = T.sRGBEncoding; t.name = name; return t };
    return { map: tex(cA, true, o.name + '_baseColor'), normalMap: tex(cN, false, o.name + '_normal'), orm: tex(cO, false, o.name + '_occlusionRoughnessMetallic'), size: N };
  }

  /* ---- PBR set 1: weathered non-skid flight deck coating. Tile = 3 m. */
  async function texNonSkid(T, R, N) {
    const n = N * N, h = new Float32Array(n), alb = new Float32Array(n * 3), rough = new Float32Array(n), ao = new Float32Array(n);
    const grit = vnoise(N, N >> 1, N >> 1, 11), grit2 = vnoise(N, N >> 2, N >> 2, 12); await tick();
    const trowel = fbm(N, 6, 5, 21), wear = fbm(N, 3, 5, 31), tone = fbm(N, 2, 4, 41); await tick();
    const tyre = fbm(N, 3, 4, 51, 9), salt = fbm(N, 48, 3, 61), oil = fbm(N, 2, 5, 71); await tick();
    for (let i = 0; i < n; i++) {
      const worn = sstep(.52, .7, wear[i]);                         // traffic-polished areas
      const g = Math.pow(grit[i], 3) * .7 + grit2[i] * .3;          // aggregate peaks
      h[i] = g * (1 - .65 * worn) + trowel[i] * .35;
      const tm = sstep(.6, .7, tyre[i]) * .45;                    // rubber scuffs, streaked fore-aft
      const om = sstep(.66, .74, oil[i]);                            // fuel / hydraulic stain
      const sm = sstep(.68, .78, salt[i]) * (1 - om);                // salt crust in pores
      let v = .135 + (tone[i] - .5) * .04 + (g - .4) * .05 + worn * .05;
      let r = v, gg = v * 1.01, b = v * 1.04;
      r = r * (1 - tm * .45); gg = gg * (1 - tm * .45); b = b * (1 - tm * .43);
      r = r * (1 - om * .38) + om * .012; gg = gg * (1 - om * .40); b = b * (1 - om * .44);
      r += sm * .03; gg += sm * .03; b += sm * .028;
      alb[i * 3] = sat(r); alb[i * 3 + 1] = sat(gg); alb[i * 3 + 2] = sat(b);
      rough[i] = sat(.93 - worn * .06 - tm * .05 - om * .2 + sm * .05 - (1 - g) * .04); // fuel stains are satin, not mirrors: at eye level the old values flashed white
    }
    await tick();
    const hb = blur(h, N, 3);
    for (let i = 0; i < n; i++) ao[i] = sat(1 - Math.max(0, hb[i] - h[i]) * 2.2);
    return bake(T, R, N, { h, alb, rough, ao }, { name: 'deck_nonskid', normalStrength: 7 });
  }

  /* ---- PBR set 2: neutral haze-grey paint over welded steel plate. Tile = 4 m;
   * plates are 4 m x 2 m with butt welds on the tile edges and mid-height.
   * The base colour is near white so hull boot-topping and island grey come from the
   * material colour / vertex colours. */
  async function texPaint(T, R, N) {
    const n = N * N, h = new Float32Array(n), alb = new Float32Array(n * 3), rough = new Float32Array(n), metal = new Float32Array(n), ao = new Float32Array(n);
    const mott = fbm(N, 4, 6, 101), chips = fbm(N, 24, 4, 111), chip2 = fbm(N, 8, 3, 112), streak = fbm(N, 64, 3, 121, 1 / 32), salt = fbm(N, 16, 4, 131), orange = vnoise(N, N >> 3, N >> 3, 141); await tick();
    const px = N / 4; // pixels per metre
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x;
      // weld beads: distance to plate seams (vertical at x=0, horizontal at y=0 and y=N/2)
      const dx = Math.min(x, N - x) / px, dyRaw = Math.min(y % (N / 2), N / 2 - (y % (N / 2))) / px, dy = dyRaw;
      const bead = Math.max(Math.exp(-(dx * dx) / .00018), Math.exp(-(dy * dy) / .00018));
      const ripple = .5 + .5 * Math.sin((dx < dy ? y : x) / px * 380);
      const hazMask = Math.max(Math.exp(-(dx * dx) / .004), Math.exp(-(dy * dy) / .004)); // heat tint / grime band by welds
      const chip = sstep(.75, .78, chips[i] * .6 + chip2[i] * .4 + hazMask * .12);
      // rust weeps run downward (toward +y in the image = down the plate) from the seam above
      const below = (y % (N / 2)) / (N / 2), weep = sstep(.66, .86, streak[i]) * Math.exp(-below * 3.2) * (1 - chip);
      const sm = sstep(.64, .76, salt[i]) * (1 - chip) * .8;
      h[i] = bead * (.55 + .2 * ripple) + (orange[i] - .5) * .02 + mott[i] * .05 - chip * .07;
      let base = .82 + (mott[i] - .5) * .08 - hazMask * .05;
      let r = base, g = base, b = base * 1.01;
      // chipped paint: red-oxide primer with bare dark steel at the centre
      const bare = sstep(.82, .9, chips[i] * .6 + chip2[i] * .4 + hazMask * .12);
      r = r * (1 - chip) + chip * (.36 * (1 - bare) + .2 * bare); g = g * (1 - chip) + chip * (.24 * (1 - bare) + .19 * bare); b = b * (1 - chip) + chip * (.2 * (1 - bare) + .18 * bare);
      r = r * (1 - weep * .35) + weep * .26; g = g * (1 - weep * .42) + weep * .16; b = b * (1 - weep * .5) + weep * .1;
      r += sm * .045; g += sm * .045; b += sm * .042;
      alb[i * 3] = sat(r); alb[i * 3 + 1] = sat(g); alb[i * 3 + 2] = sat(b);
      rough[i] = sat(.58 + (mott[i] - .5) * .12 + chip * .18 - bare * .25 + weep * .15 + sm * .2 + bead * .08);
      metal[i] = bare * .75;
    }
    await tick();
    const hb = blur(h, N, 2);
    for (let i = 0; i < n; i++) ao[i] = sat(1 - Math.max(0, hb[i] - h[i]) * 3);
    return bake(T, R, N, { h, alb, rough, metal, ao }, { name: 'paint_steel', normalStrength: 9 });
  }

  /* ---- PBR set 4: shipyard concrete. One tile holds 4 x 4 cast slabs with saw-cut joints, exposed
   * aggregate, tyre tracks, oil drips and patch repairs. Tiling is broken up in the shader (see yardShader). */
  async function texConcrete(T, R, N) {
    const n = N * N, h = new Float32Array(n), alb = new Float32Array(n * 3), rough = new Float32Array(n), ao = new Float32Array(n);
    const grain = vnoise(N, N >> 1, N >> 1, 201), grain2 = vnoise(N, N >> 3, N >> 3, 202), tone = fbm(N, 4, 5, 211), oil = fbm(N, 8, 5, 221), patch = fbm(N, 3, 3, 231), crack = fbm(N, 12, 4, 241); await tick();
    const slab = N / 4;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, jx = Math.min(x % slab, slab - x % slab), jy = Math.min(y % slab, slab - y % slab), j = Math.min(jx, jy);
      const joint = j < 1.2 ? 1 : j < 2.5 ? .4 : 0, sid = ((x / slab | 0) * 7 + (y / slab | 0) * 13) % 5;
      const agg = Math.pow(grain[i], 4) * .6 + grain2[i] * .4, pm = sstep(.62, .66, patch[i]) * (sid === 2 ? 1 : 0);
      const om = sstep(.7, .8, oil[i]), cr = sstep(.485, .5, crack[i]) * (1 - sstep(.5, .515, crack[i])) * .8;
      h[i] = agg * .5 - joint * .5 - cr * .3 + pm * .06;
      let v = .55 + (tone[i] - .5) * .12 + (agg - .35) * .1 + (sid - 2) * .012 - pm * .06;
      v *= 1 - om * .35; v *= 1 - joint * .22 - cr * .25;
      alb[i * 3] = sat(v * 1.02); alb[i * 3 + 1] = sat(v * .99); alb[i * 3 + 2] = sat(v * .94);
      rough[i] = sat(.9 - om * .45 + joint * .05);
    }
    await tick(); const hb = blur(h, N, 2);
    for (let i = 0; i < n; i++) ao[i] = sat(1 - Math.max(0, hb[i] - h[i]) * 2.5);
    return bake(T, R, N, { h, alb, rough, ao }, { name: 'yard_concrete', normalStrength: 5 });
  }
  /* World-space macro variation so a repeating concrete tile never reads as a grid from the air. */
  const yardShader = s => {
    s.vertexShader = 'varying vec3 vYw;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vYw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = 'varying vec3 vYw;\nfloat yh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nfloat yn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(yh(i),yh(i+vec2(1,0)),f.x),mix(yh(i+vec2(0,1)),yh(i+vec2(1,1)),f.x),f.y);}\n' +
      s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n { vec2 w = vYw.xz; float m = yn(w*.011)*.55 + yn(w*.043)*.3 + yn(w*.17)*.15; float st = smoothstep(.70,.86, yn(w*.021+11.)); float dr = smoothstep(.6,.9, yn(w*.006+3.)); diffuseColor.rgb *= mix(.78, 1.14, m) * (1. - st*.22) * mix(1., .86, dr); }');
  };

  /* Hull paint scheme, drawn per pixel instead of from the loft's vertex colours (its rows are metres apart, so
   * the old boot-top smeared over several metres). Heights are the hull's own Y in metres, design waterline at 0:
   * red-oxide anti-fouling below -1.2 m, black boot-top from -1.2 to +1.0 m, haze grey above. On top of that:
   * rust runoff streaks under the deck edge and scuppers, a faint scum line above the boot-top, and fouling mottle
   * on the bottom. Colours are linear-light. */
  const HULL_PAINT = { boot: [-1.2, 1.0], grey: [.182, .210, .228], black: [.011, .012, .014], red: [.20, .034, .024] };
  const hullShader = s => {
    const P = HULL_PAINT, v3 = c => `vec3(${c.map(x => x.toFixed(3)).join(',')})`;
    s.vertexShader = 'varying vec3 vHo;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vHo = position;');
    s.fragmentShader = 'varying vec3 vHo;\nfloat hh(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}\nfloat hn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hh(i),hh(i+vec2(1,0)),f.x),mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x),f.y);}\n' +
      s.fragmentShader.replace('#include <color_fragment>', `{
  float y = vHo.y, x = vHo.x, e = fwidth(y) * 1.5 + .02;
  float above = smoothstep(${P.boot[1].toFixed(2)} - e, ${P.boot[1].toFixed(2)} + e, y), below = 1. - smoothstep(${P.boot[0].toFixed(2)} - e, ${P.boot[0].toFixed(2)} + e, y);
  vec3 c = mix(${v3(P.black)}, ${v3(P.grey)}, above);
  c = mix(c, ${v3(P.red)} * mix(.8, 1.1, hn(vec2(x * .35, y * .6))), below);
  // runoff: thin vertical streaks hanging from the deck edge, longer and browner every few frames
  float col = hn(vec2(x * 1.7, 0.)), len = mix(3., 14., hn(vec2(x * .23, 5.)));
  float top = 17.5, k = clamp((top - y) / len, 0., 1.);
  float streak = smoothstep(.62, .9, col) * (1. - k) * above;
  c = mix(c, c * vec3(.62, .55, .48), streak * .8);
  // broad weathering: paint is never one flat grey from bow to stern
  c *= mix(.86, 1.08, hn(vec2(x * .045, y * .09)));
  // scum line just above the boot-top
  float scum = exp(-pow((y - ${P.boot[1].toFixed(2)} - .25) / .22, 2.)) * above;
  c = mix(c, vec3(.05, .055, .04), scum * .5);
  diffuseColor.rgb *= c / ${v3(P.grey)} * .9;
}`);
  };

  /* ---- PBR set 3: welded bar grating for catwalks (alpha-tested). Tile = 1 m. */
  async function texGrating(T, R, N) {
    const n = N * N, h = new Float32Array(n), alb = new Float32Array(n * 3), rough = new Float32Array(n), metal = new Float32Array(n), alpha = new Float32Array(n);
    const rustN = fbm(N, 8, 4, 201), px = N; // 1 m tile
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = y * N + x, bx = (x % (px * .0333)) / (px * .0333), by = (y % (px * .1)) / (px * .1); // 33 mm bearing bars, 100 mm cross bars
      const bear = bx < .17, cross = by < .08, solid = bear || cross;
      alpha[i] = solid ? 1 : 0;
      h[i] = bear ? 1 - Math.abs(bx - .085) * 4 : cross ? .8 : 0;
      const ru = sstep(.6, .75, rustN[i]);
      const v = .42 + (rustN[i] - .5) * .1;
      alb[i * 3] = sat(v * (1 - ru) + ru * .36); alb[i * 3 + 1] = sat(v * (1 - ru) + ru * .22); alb[i * 3 + 2] = sat(v * 1.03 * (1 - ru) + ru * .14);
      rough[i] = sat(.5 + ru * .35); metal[i] = .6 * (1 - ru);
    }
    return bake(T, R, N, { h, alb, rough, metal, alpha }, { name: 'catwalk_grating', normalStrength: 3 });
  }

  /* ---- Whole-deck wear overlay (one texture over the 350 m x 100 m deck).
   * Breaks up tiling: tyre scuffs concentrated in the landing area, fuel staining at the
   * catapult starts and parking rows, salt haze at the deck edge, coating patch repairs. */
  function texDeckWear(T, R, DK, lines) {
    const W = 2048, H = 586, P = (x, z) => [(x + 175) / 350 * W, (1 - (z + 50) / 100) * H];
    const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const r = rng(9001);
    g.clearRect(0, 0, W, H);
    // coating patch repairs: slightly different tone rectangles
    for (let i = 0; i < 26; i++) { const [x, y] = P(-160 + r() * 320, -40 + r() * 70); g.fillStyle = `rgba(${r() < .5 ? '20,22,24' : '90,92,92'},${.025 + r() * .035})`; g.fillRect(x, y, 30 + r() * 120, 10 + r() * 40) }
    // tyre scuffs along the landing area centreline
    const [a0, a1] = lines.land;
    for (let i = 0; i < 900; i++) {
      const t = Math.pow(r(), 1.6), x = a0[0] + (a1[0] - a0[0]) * t, z = a0[1] + (a1[1] - a0[1]) * t + (r() - .5) * 14 * (1 - t * .5);
      const [px, py] = P(x, z), len = 10 + r() * 60, ang = Math.atan2(-(a1[1] - a0[1]), a1[0] - a0[0]) + (r() - .5) * .06;
      g.strokeStyle = `rgba(8,8,8,${.06 + r() * .16})`; g.lineWidth = .8 + r() * 2.2; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(ang) * len, py + Math.sin(ang) * len); g.stroke();
    }
    // fuel / hydraulic stains at catapult starts, parking rows and fuelling stations
    const blot = (x, z, rad, a) => { const [px, py] = P(x, z), gr = g.createRadialGradient(px, py, 0, px, py, rad); gr.addColorStop(0, `rgba(12,10,8,${a})`); gr.addColorStop(.6, `rgba(20,16,10,${a * .5})`); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.beginPath(); g.ellipse(px, py, rad, rad * (.5 + r() * .5), r() * 3, 0, 7); g.fill() };
    lines.cats.forEach(([p]) => { for (let k = 0; k < 6; k++)blot(p[0] - 2 + r() * 10, p[1] + (r() - .5) * 6, 6 + r() * 14, .18 + r() * .2) });
    for (let i = 0; i < 60; i++) { const x = -150 + r() * 290, z = (r() < .5 ? 22 + r() * 10 : -24 - r() * 10); blot(x, z, 3 + r() * 9, .08 + r() * .18) }
    // salt haze toward the deck edge
    g.save(); g.beginPath(); DK.forEach((p, i) => { const [x, y] = P(...p); i ? g.lineTo(x, y) : g.moveTo(x, y) }); g.closePath(); g.lineWidth = 40; g.strokeStyle = 'rgba(205,205,195,.07)'; g.stroke(); g.lineWidth = 14; g.strokeStyle = 'rgba(215,215,205,.08)'; g.stroke(); g.restore();
    for (let i = 0; i < 1600; i++) { const e = DK[(r() * DK.length) | 0], f = DK[(DK.indexOf(e) + 1) % DK.length], t = r(), x = e[0] + (f[0] - e[0]) * t, z = e[1] + (f[1] - e[1]) * t; const [px, py] = P(x, z); g.fillStyle = `rgba(220,220,210,${r() * .12})`; g.fillRect(px + (r() - .5) * 30, py + (r() - .5) * 30, 1 + r() * 3, 1 + r() * 3) }
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = Math.min(16, R.capabilities.getMaxAnisotropy()); t.name = 'deck_wear_overlay';
    t.repeat.set(1 / 350, 1 / 100); t.offset.set(.5, .5); // deck cap UVs are in metres
    return t;
  }

  /* ------------------------------------------------------------- geometry */
  // Merge simple BufferGeometries (position/normal/uv[/uv2], indexed or not) with optional matrices.
  function merge(T, parts) {
    let nv = 0, ni = 0; const ps = parts.map(([g, m]) => { const q = g.index ? g : g; return [q, m] });
    ps.forEach(([g]) => { nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count });
    const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx = new Uint32Array(ni);
    let vo = 0, io = 0; const v = new T.Vector3(), nm = new T.Matrix3();
    ps.forEach(([g, m]) => {
      const P = g.attributes.position, Nn = g.attributes.normal, U = g.attributes.uv; if (m) nm.getNormalMatrix(m);
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i); if (m) v.applyMatrix4(m); pos.set([v.x, v.y, v.z], (vo + i) * 3);
        if (Nn) { v.fromBufferAttribute(Nn, i); if (m) v.applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3) }
        if (U) { uv[(vo + i) * 2] = U.getX(i); uv[(vo + i) * 2 + 1] = U.getY(i) }
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + vo; else for (let i = 0; i < P.count; i++) idx[io++] = i + vo;
      vo += P.count;
    });
    const out = new T.BufferGeometry();
    out.setAttribute('position', new T.BufferAttribute(pos, 3)); out.setAttribute('normal', new T.BufferAttribute(nor, 3)); out.setAttribute('uv', new T.BufferAttribute(uv, 2)); out.setIndex(new T.BufferAttribute(idx, 1)); out.setAttribute('uv2', out.attributes.uv);
    out.computeBoundingSphere(); out.computeBoundingBox(); return out;
  }
  const withUV2 = g => { if (g.attributes.uv && !g.attributes.uv2) g.setAttribute('uv2', g.attributes.uv); return g };
  // Planar world-metre UVs from the dominant normal axis (for boxes, plates, trim).
  function worldUV(g, tile, m) {
    const P = g.attributes.position, Nn = g.attributes.normal, uv = new Float32Array(P.count * 2), v = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i); if (m) v.applyMatrix4(m); n.fromBufferAttribute(Nn, i);
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      let u, w; if (ay >= ax && ay >= az) { u = v.x; w = v.z } else if (ax >= az) { u = v.z; w = v.y } else { u = v.x; w = v.y }
      uv[i * 2] = u / tile; uv[i * 2 + 1] = w / tile;
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('uv2', g.attributes.uv); return g;
  }
  // Box with all twelve edges beveled (radius r), via a rounded-rectangle extrusion.
  function bevelBox(T, w, h, d, r = .06) {
    r = Math.min(r, w / 4, d / 4, h / 4); const rr = r * .5, W = w / 2 - rr, D = d / 2 - rr, c = Math.max(.001, r - rr); // inner outline; the bevel adds rr all round
    const s = new T.Shape();
    s.moveTo(-W + c, -D); s.lineTo(W - c, -D); s.quadraticCurveTo(W, -D, W, -D + c); s.lineTo(W, D - c); s.quadraticCurveTo(W, D, W - c, D); s.lineTo(-W + c, D); s.quadraticCurveTo(-W, D, -W, D - c); s.lineTo(-W, -D + c); s.quadraticCurveTo(-W, -D, -W + c, -D);
    const g = new T.ExtrudeGeometry(s, { depth: Math.max(.001, h - 2 * rr), bevelEnabled: true, bevelThickness: rr, bevelSize: rr, bevelOffset: 0, bevelSegments: 2, curveSegments: 3 });
    g.rotateX(-Math.PI / 2); g.translate(0, -(h - 2 * rr) / 2, 0); // extrusion along +y, centred
    g.computeVertexNormals();
    return g;
  }
  // Ribbon of quads along a polyline, lying flat at height y. Optional dash [on, off] in metres.
  function ribbon(pts, width, y, dash, tile = 3) {
    const pos = [], uv = [], idx = []; let n = 0;
    const quad = (a, b) => {
      const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 1e-4) return; const nx = -dz / L * width / 2, nz = dx / L * width / 2;
      const q = [[a[0] + nx, a[1] + nz], [a[0] - nx, a[1] - nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz]];
      q.forEach(([x, z]) => { pos.push(x, y, z); uv.push(x / tile, z / tile) }); idx.push(n, n + 2, n + 1, n + 1, n + 2, n + 3); n += 4;
    };
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (!dash) { quad(a, b); continue }
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s < L; s += dash[0] + dash[1]) { const e = Math.min(L, s + dash[0]), f0 = s / L, f1 = e / L; quad([a[0] + (b[0] - a[0]) * f0, a[1] + (b[1] - a[1]) * f0], [a[0] + (b[0] - a[0]) * f1, a[1] + (b[1] - a[1]) * f1]) }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx); g.setAttribute('uv2', g.attributes.uv); return g;
  }
  // Tube between two points (rails, stanchions, conduits).
  function tube(T, a, b, r, seg = 8) {
    const A = new T.Vector3(...a), B = new T.Vector3(...b), L = A.distanceTo(B), g = new T.CylinderGeometry(r, r, L, seg, 1, true);
    const m = new T.Matrix4(), q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    m.compose(A.clone().add(B).multiplyScalar(.5), q, new T.Vector3(1, 1, 1)); return [g, m];
  }
  const boxAt = (T, w, h, d, x, y, z, ry = 0) => [new T.BoxGeometry(w, h, d), new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(0, ry, 0)), new T.Vector3(1, 1, 1))];
  function inPoly(x, z, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c } return c }
  function distSeg(px, pz, a, b) { const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / (dx * dx + dz * dz))); return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t) }
  // Inset a closed polygon by d (inward), offsetting each vertex along its bisector.
  function inset(poly, d) {
    const n = poly.length, area = poly.reduce((s, p, i) => { const q = poly[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1] }, 0), sg = area > 0 ? 1 : -1;
    return poly.map((p, i) => { const a = poly[(i - 1 + n) % n], b = poly[(i + 1) % n];
      const n1 = norm2([-(p[1] - a[1]) * sg, (p[0] - a[0]) * sg]), n2 = norm2([-(b[1] - p[1]) * sg, (b[0] - p[0]) * sg]), m = norm2([n1[0] + n2[0], n1[1] + n2[1]]), k = d / Math.max(.3, m[0] * n1[0] + m[1] * n1[1]);
      return [p[0] - m[0] * k, p[1] - m[1] * k] });
  }
  const norm2 = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l] };
  // Trim a segment to the part inside the polygon, at least `margin` from its edge.
  function clip([a, b], poly, margin) {
    let s0 = null, s1 = null; for (let i = 0; i <= 400; i++) { const f = i / 400, x = a[0] + (b[0] - a[0]) * f, z = a[1] + (b[1] - a[1]) * f; if (inPoly(x, z, poly) && edgeDist(x, z, poly) > margin) { if (s0 === null) s0 = f; s1 = f } }
    if (s0 === null) return [a, a]; const at = f => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]; return [at(s0), at(s1)];
  }
  const edgeDist = (x, z, poly) => { let d = 1e9; for (let i = 0; i < poly.length; i++)d = Math.min(d, distSeg(x, z, poly[i], poly[(i + 1) % poly.length])); return d };

  /* ===================================================================== install */
  HD.install = async function (ctx) {
    const T = THREE, { R, sc, cam, ctl, host, DK, DY } = ctx;
    HD.ctx = ctx; const t0 = performance.now(), say = m => { HD.log.push(m); if (ctx.status) ctx.status(m) };
    // Quality: 2K maps where the device can afford them, 1K on small or low-memory devices.
    const low = (navigator.deviceMemory && navigator.deviceMemory <= 4) || Math.min(screen.width, screen.height) < 700 || R.capabilities.maxTextureSize < 4096;
    const N = HD.quality = low ? 1024 : 2048;
    const aniso = Math.min(16, R.capabilities.getMaxAnisotropy());

    /* ---------- 1. sky, image-based light, haze */
    let sky = null, envRT = null, skyGain = { value: 1 };
    if (T.Sky) {
      sky = new T.Sky(); sky.scale.setScalar(4200); sky.name = 'sky_physical';
      const u = sky.material.uniforms; u.turbidity.value = 7.5; u.rayleigh.value = 1.4; u.mieCoefficient.value = .0045; u.mieDirectionalG.value = .82; u.sunPosition.value.copy(ctx.sunDir);
      u.skyGain = skyGain;
      sky.material.fragmentShader = sky.material.fragmentShader.replace('gl_FragColor = vec4( retColor, 1.0 );', 'gl_FragColor = vec4( retColor * skyGain, 1.0 );').replace('uniform vec3 up;', 'uniform vec3 up;\nuniform float skyGain;');
      sky.material.needsUpdate = true;
      // Bake an environment map from the sky (plus a warm ground plane), then use it for image-based light.
      const envScene = new T.Scene(), eSky = new T.Sky(); eSky.scale.setScalar(60); eSky.material = sky.material; envScene.add(eSky);
      const ground = new T.Mesh(new T.CircleGeometry(80, 24), new T.MeshBasicMaterial({ color: '#6f675c', side: T.DoubleSide })); ground.rotation.x = -Math.PI / 2; ground.position.y = -3; envScene.add(ground);
      skyGain.value = .2; const pm = new T.PMREMGenerator(R); envRT = pm.fromScene(envScene, .02); pm.dispose(); skyGain.value = .3;
      sc.environment = envRT.texture;
      ctx.skyMesh.visible = false; sc.add(sky);
      if (ctx.hemi) ctx.hemi.intensity = .32; if (ctx.fill) ctx.fill.intensity = .18;
      ctx.sun.intensity = 2.1; ctx.sun.color.set('#ffe2bd');
    }
    const haze = new T.FogExp2('#cdbda5', .00042); sc.fog = haze;
    HD.exposure = R.toneMappingExposure = .92; R.physicallyCorrectLights = false;
    say('Sky and image-based light ready');

    /* ---------- 2. PBR texture sets */
    say(`Authoring PBR materials at ${N} px…`);
    const deckTx = await texNonSkid(T, R, N); await tick();
    const paintTx = await texPaint(T, R, N); await tick();
    const grateTx = await texGrating(T, R, Math.min(1024, N));
    if (ctx.yard) { // shipyard concrete: keep each material's tint and tiling, swap in the PBR set and break up the repeat
      const cTx = await texConcrete(T, R, Math.min(1024, N));
      ctx.yard.forEach(m => { if (!m) return; const rep = m.map ? m.map.repeat.clone() : new T.Vector2(1, 1);
        const cl = t => { const c = t.clone(); c.needsUpdate = true; c.repeat.copy(rep); return c };
        m.map = cl(cTx.map); m.normalMap = cl(cTx.normalMap); m.normalScale = new T.Vector2(.8, .8); m.roughnessMap = cl(cTx.orm); m.onBeforeCompile = yardShader; m.needsUpdate = true });
      await tick();
    }
    const tile = (t, s) => { [t.map, t.normalMap, t.orm].forEach(x => x.repeat.set(1 / s, 1 / s)) };
    const pbr = (tx, o = {}) => { const m = new T.MeshStandardMaterial({ map: tx.map, normalMap: tx.normalMap, aoMap: tx.orm, roughnessMap: tx.orm, metalnessMap: tx.orm, roughness: 1, metalness: 1, aoMapIntensity: 1, envMapIntensity: 1, ...o }); m.name = o.name || tx.map.name.replace('_baseColor', ''); return m };

    // The deck's cap UVs are already in metres; the non-skid tile is 3 m.
    const deckMat = pbr(deckTx, { name: 'deck_nonskid', normalScale: new T.Vector2(1.1, 1.1) }); tile(deckTx, 3);
    // Paint sets: island haze grey, hull (vertex colours carry the boot-topping and anti-fouling).
    const paintIsl = pbr(paintTx, { name: 'paint_haze_grey', color: new T.Color('#7e868b') });
    const paintTrim = pbr(paintTx, { name: 'paint_haze_grey_dark', color: new T.Color('#6f777c') });
    const paintHull = pbr(paintTx, { name: 'paint_hull', vertexColors: true, side: T.DoubleSide });
    tile(paintTx, 4);
    const grateMat = pbr(grateTx, { name: 'catwalk_grating', alphaTest: .5, transparent: false, side: T.DoubleSide }); [grateTx.map, grateTx.normalMap, grateTx.orm].forEach(x => x.repeat.set(1, 1));
    const steelMat = new T.MeshStandardMaterial({ name: 'galvanised_steel', color: '#8d9398', roughness: .42, metalness: .9, normalMap: paintTx.normalMap, normalScale: new T.Vector2(.3, .3) });
    const railMat = new T.MeshStandardMaterial({ name: 'rail_paint', color: '#9aa1a5', roughness: .5, metalness: .25 });
    const darkMat = new T.MeshStandardMaterial({ name: 'recess_dark_steel', color: '#202427', roughness: .45, metalness: .8 });
    const glassMat = new T.MeshStandardMaterial({ name: 'bridge_glass', color: '#0b161d', roughness: .04, metalness: .1, envMapIntensity: 1.6 });
    const lensMat = new T.MeshStandardMaterial({ name: 'lamp_lens', color: '#fff6e0', emissive: '#ffe9bf', emissiveIntensity: .9, roughness: .2, metalness: 0 });
    const gasketMat = new T.MeshStandardMaterial({ name: 'door_gasket', color: '#161616', roughness: .9, metalness: 0 });
    say('PBR materials ready');
    await tick();

    const hdRoot = new T.Group(); hdRoot.name = 'CVN_HD'; sc.add(hdRoot);
    const groups = { deck: new T.Group(), edge: new T.Group(), island: new T.Group(), fx: new T.Group() };
    Object.entries(groups).forEach(([k, g]) => { g.name = 'hd_' + k; hdRoot.add(g) });
    const tag = (o, name, conf, note) => { o.name = name; o.userData = { hd: true, confidence: conf, note: note || '' }; return o };
    const shadow = (m, c = true, r = true) => { m.castShadow = c; m.receiveShadow = r; return m };

    /* ---------- 3. flight deck surface and markings */
    const deck = ctx.deck, dgeo = ctx.dgeo; withUV2(dgeo);
    deck.material = [deckMat, paintTrim]; ctx.orig.set(deck, deck.material);
    const L = ctx.lines; // marking geometry from the existing twin's deck plan (metres)
    const markY = DY + .004;
    const paintMark = c => new T.MeshStandardMaterial({ name: 'marking_' + c, color: c, roughness: .62, metalness: 0, map: deckTx.map, normalMap: deckTx.normalMap, normalScale: new T.Vector2(.55, .55), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, side: T.DoubleSide });
    // The paint takes the non-skid's grain; lighten the map so the line colour reads true.
    const whiteM = paintMark('#f4f3ea'), yellowM = paintMark('#e8b724'), greyM = paintMark('#8d969b');
    [whiteM, yellowM, greyM].forEach(m => { m.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', '#ifdef USE_MAP\n vec4 texelColor = texture2D( map, vUv ); texelColor = mapTexelToLinear( texelColor ); diffuseColor.rgb *= clamp(texelColor.rgb*3.6,0.55,1.0);\n#endif') }; m.customProgramCacheKey = () => 'hdmark' });
    const mk = (geo, mat, name) => { const m = tag(new T.Mesh(geo, mat), name, 'from-twin'); m.receiveShadow = true; m.renderOrder = 2; groups.deck.add(m); return m };
    // deck-edge line, landing-area centreline (dashed), landing-area edge lines, elevator / parking boxes
    const ins = inset(DK, .7); mk(ribbon([...ins, ins[0]], .3, markY, null), whiteM, 'mark_deck_edge');
    mk(ribbon(L.land, .45, markY, [6.8, 5.1]), whiteM, 'mark_landing_centreline');
    L.landEdges = L.landEdges.map(p => clip(p, DK, 1)); L.landEdges.forEach((p, i) => mk(ribbon(p, .3, markY), yellowM, 'mark_landing_edge_' + i));
    L.boxes.forEach((b, i) => mk(ribbon([...b, b[0]], .3, markY, [2.4, 1.7]), yellowM, 'mark_parking_box_' + i));
    // catapult tracks: recessed slot with steel edge strips (replaces the painted grey bands)
    const catG = [], catEdge = []; darkMat.side = steelMat.side = T.DoubleSide;
    L.cats.forEach(([a, b]) => { catG.push([ribbon([a, b], .26, DY + .003), null]); const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz), nx = -dz / l, nz = dx / l; [-1, 1].forEach(s => catEdge.push([ribbon([[a[0] + nx * .2 * s, a[1] + nz * .2 * s], [b[0] + nx * .2 * s, b[1] + nz * .2 * s]], .1, DY + .005), null])) });
    mk(merge(T, catG), darkMat, 'catapult_track_slots'); mk(merge(T, catEdge), steelMat, 'catapult_track_edge_strips');
    // hull number on the bow, as on the existing deck plan
    const numC = document.createElement('canvas'); numC.width = 1024; numC.height = 512; { const g = numC.getContext('2d'); g.fillStyle = '#fff'; g.font = 'bold 400px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillText('78', 512, 400) }
    const numT = new T.CanvasTexture(numC); numT.encoding = T.sRGBEncoding; numT.anisotropy = aniso;
    const numM = new T.MeshStandardMaterial({ name: 'marking_hull_number', color: '#efeee6', map: numT, transparent: true, roughness: .62, normalMap: deckTx.normalMap, normalScale: new T.Vector2(.5, .5), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, depthWrite: false, side: T.DoubleSide });
    const numGeo = new T.PlaneGeometry(52, 26); numGeo.rotateX(-Math.PI / 2); numGeo.rotateY(-Math.PI / 2);
    const num = mk(numGeo, numM, 'mark_hull_number'); num.position.set(L.number[0], markY, L.number[1]); num.renderOrder = 3;
    // whole-deck wear overlay (tyre scuffs, fuel stains, salt haze, patch repairs)
    const wearT = texDeckWear(T, R, DK, L);
    const wearM = new T.MeshStandardMaterial({ name: 'deck_wear_overlay', map: wearT, transparent: true, depthWrite: false, roughness: .45, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2, side: T.DoubleSide });
    const wearGeo = new T.ShapeGeometry(new T.Shape(DK.map(p => new T.Vector2(p[0], p[1])))); wearGeo.rotateX(Math.PI / 2); wearGeo.scale(1, 1, 1);
    // ShapeGeometry UVs are shape coordinates (metres), like the deck cap
    { const P = wearGeo.attributes.position; for (let i = 0; i < P.count; i++) { P.setY(i, DY + .002) } wearGeo.computeVertexNormals(); const nn = wearGeo.attributes.normal; for (let i = 0; i < nn.count; i++)nn.setXYZ(i, 0, 1, 0) }
    const wear = mk(wearGeo, wearM, 'deck_wear_overlay'); wear.renderOrder = 1;
    // deck-edge lights along the landing-area edges (flush domes, every 12 m)
    { const pts = []; L.landEdges.forEach(([a, b]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 4; s < l; s += 12) { const f = s / l; pts.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]) } });
      const dome = new T.SphereGeometry(.09, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), ring = new T.CylinderGeometry(.14, .15, .015, 16);
      mk(merge(T, pts.map(([x, z]) => [ring, new T.Matrix4().makeTranslation(x, DY + .008, z)])), steelMat, 'deck_edge_light_rims').castShadow = false;
      mk(merge(T, pts.map(([x, z]) => [dome, new T.Matrix4().makeTranslation(x, DY + .012, z)])), lensMat, 'deck_edge_light_lenses') }
    say('Deck surface and markings ready');
    await tick();

    /* ---------- 4. tie-down fittings: near-camera instancing (near LOD), merged low-poly for export */
    const tdProfile = [[0, -.03], [.115, -.03], [.115, -.006], [.125, .002], [.165, .003], [.178, 0]].map(p => new T.Vector2(p[0], p[1]));
    const tdGeo = (seg) => { const lathe = new T.LatheGeometry(tdProfile, seg); const bar = new T.BoxGeometry(.2, .018, .03); bar.translate(0, -.012, 0); const bar2 = bar.clone(); bar2.rotateY(Math.PI / 2); return merge(T, [[lathe, null], [bar, null], [bar2, null]]) };
    const tdNear = tdGeo(20), tdLow = tdGeo(8);
    const tdMat = new T.MeshStandardMaterial({ name: 'tiedown_steel', color: '#5f6569', roughness: .55, metalness: .85 });
    const tdPts = []; { const step = 3.05; // assumed 10 ft grid (low confidence)
      for (let x = -165; x <= 172; x += step) for (let z = -48; z <= 37; z += step) {
        if (!inPoly(x, z, DK) || edgeDist(x, z, DK) < 1.6) continue;
        if (L.cats.some(([a, b]) => distSeg(x, z, a, b) < 1.3)) continue;
        if (L.wires.some(([a, b]) => distSeg(x, z, a, b) < .9)) continue;
        if (x > ctx.islBox[0] - 2 && x < ctx.islBox[1] + 2 && z > ctx.islBox[2] - 2) continue;
        tdPts.push([x, z]);
      } }
    const tdInst = new T.InstancedMesh(tdNear, tdMat, 1400); tdInst.count = 0; tdInst.receiveShadow = true; tag(tdInst, 'tiedown_fittings_near', 'representative', 'Grid spacing assumed 3.05 m'); groups.deck.add(tdInst);
    tdInst.frustumCulled = false;
    let tdLast = null; const tdM = new T.Matrix4();
    const tdUpdate = () => {
      const p = cam.position, hy = p.y - DY; if (hy > 70 || hy < -2) { tdInst.visible = false; return } tdInst.visible = groups.deck.visible;
      if (tdLast && Math.hypot(p.x - tdLast.x, p.z - tdLast.z) < 4) return; tdLast = p.clone();
      const rad = 34 + hy * 1.2; let n = 0;
      for (const [x, z] of tdPts) { if (n >= 1400) break; if (Math.abs(x - p.x) > rad || Math.abs(z - p.z) > rad) continue; tdM.makeTranslation(x, DY, z); tdInst.setMatrixAt(n++, tdM) }
      tdInst.count = n; tdInst.instanceMatrix.needsUpdate = true;
    };
    HD.exportTieDowns = () => tag(new T.Mesh(merge(T, tdPts.map(([x, z]) => [tdLow, new T.Matrix4().makeTranslation(x, DY, z)])), tdMat), 'tiedown_fittings', 'representative', 'Grid spacing assumed 3.05 m');

    /* ---------- 5. deck-edge catwalks: grating, stanchions, rails, toe boards */
    { const grate = [], posts = [], rails = [], toe = [];
      const cx0 = DK.reduce((s, p) => s + p[0], 0) / DK.length, cz0 = DK.reduce((s, p) => s + p[1], 0) / DK.length;
      DK.forEach((p, i) => {
        const q = DK[(i + 1) % DK.length], dx = q[0] - p[0], dz = q[1] - p[1], Ls = Math.hypot(dx, dz); if (Ls < 6) return;
        let nx = dz / Ls, nz = -dx / Ls; const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2; if ((mx + nx - cx0) ** 2 + (mz + nz - cz0) ** 2 < (mx - cx0) ** 2 + (mz - cz0) ** 2) { nx = -nx; nz = -nz }
        const ux = dx / Ls, uz = dz / Ls, at = (s, off) => [p[0] + ux * s + nx * off, p[1] + uz * s + nz * off];
        const y = DY - 1.4, s0 = .3, s1 = Ls - .3;
        // grating floor 2.2 m wide (as the twin's catwalk slab), centred 1.1 m outboard
        const a = at(s0, 0), b = at(s1, 0), c = at(s1, 2.2), d = at(s0, 2.2);
        const g = new T.BufferGeometry(), pos = [a, b, c, d].flatMap(([x, z]) => [x, y, z]);
        g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
        g.setAttribute('uv', new T.Float32BufferAttribute([s0, 0, s1, 0, s1, 2.2, s0, 2.2], 2)); g.setIndex([0, 2, 1, 0, 3, 2]); grate.push([g, null]);
        // support frame under the grating
        rails.push(tube(T, [...at(s0, 2.2)].flatMap((v, k) => k ? [y - .06, v] : [v]), [...at(s1, 2.2)].flatMap((v, k) => k ? [y - .06, v] : [v]), .05, 6));
        // stanchions every 1.5 m on the outboard edge, rails at 0.5 m and 1.0 m
        for (let s = s0; s <= s1 + .01; s += 1.5) { const [x, z] = at(s, 2.15); posts.push(tube(T, [x, y, z], [x, y + 1.05, z], .024, 8)) }
        [.5, 1.0].forEach(hh => { const [x0, z0] = at(s0, 2.15), [x1, z1] = at(s1, 2.15); rails.push(tube(T, [x0, y + hh, z0], [x1, y + hh, z1], hh > .9 ? .03 : .022, 10)) });
        // toe board
        const [tx0, tz0] = at(s0, 2.17), [tx1, tz1] = at(s1, 2.17), tg = new T.BoxGeometry(Ls - .6, .1, .012); const tm = new T.Matrix4().compose(new T.Vector3((tx0 + tx1) / 2, y + .05, (tz0 + tz1) / 2), new T.Quaternion().setFromEuler(new T.Euler(0, -Math.atan2(dz, dx), 0)), new T.Vector3(1, 1, 1)); toe.push([tg, tm]);
      });
      const gm = shadow(tag(new T.Mesh(merge(T, grate), grateMat), 'catwalk_grating', 'from-twin'), true, true); withUV2(gm.geometry); groups.edge.add(gm);
      groups.edge.add(shadow(tag(new T.Mesh(merge(T, posts), railMat), 'catwalk_stanchions', 'from-twin')));
      groups.edge.add(shadow(tag(new T.Mesh(merge(T, rails), railMat), 'catwalk_rails', 'from-twin')));
      groups.edge.add(shadow(tag(new T.Mesh(worldUV(merge(T, toe), 1), paintTrim), 'catwalk_toe_boards', 'from-twin')));
      if (ctx.cw) ctx.cw.visible = false;
    }
    say('Catwalks and railings ready');
    await tick();

    /* ---------- 6. island: beveled blocks, PBR paint, doors, ladders, rails, conduits, floodlights */
    const isl = ctx.isl, islBoxes = [];
    isl.children.slice().forEach(c => {
      if (!c.isMesh || !c.geometry || c.geometry.type !== 'BoxGeometry') return;
      const p = c.geometry.parameters;
      if (c.material === ctx.islMat) {
        const g = bevelBox(T, p.width, p.height, p.depth, .12); c.updateMatrix(); worldUV(g, 1, new T.Matrix4().makeTranslation(c.position.x, c.position.y, c.position.z));
        c.geometry = g; c.material = paintIsl; ctx.orig.set(c, paintIsl); tag(c, 'island_block_' + islBoxes.length, 'from-twin'); c.userData.hd = false; islBoxes.push(c);
      } else if (c.material.color && c.material.color.getHexString() === '14202a') { c.material = glassMat; ctx.orig.set(c, glassMat) }
    });
    isl.children.forEach(c => { if (c.isMesh && c.material === ctx.winMat) { c.material = glassMat; ctx.orig.set(c, glassMat) } });
    // Near detail group, attached to the island so it follows any transform. Island box faces (local):
    // block 1: x -15..15, y 0..10, z -4.5..4.5; block 2: x -11..13, y 10..18, z -4..4; block 3: x -8..12, y 18..24, z -4.5..4.5.
    const det = new T.Group(); det.name = 'island_detail_near';
    const door = (x, y, z, ry) => { // watertight door, 0.66 m x 1.68 m clear, coaming, six dogs, hinges
      const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = ry;
      const fr = [boxAt(T, .86, .08, .1, 0, 1.9, 0), boxAt(T, .86, .3, .1, 0, .15, 0), boxAt(T, .1, 1.9, .1, -.43, 1.03, 0), boxAt(T, .1, 1.9, .1, .43, 1.03, 0)];
      g.add(shadow(new T.Mesh(worldUV(merge(T, fr), 1), paintTrim)));
      const leaf = shadow(new T.Mesh(bevelBox(T, .7, 1.58, .06, .02), paintIsl)); leaf.position.set(0, 1.08, .06); worldUV(leaf.geometry, 1); g.add(leaf);
      const gas = new T.Mesh(new T.BoxGeometry(.72, 1.6, .01), gasketMat); gas.position.set(0, 1.08, .025); g.add(gas);
      const dogs = []; [[-.39, .55], [-.39, 1.08], [-.39, 1.62], [.39, .55], [.39, 1.08], [.39, 1.62]].forEach(([dx, dy]) => { dogs.push(tube(T, [dx, dy, .1], [dx, dy, .17], .012, 6)); const h = new T.BoxGeometry(.11, .018, .018); dogs.push([h, new T.Matrix4().makeTranslation(dx * .86, dy, .17)]) });
      [.45, 1.7].forEach(dy => dogs.push(tube(T, [-.4, dy, .05], [-.4, dy + .14, .05], .03, 8)));
      g.add(shadow(new T.Mesh(merge(T, dogs), steelMat)));
      tag(g, 'watertight_door', 'representative', 'Generic watertight door; position chosen, not from drawings'); det.add(g);
    };
    door(-8, 0, -4.5, Math.PI); door(6, 0, -4.5, Math.PI); door(-15, 0, 0, -Math.PI / 2); door(-11, 10, -1.5, -Math.PI / 2);
    const railRun = (pts, y0, name) => { // guard rail along a polyline at height y0: stanchions 1.5 m, rails 0.5 / 1.0 m
      const parts = []; for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s <= l + .01; s += Math.min(1.5, l / Math.max(1, Math.round(l / 1.5)))) { const x = a[0] + (b[0] - a[0]) * s / l, z = a[1] + (b[1] - a[1]) * s / l; parts.push(tube(T, [x, y0, z], [x, y0 + 1.05, z], .024, 8)) } [.5, 1.0].forEach(hh => parts.push(tube(T, [a[0], y0 + hh, a[1]], [b[0], y0 + hh, b[1]], hh > .9 ? .03 : .022, 10))) }
      const m = shadow(tag(new T.Mesh(merge(T, parts), railMat), name, 'representative')); det.add(m) };
    railRun([[-14.85, -4.35], [-14.85, 4.35], [14.85, 4.35], [14.85, -4.35], [-14.85, -4.35]], 10, 'island_rail_level1');
    railRun([[-8, -3.85], [-10.85, -3.85], [-10.85, 3.85], [-8, 3.85]], 18, 'island_rail_level2_aft');
    railRun([[-7.85, -4.35], [-7.85, 4.35], [11.85, 4.35], [11.85, -4.35], [-7.85, -4.35]], 24, 'island_rail_level3');
    // inclined ladder, level 1 roof (aft ledge) to level 2 roof, ~67 degrees, 0.7 m wide, with handrails
    { const parts = [], a = [-14.4, 10, 2.2], b = [-11.15, 18, 2.2], n = 20;
      [-1, 1].forEach(s => { parts.push(tube(T, [a[0], a[1], a[2] + s * .36], [b[0], b[1], b[2] + s * .36], .035, 8)); parts.push(tube(T, [a[0] + .15, a[1] + .95, a[2] + s * .42], [b[0] + .15, b[1] + .95, b[2] + s * .42], .022, 8)) });
      for (let i = 1; i < n; i++) { const f = i / n, x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; parts.push([new T.BoxGeometry(.18, .03, .7), new T.Matrix4().makeTranslation(x, y, a[2])]) }
      det.add(shadow(tag(new T.Mesh(merge(T, parts), steelMat), 'island_inclined_ladder', 'representative'))) }
    // vertical ladder (rungs) on the outboard end, block 3 roof access
    { const parts = []; [-.22, .22].forEach(dz => parts.push(tube(T, [12.12, 18, dz], [12.12, 25.1, dz], .025, 6))); for (let y = 18.3; y < 24.9; y += .3) parts.push(tube(T, [12.12, y, -.22], [12.12, y, .22], .014, 6));
      det.add(shadow(tag(new T.Mesh(merge(T, parts), steelMat), 'island_vertical_ladder', 'representative'))) }
    // cable conduits on the inboard faces, with brackets every 1.2 m
    { const parts = []; [[10.2, .4, 9.6, -4.56], [9, 10.3, 17.6, -4.06]].forEach(([x, y0, y1, z]) => { for (let k = 0; k < 4; k++) parts.push(tube(T, [x + k * .09, y0, z - .06], [x + k * .09, y1, z - .06], .035, 8)); for (let y = y0 + .3; y < y1; y += 1.2) parts.push([new T.BoxGeometry(.46, .05, .1), new T.Matrix4().makeTranslation(x + .135, y, z - .03)]) });
      // horizontal run along block 1 under the level-1 rail
      for (let k = 0; k < 3; k++) parts.push(tube(T, [-14.5, 9.2 - k * .09, -4.56], [14.5, 9.2 - k * .09, -4.56], .03, 8));
      for (let x = -14; x < 14.5; x += 1.2) parts.push([new T.BoxGeometry(.05, .3, .1), new T.Matrix4().makeTranslation(x, 9.1, -4.53)]);
      det.add(shadow(tag(new T.Mesh(worldUV(merge(T, parts), 1), paintTrim), 'island_cable_conduits', 'representative'))) }
    // floodlights on the level-1 roof corners, aimed at the deck: housing, lens, yoke, plus a SpotLight each
    const lamps = [];
    [[-14, -4], [14, -4], [-2, -4]].forEach(([x, z], i) => {
      const g = new T.Group(); g.position.set(x, 10.45, z); g.rotation.set(-.55, 0, 0);
      const housing = new T.Mesh(new T.CylinderGeometry(.2, .26, .34, 16), darkMat); housing.rotation.x = Math.PI / 2; g.add(shadow(housing));
      const lens = new T.Mesh(new T.CircleGeometry(.19, 20), lensMat); lens.position.z = -.175; lens.rotation.y = Math.PI; g.add(lens);
      const yoke = new T.Mesh(merge(T, [tube(T, [-.3, 0, 0], [-.3, -.45, 0], .02, 6), tube(T, [.3, 0, 0], [.3, -.45, 0], .02, 6), tube(T, [-.3, 0, 0], [.3, 0, 0], .02, 6)]), steelMat); g.add(yoke);
      tag(g, 'island_floodlight_' + i, 'representative'); det.add(g);
      const sl = new T.SpotLight('#ffe3b8', .55, 90, .62, .6, 1.4); sl.position.set(x, 10.4, z - .2); const tg = new T.Object3D(); tg.position.set(x * .6, -10, -26); det.add(sl, tg); sl.target = tg; sl.castShadow = false; lamps.push(sl);
    });
    const lod = new T.LOD(); lod.name = 'island_LOD'; lod.addLevel(det, 0); lod.addLevel(new T.Group(), 160); isl.add(lod);
    groups.island.userData.lod = lod;
    say('Island detail ready');
    await tick();

    /* ---------- 7. hull: world-scale paint UVs over the existing loft (shape unchanged) */
    { const g = ctx.hull.geometry, P = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / 2, P.getY(i) / 2); uv.needsUpdate = true; withUV2(g);
      paintHull.vertexColors = false; paintHull.color.setRGB(...HULL_PAINT.grey); paintHull.onBeforeCompile = hullShader; paintHull.extensions = { derivatives: true }; paintHull.needsUpdate = true;
      ctx.hull.material = paintHull; ctx.orig.set(ctx.hull, paintHull);
      // hull uses 8 m plate tiles: UVs are in half-metres against a 4 m tile, i.e. 8 m per repeat
    }
    // Liferaft canisters and sponsons: keep geometry, give them real materials
    if (ctx.lr) ctx.lr.material = new T.MeshStandardMaterial({ name: 'liferaft_canister', color: '#e9ece8', roughness: .5, metalness: 0, normalMap: paintTx.normalMap, normalScale: new T.Vector2(.25, .25) });

    const EYE = 1.7;
    /* ---------- 8. sun shadow that tightens around the viewer; salt spray */
    const sun = ctx.sun, sh = sun.shadow, far0 = { ...sh.camera }; const far = { left: far0.left, right: far0.right, top: far0.top, bottom: far0.bottom, near: far0.near, far: far0.far };
    const sunDir = ctx.sunDir.clone().normalize(); let shadowNear = false; HD.shadowNear = false; const snap = new T.Vector3();
    const shadowTick = () => {
      const tgt = HD.walking ? cam.position : ctl.target, d = HD.walking ? 0 : cam.position.distanceTo(ctl.target), want = d < 90;
      if (want !== shadowNear) {
        shadowNear = HD.shadowNear = want; const c = sh.camera, e = want ? 55 : null;
        if (want) Object.assign(c, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 600 }); else Object.assign(c, far);
        c.updateProjectionMatrix(); sh.bias = want ? -.0002 : -.0005; sh.normalBias = want ? .04 : .8; sh.radius = want ? 2.5 : 1;
        if (!want) { Object.assign(c, far); c.updateProjectionMatrix(); if (ctx.shadowReset) ctx.shadowReset(); else { sun.position.copy(sunDir).multiplyScalar(900); sun.target.position.set(0, 0, 0) } }
      }
      if (shadowNear) { // follow, snapped to shadow texels so edges do not crawl
        const texel = 110 / sh.mapSize.x; snap.copy(tgt); snap.x = Math.round(snap.x / texel) * texel; snap.z = Math.round(snap.z / texel) * texel; snap.y = DY;
        sun.target.position.copy(snap); sun.position.copy(snap).addScaledVector(sunDir, 300); sun.target.updateMatrixWorld();
      }
    };
    // salt spray / sea aerosol: faint drifting motes around the viewer when on deck
    const sprayRnd = window.RenderCore ? RenderCore.rng(5501) : Math.random; let sprayT = 0; // seeded, and driven by sim time, not the wall clock
    const sprayN = 380, sprayG = new T.BufferGeometry(), sprayP = new Float32Array(sprayN * 3), sprayV = new Float32Array(sprayN);
    for (let i = 0; i < sprayN; i++) { sprayP[i * 3] = 4 + sprayRnd() * 31; sprayP[i * 3 + 1] = sprayRnd() * 9; sprayP[i * 3 + 2] = (sprayRnd() - .5) * 70; sprayV[i] = .4 + sprayRnd() * .8 }
    sprayG.setAttribute('position', new T.BufferAttribute(sprayP, 3));
    const dotC = document.createElement('canvas'); dotC.width = dotC.height = 64; { const g = dotC.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64) }
    const spray = new T.Points(sprayG, new T.PointsMaterial({ map: new T.CanvasTexture(dotC), color: '#f4f1ea', size: .09, transparent: true, opacity: .32, depthWrite: false, sizeAttenuation: true }));
    spray.name = 'salt_spray'; spray.frustumCulled = false; spray.visible = false; groups.fx.add(spray);
    const sprayTick = (dt) => {
      const on = (HD.walking || cam.position.y < DY + 30 && cam.position.distanceTo(ctl.target) < 60) && HD.mode === 'physical'; spray.visible = on; if (!on) return;
      spray.position.set(cam.position.x, DY - 1, cam.position.z); sprayT += dt;
      for (let i = 0; i < sprayN; i++) { sprayP[i * 3] -= dt * 2.4 * sprayV[i]; sprayP[i * 3 + 1] += Math.sin((i + sprayT) * .7) * dt * .1; const ex = sprayP[i * 3], ey = sprayP[i * 3 + 1] - EYE - 1, ez = sprayP[i * 3 + 2]; if (sprayP[i * 3] < -35 || ex * ex + ey * ey + ez * ez < 9) { sprayP[i * 3] = 35; sprayP[i * 3 + 2] = (sprayRnd() - .5) * 70; sprayP[i * 3 + 1] = sprayRnd() * 9 } }
      sprayG.attributes.position.needsUpdate = true;
    };

    /* ---------- 9. view modes: make each one unmistakable */
    const bg = { physical: null, cutaway: new T.Color('#141a1f'), xray: new T.Color('#03111c'), thermal: new T.Color('#06060c'), logistics: null };
    const fogFor = { physical: haze, cutaway: new T.FogExp2('#141a1f', .0006), xray: new T.FogExp2('#03111c', .0011), thermal: new T.FogExp2('#06060c', .0009), logistics: new T.FogExp2('#2a2f33', .0007) };
    HD.mode = 'physical'; const base = { sun: ctx.sun.intensity, hemi: ctx.hemi ? ctx.hemi.intensity : 0, fill: ctx.fill ? ctx.fill.intensity : 0 };
    HD.onMode = m => {
      HD.mode = m; const tech = m === 'xray' || m === 'thermal';
      sc.background = bg[m] || null; if (sky) sky.visible = !bg[m]; sc.fog = fogFor[m] || haze;
      sc.environment = tech ? null : (envRT && envRT.texture);
      groups.deck.visible = groups.edge.visible = !tech; lod.visible = !tech; lamps.forEach(l => l.visible = !tech);
      // Lit geometry fades in the analytic modes while the unlit overlays (frames, heat map, flows) keep full strength.
      const k = { physical: 1, cutaway: .72, xray: .1, thermal: .08, logistics: .3 }[m] ?? 1;
      ctx.sun.intensity = base.sun * k; if (ctx.hemi) ctx.hemi.intensity = base.hemi * Math.max(k, .25); if (ctx.fill) ctx.fill.intensity = base.fill * k;
      R.toneMappingExposure = HD.exposure;
      if (ctx.fmats) ctx.fmats.forEach(f => { f.toneMapped = m !== 'logistics'; f.needsUpdate = true });
      skyGain.value = m === 'logistics' ? .12 : .3;
      if (m !== 'physical' && HD.walking) HD.exitWalk(false);
    };

    /* ---------- 10. first-person walk on the flight deck */
    const islB = ctx.islBox; // [x0,x1,z0,z1] world footprint of the island
    let yaw = 0, pitch = 0, saved = null, dragging = false, downAt = null, goal = null, obstacles = [];
    const BODY = .35, el = R.domElement, keys = ctx.keys, ray = new T.Raycaster(), ndc = new T.Vector2();
    const collectObstacles = () => {
      obstacles = []; const bb = new T.Box3();
      sc.traverse(o => {
        if (!o.isMesh || o.isInstancedMesh || o === deck || o.parent === groups.deck) return;
        let p = o; while (p) { if (!p.visible || p === groups.fx) return; p = p.parent }
        bb.setFromObject(o); if (bb.isEmpty() || bb.max.y < DY + .35 || bb.min.y > DY + 1.9) return;
        const s = bb.getSize(snap); if (s.x > 60 || s.z > 60) return; // ignore whole-ship / yard objects
        obstacles.push([bb.min.x - BODY, bb.max.x + BODY, bb.min.z - BODY, bb.max.z + BODY]);
      });
    };
    const free = (x, z) => inPoly(x, z, DK) && edgeDist(x, z, DK) > .9 && !(x > islB[0] - BODY && x < islB[1] + BODY && z > islB[2] - BODY && z < islB[3] + BODY) && !obstacles.some(b => x > b[0] && x < b[1] && z > b[2] && z < b[3]);
    const lookAt_ = new T.Vector3(); // scratch: look() runs on every drag and turn, so it must not allocate
    const look = () => { lookAt_.set(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw)).add(cam.position); cam.lookAt(lookAt_) };
    HD.walk = (o = {}) => {
      if (HD.mode !== 'physical' && ctx.setMode) { ctx.setMode('physical') }
      if (!HD.walking) saved = { pos: cam.position.clone(), tgt: ctl.target.clone(), near: cam.near, fov: cam.fov, min: ctl.minDistance };
      HD.walking = true; ctl.enabled = false; ctl.autoRotate = false; cam.near = .05; cam.fov = 62; cam.updateProjectionMatrix();
      const st = o.at || [-88, 10]; cam.position.set(st[0], DY + EYE, st[1]); yaw = o.yaw ?? .42; pitch = o.pitch ?? -.05; look();
      collectObstacles(); goal = null; tdLast = null; el.focus(); const tour = host.parentElement.querySelector('details.twwp'); if (tour) tour.open = false; ctx.onWalk && ctx.onWalk(true);
    };
    HD.exitWalk = (restore = true) => {
      if (!HD.walking) return; HD.walking = false; ctl.enabled = true; cam.near = saved ? saved.near : .5; cam.fov = saved ? saved.fov : 48; cam.updateProjectionMatrix();
      // leave the orbit camera looking where the walker was looking
      const f = lookAt_.set(Math.cos(yaw), 0, Math.sin(yaw)); ctl.target.copy(cam.position).addScaledVector(f, 20); ctl.target.y = DY;
      if (restore) { cam.position.addScaledVector(f, -14); cam.position.y += 8 }
      const tour = host.parentElement.querySelector('details.twwp'); if (tour) tour.open = true;
      ctx.onWalk && ctx.onWalk(false);
    };
    let lastP = null; el.addEventListener('pointerdown', e => { if (!HD.walking) return; dragging = true; downAt = [e.clientX, e.clientY]; lastP = [e.clientX, e.clientY]; el.setPointerCapture && el.setPointerCapture(e.pointerId) });
    el.addEventListener('pointermove', e => { if (!HD.walking || !dragging) return; const mxp = e.clientX - lastP[0], myp = e.clientY - lastP[1]; lastP = [e.clientX, e.clientY]; yaw += mxp * .0032; pitch = Math.max(-1.35, Math.min(1.35, pitch - myp * .0032)); look() });
    el.addEventListener('pointerup', e => {
      if (!HD.walking) return; dragging = false; if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
      const b = el.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); ray.setFromCamera(ndc, cam);
      const hit = ray.intersectObject(deck, false)[0]; if (hit && hit.distance < 250) goal = [hit.point.x, hit.point.z];
    });
    let shift = false; addEventListener('keydown', e => { shift = e.shiftKey; if (HD.walking && e.key === 'Escape') { HD.exitWalk(); e.stopPropagation() } }, true); addEventListener('keyup', e => shift = e.shiftKey);
    const fwd = new T.Vector3(), right = new T.Vector3();
    const walkTick = dt => {
      if (!HD.walking) return;
      const sp = (shift ? 4.2 : 1.6) * dt; let mx = 0, mz = 0;
      fwd.set(Math.cos(yaw), 0, Math.sin(yaw)); right.set(-Math.sin(yaw), 0, Math.cos(yaw));
      if (keys.has('w') || keys.has('arrowup')) { mx += fwd.x; mz += fwd.z } if (keys.has('s') || keys.has('arrowdown')) { mx -= fwd.x; mz -= fwd.z }
      if (keys.has('d')) { mx += right.x; mz += right.z } if (keys.has('a')) { mx -= right.x; mz -= right.z }
      const turn = (keys.has('arrowright') || keys.has('e') ? 1 : 0) - (keys.has('arrowleft') || keys.has('q') ? 1 : 0); if (turn) { yaw += turn * dt * 1.4; look() }
      if (mx || mz) goal = null;
      if (goal) { const dx = goal[0] - cam.position.x, dz = goal[1] - cam.position.z, d = Math.hypot(dx, dz); if (d < .3) goal = null; else { mx = dx / d; mz = dz / d; const ty = Math.atan2(dz, dx); let dy = ty - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * Math.min(1, dt * 3); look() } }
      const l = Math.hypot(mx, mz); if (l) {
        mx = mx / l * sp; mz = mz / l * sp; const p = cam.position;
        if (free(p.x + mx, p.z + mz)) { p.x += mx; p.z += mz } else if (free(p.x + mx, p.z)) p.x += mx; else if (free(p.x, p.z + mz)) p.z += mz; else goal = null;
        p.y = DY + EYE;
      }
    };

    /* ---------- 10b. framing: keep the subject clear of the tour panel.
       When the panel is open over the left of the view, the projection is shifted so the orbit target sits
       in the middle of the free area instead of behind the panel. Eases in and out; off while walking. */
    const panel = host.parentElement && host.parentElement.querySelector('.twwp');
    let frameDx = 0;
    const framingTick = (dt) => {
      const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
      let want = 0;
      if (panel && panel.open && !HD.walking && w > 720) { const pr = panel.getBoundingClientRect(), hr = host.getBoundingClientRect(); const cover = pr.right - hr.left; if (cover > 0 && cover < w * .45 && pr.bottom > hr.top + h * .4) want = cover / 2 }
      const nx = frameDx + (want - frameDx) * Math.min(1, dt * 4);
      if (Math.abs(nx - frameDx) < .25 && Math.abs(want - nx) < .25) { if (frameDx === want && (want === 0 ? !cam.view || !cam.view.enabled : cam.view && cam.view.enabled && cam.view.fullWidth === w)) return }
      frameDx = Math.abs(want - nx) < .25 ? want : nx;
      if (frameDx < .5) cam.clearViewOffset(); else cam.setViewOffset(w, h, -frameDx, 0, w, h);
    };
    HD.framing = () => frameDx;

    /* ---------- 11. per-frame */
    // update(): simulation, called at the fixed step by the twin's loop. frame(): once per drawn frame, before rendering
    // (shadow camera follow, layout reads for framing). tick() keeps the old single-call form for anything still using it.
    let frameLast = 0;
    HD.update = (dt) => { walkTick(dt); sprayTick(dt) };
    HD.frame = () => { const now = performance.now(), fdt = frameLast ? Math.min(.25, (now - frameLast) / 1000) : 0; frameLast = now; shadowTick(); tdUpdate(); framingTick(fdt) };
    HD.tick = (dt) => { HD.update(dt); HD.frame() };

    /* ---------- 12. glTF export of the upgraded ship */
    HD.exportGLB = async (onDone) => {
      if (!T.GLTFExporter) throw new Error('GLTFExporter not loaded');
      const root = new T.Group(); root.name = 'CVN78_twin_HD'; root.userData = { units: 'metres', upAxis: '+Y', forward: '+X (bow)', source: 'Cthulhu Locker digital twin, HD layer', classification: 'UNCLASSIFIED, notional sample geometry', generated: new Date().toISOString() };
      const add = (o, name) => { const c = o.clone(true); c.name = name || o.name; root.add(c); return c };
      const hull = add(ctx.hull, 'hull'); hull.userData = { confidence: 'from-twin', note: 'Loft from the twin; plate tiling is representative' };
      add(deck, 'flight_deck').userData = { confidence: 'from-twin' };
      const ig = add(isl, 'island'); const lods = []; ig.traverse(x => { if (x.isLOD) lods.push(x) }); lods.forEach(x => { const d = x.levels[0].object; x.parent.add(d); x.parent.remove(x) });
      const lights = []; root.traverse(x => { if (x.isLight || (x.isObject3D && !x.isMesh && !x.isGroup && x.type === 'Object3D' && x.parent && x.children.length === 0)) lights.push(x) }); lights.forEach(x => x.parent.remove(x));
      ig.userData = { confidence: 'from-twin', note: 'Block sizes from the twin; mast, radar and window bands remain placeholders' };
      const dk = new T.Group(); dk.name = 'deck_details'; groups.deck.children.forEach(c => { if (!c.isInstancedMesh) dk.add(c.clone()) }); dk.add(HD.exportTieDowns()); root.add(dk);
      add(groups.edge, 'deck_edge_catwalks');
      if (ctx.models) { const ac = new T.Group(); ac.name = 'aircraft_and_support_equipment'; ac.userData = { confidence: 'generic', note: 'Generic Blender-built shapes, not specific aircraft or equipment' };
        [...ctx.models.jets, ...ctx.models.tugs].forEach(g => { const c = new T.Group(); c.position.copy(g.position); c.rotation.copy(g.rotation); g.children.forEach(k => { if (k.visible) c.add(k.clone()) }); ac.add(c) }); root.add(ac) }
      const ex = new T.GLTFExporter();
      return new Promise((res, rej) => ex.parse(root, glb => { res(glb); onDone && onDone(glb) }, { binary: true, maxTextureSize: N, onlyVisible: false, includeCustomExtensions: false }));
    };

    /* ---------- 13. Blender-built detail models (tools/blender/build_assets.py -> app/models/*.glb)
       Generic shapes with baked ambient occlusion and weathering. Loaded after the HD layer is up, so a slow
       connection still gets the full twin; each placeholder is swapped only once its model has arrived. */
    HD.models = {};
    const loadModels = async () => {
      const M = ctx.models; if (!M) return;
      if (!T.GLTFLoader) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/three-0.128.0.GLTFLoader.js'; s.onload = res; s.onerror = rej; document.head.append(s) });
      const ld = new T.GLTFLoader(), maxAniso = Math.min(8, R.capabilities.getMaxAnisotropy());
      const get = name => new Promise((res, rej) => ld.load('models/' + name + '.glb?v=1', g => {
        const root = g.scene; root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; const m = o.material;
          ['map', 'roughnessMap', 'aoMap'].forEach(k => { if (m[k]) m[k].anisotropy = maxAniso }); m.envMapIntensity = .9; m.side = T.FrontSide } });
        HD.models[name] = root; res(root) }, undefined, rej));
      const swap = (g, model) => { g.children.slice().forEach(c => { c.visible = false; c.userData.placeholder = true }); const m = model.clone(); m.userData.blender = true; g.add(m); return m };
      const [fs, ff, tg, jb, ms] = await Promise.allSettled(['strike_fighter', 'strike_fighter_folded', 'tow_tractor', 'blast_deflector', 'lattice_mast'].map(get));
      let n = 0;
      if (fs.value && ff.value) M.jets.forEach(g => { swap(g, g.userData.folded ? ff.value : fs.value); n++ });
      if (tg.value) M.tugs.forEach(g => { swap(g, tg.value); n++ });
      if (jb.value) M.jbds.forEach(p => {
        // the placeholder is a tilted slab centred over the hinge line; the model's hinge is its local origin
        const g = new T.Group(); g.position.set(p.position.x + 1.6 * Math.cos(p.rotation.y), DY, p.position.z - 1.6 * Math.sin(p.rotation.y)); g.rotation.y = p.rotation.y;
        g.add(jb.value.clone()); p.parent.add(g); p.visible = false; n++ });
      if (ms.value && M.mast) {
        M.mast.visible = false; (M.mastParts || []).forEach(o => o.visible = false);
        const m = ms.value.clone(); m.position.set(M.mast.position.x, M.mast.position.y - 11, M.mast.position.z); M.mast.parent.add(m);
        if (M.radar) M.radar.position.y = m.position.y + 22.9; // the rotating antenna sits on the mast's top platform
        n++;
      }
      say(`Detail models in place (${n} objects)`);
    };
    HD.modelsReady = loadModels().catch(e => console.warn('[HD] detail models not loaded; placeholders kept', e));

    HD.groups = groups; HD.mats = { deckMat, paintIsl, paintHull, grateMat }; HD.ready = true;
    HD.onMode(TW_MODE());
    say(`HD layer ready in ${Math.round(performance.now() - t0)} ms (${N} px maps)`);
    function TW_MODE() { return ctx.mode ? ctx.mode() : 'physical' }
    return HD;
  };
})();
