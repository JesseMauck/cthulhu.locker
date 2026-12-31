/* Cthulhu Locker website: the scroll journey (three.js r128).
 *
 * One continuous camera flight through one scene: horizon, flight deck, elevator, hangar,
 * arresting gear room, under the hull, the deep, and back up beside an unmanned craft.
 *
 * Units are metres, +Y up, waterline at Y = 0, +X toward the bow. The hull lines, deck outline
 * and island position match the app's twin. Interiors, aircraft and fittings are illustrative.
 *
 * The page owns scrolling and text. It calls Journey.create(...) and then seek(u), where the
 * whole numbers of u are the chapters (0 to 6) and fractions are the travel between them.
 */
(function () {
  'use strict';

  const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t) };
  const mix = (a, b, t) => a + (b - a) * t;
  // Seeded, so every visit and every captured still shows the same scene.
  const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 };

  /* ------------------------------------------------------------ camera route
   * [u, camera position, look-at point, vertical field of view] */
  const ROUTE = [
    [0, [395, 15, 215], [40, 20, 0], 30],
    [.45, [285, 30, 90], [0, 20, 0], 36],
    [.75, [178, 34, -14], [-20, 22, 4], 44],
    [1, [92, 30, -31], [-40, 25, 16], 46],
    [1.3, [62, 27, 0], [30, 21, 30], 50],
    [1.5, [51, 24.6, 37], [47, 21.5, 0], 54],
    [1.68, [51, 12.8, 37], [46, 11.6, 0], 54],
    [1.84, [47, 12.2, 16], [10, 11.8, -3], 54],
    [2, [31, 12, 5.5], [-40, 11.8, -1.5], 50],
    [2.45, [-38, 11.7, 0], [-100, 11.6, 0], 50],
    [2.75, [-96, 11.6, 0], [-130, 11.4, -2], 50],
    [3, [-120.6, 11.7, 6.9], [-129.2, 10.5, -1.6], 44],
    [3.3, [-123.4, 11, 5.2], [-128.6, 10, -1], 44],
    [3.5, [-125, 3, 9], [-131, -3, 8], 48],
    [3.66, [-134, -7, 27], [-150, -8, 8], 50],
    [4, [-186, -14.5, 31], [-146, -6.5, 5], 50],
    [4.45, [-165, -52, 112], [-60, -28, 0], 50],
    [5, [14, -112, 268], [0, -74, 0], 51],
    [5.4, [200, -72, 236], [130, -34, 60], 48],
    [5.68, [296, -9, 172], [262, 3, 100], 48],
    [5.82, [318, 5, 160], [255, 7, 82], 46],
    [6, [322, 8.5, 146], [236, 11, 66], 42],
    [6.7, [430, 74, 250], [90, 4, 0], 36],
  ];
  function route(u, out) {
    const K = ROUTE; let i = 0; while (i < K.length - 2 && u > K[i + 1][0]) i++;
    const a = K[i], b = K[i + 1], p = K[Math.max(0, i - 1)], n = K[Math.min(K.length - 1, i + 2)];
    const h = b[0] - a[0], t = clamp((u - a[0]) / h), t2 = t * t, t3 = t2 * t;
    const f = (g) => { const m0 = (g(b) - g(p)) / (b[0] - p[0]) * h, m1 = (g(n) - g(a)) / (n[0] - a[0]) * h; return (2 * t3 - 3 * t2 + 1) * g(a) + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * g(b) + (t3 - t2) * m1 };
    for (let k = 0; k < 3; k++) { out.p[k] = f(q => q[1][k]); out.t[k] = f(q => q[2][k]) }
    out.fov = f(q => q[3]); return out;
  }

  /* ------------------------------------------------------------ shared GLSL */
  const NOISE = `
  float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*vn(p);p=p*2.03+17.3;a*=.5;}return s;}`;
  const SKY = `
  uniform float dawn;uniform vec3 sunDir;
  vec3 skyCol(vec3 d){
    float h=max(d.y,0.);
    vec3 zen=mix(vec3(.0022,.0085,.0165),vec3(.018,.060,.105),dawn),mid=mix(vec3(.0065,.028,.042),vec3(.060,.145,.190),dawn),hor=mix(vec3(.022,.064,.075),vec3(.200,.275,.280),dawn);
    vec3 c=mix(hor,mid,smoothstep(0.,.20,h));c=mix(c,zen,smoothstep(.10,.75,h));
    float az=max(dot(normalize(d.xz+1e-5),normalize(sunDir.xz)),0.);
    c+=mix(vec3(.40,.150,.055),vec3(.85,.42,.18),dawn)*pow(az,5.)*exp(-h*10.)*.62;
    c+=vec3(.9,.42,.18)*pow(az,60.)*exp(-h*18.)*.38;
    return c;}
  vec3 waterCol(vec3 d,vec3 f){return f*mix(.22,2.4,smoothstep(-.75,.8,d.y));}`;
  const OUT = '\n#include <tonemapping_fragment>\n#include <encodings_fragment>\n';

  /* ------------------------------------------------------------ hull lines (from the twin) */
  const keel = x => x < -120 ? -12 + (-120 - x) * .17 : x > 100 ? -12 + (x - 100) * .22 : -12;
  const halfW = x => { let w = 20; if (x > 70) { const t = Math.min((x - 70) / 102, 1); w = 20 * (1 - Math.pow(t, 1.7)) + .4 } if (x < -140) w = 20 - (-140 - x) * .1; return w };
  const DECK = [[-168, -28], [-168, 30], [-20, 34], [40, 36.5], [40, 21], [62, 21], [62, 38], [120, 34], [150, 24], [173, 6], [173, -6], [150, -18], [60, -26], [10, -30], [-40, -45], [-120, -43], [-160, -34]];
  const LIFT = { x0: 40.4, x1: 61.6, z0: 21.2, z1: 38.5 }, DOOR = { x0: 41, x1: 61, y0: 7.6, y1: 15.6 };

  /* ------------------------------------------------------------ geometry batching */
  function Batch(T) {
    const pos = [], nor = [], col = [], dm = new T.Object3D(), c = new T.Color(), nm = new T.Matrix3(), v = new T.Vector3();
    const B = {
      add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
        const g = geo.index ? geo.toNonIndexed() : geo, P = g.attributes.position, N = g.attributes.normal;
        dm.position.set(x, y, z); dm.rotation.set(rx, ry, rz); Array.isArray(s) ? dm.scale.set(...s) : dm.scale.setScalar(s); dm.updateMatrix(); nm.getNormalMatrix(dm.matrix); c.set(color).convertSRGBToLinear();
        for (let i = 0; i < P.count; i++) { v.fromBufferAttribute(P, i).applyMatrix4(dm.matrix); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b) }
        return B;
      },
      box: (w, h, d, color, x, y, z, rx, ry, rz) => B.add(new T.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz),
      cyl: (r0, r1, h, color, x, y, z, rx, ry, rz, n = 14) => B.add(new T.CylinderGeometry(r0, r1, h, n), color, x, y, z, rx, ry, rz),
      geo() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); return g },
    };
    return B;
  }
  // Skin a run of cross-sections. `ring(i)` gives [[y,z],...] for station xs[i]; `keep` can cut openings.
  function loft(T, xs, ring, color, keep) {
    const pos = [], col = [], idx = []; let n = 0; const c = new T.Color();
    xs.forEach(x => { const s = ring(x); n = s.length; s.forEach(([y, z]) => { pos.push(x, y, z); c.set(color(y, x)).convertSRGBToLinear(); col.push(c.r, c.g, c.b) }) });
    for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < n - 1; j++) { const a = i * n + j; if (keep && !keep(xs[i], xs[i + 1], pos[a * 3 + 1], pos[a * 3 + 4], pos[a * 3 + 2])) continue; idx.push(a, a + 1, a + n, a + 1, a + n + 1, a + n) }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }

  function create({ canvas, small = false, onLost, models = 'app/models/' }) {
    const T = window.THREE;
    const R = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); onLost && onLost() });
    const rnd = rng(78), sc = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, .25, 6000);
    sc.fog = new T.FogExp2('#0f2a30', .001);
    const U = { time: { value: 0 }, dawn: { value: 0 }, sunDir: { value: new T.Vector3(-.86, .03, -.42).normalize() }, fogC: { value: sc.fog.color }, fogD: { value: 0 }, under: { value: 0 } };
    const zone = () => { const g = new T.Group(); sc.add(g); return g };
    const outside = zone(), hangar = zone(), room = zone(), below = zone(), deep = zone(), surface = zone();
    const tex = (w, h, draw, rep) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()); if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...rep) } return t };
    const std = (o) => new T.MeshStandardMaterial(o);
    const painted = std({ vertexColors: true, roughness: .62, metalness: .25, side: T.DoubleSide });
    const metal = std({ vertexColors: true, roughness: .34, metalness: .8 });
    const lamp = new T.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    // Wear in world space, so it never tiles and needs no UVs: `grime` adds rust weeps and salt streaks that
    // run down vertical steel and a mottled tone; `nonskid` adds coating grain, tyre-polished bands and stains
    // to the flight deck at a scale the 4K deck texture cannot hold up close.
    const wearShader = (kind, prev) => sh => {
      if (prev) prev(sh);
      sh.vertexShader = 'varying vec3 vWw;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n#ifdef USE_INSTANCING\n vWw = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;\n#else\n vWw = (modelMatrix * vec4(transformed, 1.)).xyz;\n#endif');
      const body = kind === 'grime'
        ? '{ vec3 w = vWw; float t = vn(w.xz * .35 + w.y * .05) * .55 + vn(vec2(w.x + w.z, w.y) * 1.7) * .45; float run = smoothstep(.62, .9, vn(vec2((w.x - w.z) * 1.3, w.y * .09))) * smoothstep(.55, .75, vn(vec2((w.x + w.z) * .21, 3.))); diffuseColor.rgb *= mix(.86, 1.06, t); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.82, .66, .52), run * .55); }'
        : '{ vec2 w = vWw.xz; float g = vn(w * 9.) * .5 + vn(w * 31.) * .5; float b = vn(vec2(w.x * .05, w.y * .9)); float st = smoothstep(.68, .84, vn(w * .23 + 5.)); diffuseColor.rgb *= mix(.9, 1.08, g) * mix(1., .78, st) * mix(.95, 1.07, smoothstep(.4, .8, b)); }';
      sh.fragmentShader = 'varying vec3 vWw;\n' + NOISE + '\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + body);
    };
    painted.onBeforeCompile = wearShader('grime'); metal.onBeforeCompile = wearShader('grime');

    /* ---------------------------------------------------------- lights */
    const hemi = new T.HemisphereLight('#8fc0cc', '#0d1c20', .6), rim = new T.DirectionalLight('#ffb98a', 1.3), key = new T.DirectionalLight('#9fd0dc', .5);
    rim.position.copy(U.sunDir.value).multiplyScalar(100).setY(26); key.position.set(120, 90, 160);
    const L1 = new T.PointLight('#fff1d8', 0, 60, 1.6), L2 = new T.PointLight('#d9f2ff', 0, 60, 1.6);
    sc.add(hemi, rim, key, L1, L2);

    /* ---------------------------------------------------------- sky */
    const sky = new T.Mesh(new T.SphereGeometry(4500, 32, 20), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, uniforms: { ...U },
      vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader: `precision highp float;varying vec3 vP;uniform float time,under;uniform vec3 fogC;${SKY}${NOISE}
      void main(){vec3 d=normalize(vP);vec3 c=under>.5?waterCol(d,fogC):skyCol(d);
       if(d.y>0.&&under<.5){vec2 q=d.xz/(d.y+.14);float cl=smoothstep(.46,.86,fbm(q*vec2(1.1,2.3)+vec2(time*.004,0.)));
        vec3 lit=skyCol(vec3(d.x,.03,d.z));c=mix(c,lit*.8,cl*.55*smoothstep(0.,.10,d.y));
        vec2 g=d.xz/(d.y+.3)*170.;float s=h21(floor(g));vec2 f=fract(g)-.5;c+=vec3(.8,.95,1.)*step(.988,s)*smoothstep(.16,.0,length(f))*(1.-cl)*(1.-dawn)*smoothstep(.12,.45,d.y)*.7;}
       gl_FragColor=vec4(c,1.);${OUT}}` }));
    sky.renderOrder = -2; sc.add(sky);
    { // reflections for painted and bare metal come from this same sky
      const s2 = new T.Scene(); s2.add(sky.clone()); const pm = new T.PMREMGenerator(R); sc.environment = pm.fromScene(s2, .02, 1, 6000).texture; pm.dispose();
    }

    /* ---------------------------------------------------------- sea: rings around the camera, finer up close */
    const seaGeo = (() => {
      const rings = small ? 110 : 170, seg = small ? 120 : 200, pos = [0, 0, 0], idx = [];
      for (let i = 1; i <= rings; i++) { const r = .6 * Math.pow(7200, i / rings) + i * .12; for (let j = 0; j < seg; j++) { const a = j / seg * Math.PI * 2; pos.push(Math.cos(a) * r, 0, Math.sin(a) * r) } }
      for (let j = 0; j < seg; j++) idx.push(0, 1 + (j + 1) % seg, 1 + j);
      for (let i = 0; i < rings - 1; i++) for (let j = 0; j < seg; j++) { const a = 1 + i * seg + j, b = 1 + i * seg + (j + 1) % seg; idx.push(a, b, a + seg, b, b + seg, a + seg) }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); return g;
    })();
    const sea = new T.Mesh(seaGeo, new T.ShaderMaterial({
      side: T.DoubleSide, uniforms: { ...U, usv: { value: new T.Vector3(262, 0, 96) } },
      vertexShader: `uniform float time;varying vec3 vW;
      void main(){vec4 w=modelMatrix*vec4(position,1.);vec2 p=w.xz+vec2(time*7.,0.);float d=distance(w.xyz,cameraPosition),k=1./(1.+d*.004);
       w.y+=k*(sin(p.x*.085+p.y*.03+time*.7)*.42+sin(p.x*.05-p.y*.11+time*.9)*.34+sin(p.x*.21+p.y*.19+time*1.5)*.13+sin(-p.x*.31+p.y*.37+time*1.9)*.08);
       vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`,
      fragmentShader: `precision highp float;varying vec3 vW;uniform float time,fogD,under;uniform vec3 fogC,usv;${SKY}${NOISE}
      float hull(float x){float t=clamp((x-70.)/102.,0.,1.);return x>172.?-1.:20.*(1.-pow(t,1.7))+.4;}
      float wake(vec2 p,float bow,float len,float hw,float grow){ // foam along the side, the V off the bow, and the churn astern
        float s=bow-p.x;if(s<-2.)return 0.;float z=abs(p.y);float side=s<len?hw:0.;float f=0.;
        f+=smoothstep(3.+s*.02,0.,abs(z-side-.4))*step(s,len)*.75;
        float v=hw*.25+s*grow;f+=smoothstep(1.5+s*.035,0.,abs(z-v))*exp(-s*.0045)*.8*step(1.,s);
        f+=smoothstep(hw*.95,hw*.3,z)*step(len,s)*exp(-(s-len)*.004)*.9;return f;}
      void main(){vec3 V=cameraPosition-vW;float d=length(V);V/=d;vec2 q=vW.xz+vec2(time*7.,0.);
       float fd=1./(1.+d*.012);vec2 g=vec2(0.);float e;
       for(int i=0;i<3;i++){float s=i==0?.16:i==1?.55:1.7;float a=i==0?.55:i==1?.34*sqrt(fd):.22*fd;vec2 r=q*s*vec2(1.,.72)+time*vec2(.3,.22)*(1.+float(i));e=.35;float n=vn(r);g+=a*vec2(vn(r+vec2(e,0.))-n,vn(r+vec2(0.,e))-n)/e;}
       float amp=mix(mix(.07,.16,smoothstep(1400.,200.,d)),.62,fd);vec3 N=normalize(vec3(-g.x*amp,1.,-g.y*amp));vec3 c;
       if(cameraPosition.y>vW.y||(gl_FrontFacing&&under<.5)){
        float F=.02+.98*pow(1.-max(dot(N,V),0.),5.);vec3 rd=reflect(-V,N);rd.y=abs(rd.y)+.01;rd=normalize(rd);vec3 sk=skyCol(rd);
        { // the ship's own dark reflection
          float zs=vW.z>0.?21.:-21.,t=(zs-vW.z)/(abs(rd.z)<1e-3?1e-3:rd.z);vec3 hp=vW+rd*t;
          float k=smoothstep(0.,6.,t)*step(21.,abs(vW.z))*smoothstep(30.,10.,hp.y)*smoothstep(-178.,-160.,hp.x)*smoothstep(182.,160.,hp.x);sk=mix(sk,vec3(.004,.010,.012)*(1.+dawn*3.),.86*k);}
        vec3 deepC=mix(vec3(.0012,.0075,.0105),vec3(.004,.032,.040),dawn);c=mix(deepC,sk,F);
        float fm=wake(vW.xz,171.,338.,hull(vW.x),.21);vec2 o=vW.xz-usv.xz;fm=max(fm,wake(o,20.,40.,2.6,.24)*exp(-max(20.-o.x,0.)*.012));
        float tx=fbm(q*.55)*.6+fbm(q*1.9+3.)*.55;fm=smoothstep(.62,1.15,fm*.75+tx*step(.02,fm));
        float cap=smoothstep(.80,.92,fbm(q*.07)*.7+fbm(q*.9)*.45)*.35*fd;
        c=mix(c,(skyCol(vec3(0.,1.,0.))+skyCol(vec3(-.8,.05,-.4)))*1.1+.012+dawn*.05,clamp(fm+cap,0.,1.)*.8);
       }else{ // from below: a bright window straight up, mirror-dark toward the edges
        float up=abs(dot(-V,vec3(0.,1.,0.)));float ca=vn(q*.22+g*1.6)*.5+vn(q*.6-time*.4)*.5;ca=pow(1.-abs(ca-.5)*2.,5.);
        float win=smoothstep(.12,.80,up+(g.x+g.y)*.18);c=mix(fogC*1.3,vec3(.045,.26,.28),win)*(.7+ca*1.5)*(1.+dawn*.6);}
       float f=1.-exp(-fogD*fogD*d*d);vec3 fc=under>.5?waterCol(-V,fogC):skyCol(normalize(vec3(-V.x,.004,-V.z)));
       c=mix(c,fc,under>.5?f:smoothstep(500.,3800.,d));gl_FragColor=vec4(c,1.);${OUT}}` }));
    sea.frustumCulled = false; sc.add(sea);

    /* ---------------------------------------------------------- hull */
    const ship = new T.Group(); sc.add(ship);
    const ringAt = x => { const w = halfW(x), k = keel(x), bf = x > 50 ? Math.max(.08, 1 - (x - 50) / 95) : x < -130 ? .7 : 1, b = w * .82 * bf, kb = w * .42 * bf; const P = [[17.5, w], [DOOR.y1, w], [DOOR.y0, w * .992], [3.4, w * .98], [.8, w * .965], [.79, w * .965], [-.7, w * .955], [-.71, w * .955], [-3.4, w * .93], [-6, w * .9], [mix(-6, k + 3, .5), mix(w * .9, b, .42)], [k + 3, b], [k + .8, mix(b, kb, .55)], [k, kb], [k, 0]]; return [...P.map(([y, z]) => [y, -z]), ...P.slice(0, -1).reverse()] };
    const xs = []; for (let x = -166; x <= 172; x += 2) xs.push(x); xs.push(DOOR.x0, DOOR.x1); xs.sort((a, b) => a - b);
    const shellTex = tex(1024, 512, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${rnd() * .05})`; g.fillRect(rnd() * w, rnd() * h, 4, 2) } g.strokeStyle = 'rgba(0,0,0,.22)'; g.lineWidth = 1.5; for (let x = 0; x < w; x += 128) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke() } for (let y = 0; y < h; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke() } for (let i = 0; i < 70; i++) { const x = rnd() * w, y = rnd() * h * .8, l = 20 + rnd() * 120, a = g.createLinearGradient(0, y, 0, y + l); a.addColorStop(0, 'rgba(96,52,28,.34)'); a.addColorStop(1, 'rgba(96,52,28,0)'); g.fillStyle = a; g.fillRect(x, y, 1 + rnd() * 3, l) } }, [1, 1]);
    const hullGeo = loft(T, xs, ringAt, y => y > .795 ? '#6d797e' : y > -.705 ? '#111518' : '#5b201c', (xa, xb, ya, yb, z) => !(z > 0 && xa >= DOOR.x0 - .01 && xb <= DOOR.x1 + .01 && Math.min(ya, yb) >= 7.5 && Math.max(ya, yb) <= 15.7));
    { const P = hullGeo.attributes.position, uv = []; for (let i = 0; i < P.count; i++) uv.push(P.getX(i) / 32, P.getY(i) / 16); hullGeo.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)) }
    // Plate seams and weld beads as a bump map, and a roughness map where rust weeps and salt streaks run
    // matte down the side: same 32 m x 16 m tile as the colour, so seams line up with the painted panel lines.
    const shellBump = tex(1024, 512, (g, w, h) => { g.fillStyle = '#808080'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 26000; i++) { const v = 110 + rnd() * 40 | 0; g.fillStyle = `rgba(${v},${v},${v},.25)`; g.fillRect(rnd() * w, rnd() * h, 2, 2) }
      const seam = (x0, y0, x1, y1) => { g.lineCap = 'round'; g.strokeStyle = 'rgba(40,40,40,.9)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); g.strokeStyle = 'rgba(220,220,220,.85)'; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x0, y0 - 1.5); g.lineTo(x1, y1 - 1.5); g.stroke() };
      for (let x = 0; x <= w; x += 128) seam(x, 0, x, h); for (let y = 0; y <= h; y += 64) seam(0, y, w, y);
      for (let x = 32; x < w; x += 64) for (let y = 0; y < h; y += 64) { g.fillStyle = 'rgba(150,150,150,.5)'; g.fillRect(x, y + 2, 3, 60) } // internal stiffener lines show faintly through the plate
    }, [1, 1]); shellBump.encoding = T.LinearEncoding;
    const shellRough = tex(512, 256, (g, w, h) => { g.fillStyle = '#8f8f8f'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 90; i++) { const x = rnd() * w, y = rnd() * h * .7, l = 20 + rnd() * 90, a = g.createLinearGradient(0, y, 0, y + l), v = rnd() > .5 ? 235 : 70; a.addColorStop(0, `rgba(${v},${v},${v},.55)`); a.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = a; g.fillRect(x, y, 1 + rnd() * 4, l) }
    }, [1, 1]); shellRough.encoding = T.LinearEncoding;
    ship.add(new T.Mesh(hullGeo, std({ vertexColors: true, map: shellTex, bumpMap: shellBump, bumpScale: .045, roughnessMap: shellRough, roughness: .66, metalness: .3, side: T.DoubleSide })));
    { const pts = ringAt(-166); const sh = new T.Shape(pts.map(([y, z]) => new T.Vector2(z, y))), g = new T.ShapeGeometry(sh); g.rotateY(-Math.PI / 2); const c = Batch(T); c.add(g, '#4c1b18', -166, 0, 0); ship.add(new T.Mesh(c.geo(), painted)) }

    /* ---------------------------------------------------------- flight deck */
    const TW = small ? 2048 : 4096, TH = Math.round(TW * 100 / 350);
    const deckTex = tex(TW, TH, (g) => {
      const S = TW / 350, P = (x, z) => [(x + 175) * S, (z + 50) * S];
      g.fillStyle = '#3b4245'; g.fillRect(0, 0, TW, TH);
      for (let i = 0; i < 60000; i++) { const v = rnd() > .5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${rnd() * .05})`; g.fillRect(rnd() * TW, rnd() * TH, 2, 2) }
      for (let i = 0; i < 90; i++) { const x = rnd() * TW, y = rnd() * TH, r = 20 + rnd() * 110, a = g.createRadialGradient(x, y, 0, x, y, r); a.addColorStop(0, rnd() > .4 ? 'rgba(8,10,11,.38)' : 'rgba(130,134,128,.12)'); a.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = a; g.fillRect(x - r, y - r, 2 * r, 2 * r) }
      const line = (pts, c, w, dash) => { g.strokeStyle = c; g.lineWidth = w * S; g.setLineDash((dash || []).map(v => v * S)); g.beginPath(); pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(...p))); g.stroke(); g.setLineDash([]) };
      g.fillStyle = 'rgba(190,196,190,.16)'; for (let x = -165; x < 172; x += 3) for (let z = -44; z < 38; z += 3) { const [a, b] = P(x, z); g.fillRect(a, b, S * .3, S * .3) }
      for (let i = 0; i < 260; i++) { const x = -150 + rnd() * 150, z = -8 - (x + 150) * .17 + (rnd() - .5) * 12; g.save(); g.translate(...P(x, z)); g.rotate(-.17); g.fillStyle = `rgba(6,7,8,${.12 + rnd() * .25})`; g.fillRect(0, 0, (4 + rnd() * 16) * S, .45 * S); g.restore() }
      line([[-166, -6], [40, -41]], '#e9ece4', .9, [9, 6]); line([[-166, 4], [40, -31]], '#d8dcd2', .7); line([[-166, -16], [30, -50]], '#d8dcd2', .7);
      line([[-166, 8], [40, -27]], '#c22f26', .5, [3, 2]);
      [[[60, -5], [170, -3]], [[62, 8], [164, 8]], [[-58, -37], [36, -29]], [[-58, -26], [30, -17]]].forEach(l => { line(l, '#0d1012', 1.3); line(l, '#8d989b', .22) });
      line([[5, 22], [38, 22], [38, 37]], '#d9b23a', .4, [2, 1.4]); line([[-112, -42], [-112, -29], [-90, -29], [-90, -42]], '#d9b23a', .5, [2, 1.4]); line([[39, 20], [63, 20]], '#d9b23a', .7, [2, 1.4]);
      line([[64, 14], [120, 14], [150, 10]], '#c22f26', .4, [4, 2]);
      g.save(); g.translate(...P(146, 1.6)); g.rotate(-Math.PI / 2); g.fillStyle = '#e4e8e0'; g.font = `900 ${18 * S}px Archivo,Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('78', 0, 0); g.restore();
    });
    const top = new T.ShapeGeometry(new T.Shape(DECK.map(p => new T.Vector2(p[0], p[1])))); top.rotateX(Math.PI / 2);
    { const P = top.attributes.position, uv = top.attributes.uv; for (let i = 0; i < P.count; i++) uv.setXY(i, (P.getX(i) + 175) / 350, 1 - (P.getZ(i) + 50) / 100); const N = top.attributes.normal; for (let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0) }
    const topM = new T.Mesh(top, std({ map: deckTex, roughness: .92, metalness: 0, side: T.BackSide })); topM.position.y = 20; topM.material.onBeforeCompile = wearShader('nonskid', s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'vec3 normal=-normalize(vNormal);vec3 geometryNormal=normal;') }); outside.add(topM);

    const S = Batch(T), D = Batch(T), G = Batch(T); // structure, detail, lamps
    const zEdge = (x, side) => { let best = 0; DECK.forEach((p, i) => { const q = DECK[(i + 1) % DECK.length]; if (Math.abs(q[0] - p[0]) < .01) return; if ((x - p[0]) * (x - q[0]) <= 0) { const z = p[1] + (q[1] - p[1]) * (x - p[0]) / (q[0] - p[0]); if (z * side > 0) best = Math.max(best, Math.abs(z)) } }); return best };
    DECK.forEach((p, i) => { const q = DECK[(i + 1) % DECK.length], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz), r = Math.atan2(-dz, dx); S.box(l, 2.5, .4, '#5d686d', (p[0] + q[0]) / 2, 18.72, (p[1] + q[1]) / 2, 0, r);
      if (l > 15 && !(i > 2 && i < 6)) { const nx = -dz / l, nz = dx / l, off = 1.3; const mx = (p[0] + q[0]) / 2 + nx * off, mz = (p[1] + q[1]) / 2 + nz * off; D.box(l - 1, .12, 2, '#3c4549', mx, 18.4, mz, 0, r); D.box(l - 1, .07, .07, '#8b979b', mx + nx, 19.4, mz + nz, 0, r); D.box(l - 1, .05, .05, '#8b979b', mx + nx, 18.95, mz + nz, 0, r); for (let k = 0; k < l; k += 2.4) D.box(.07, 1.1, .07, '#8b979b', p[0] + dx * k / l + nx * (off + 1), 18.9, p[1] + dz * k / l + nz * (off + 1)) } });
    for (const s of [-1, 1]) { // the flare that carries the deck out past the hull
      const q = [], id = []; let n = 0; for (let x = -166; x <= 168; x += 2) { const e = Math.max(zEdge(x, s) - .5, halfW(x)), cut = s > 0 && x > 39 && x < 63; const y = mix(9.5, 3.6, smooth(40, 120, x)); q.push([x, 17.5, s * e], [x, mix(17.5, y, .35), s * mix(e, halfW(x), .3)], [x, y, s * halfW(x) * .995]); if (x < 168 && !cut) { const a = n * 3; for (const k of [0, 1]) id.push(a + k, a + k + 1, a + k + 3, a + k + 1, a + k + 4, a + k + 3) } n++ }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(q.flat(), 3)); g.setIndex(id); g.computeVertexNormals(); S.add(g, '#5f6b70');
      const under = []; for (let x = -166; x < 168; x += 14) { if (s > 0 && x > 34 && x < 66) continue; const e = Math.max(zEdge(x, s), halfW(x) + .1); under.push(x); if (e - halfW(x) > 5) D.box(.35, 6, .35, '#4e5a5f', x, 14, s * mix(halfW(x), e, .5), s * .9) }
    }
    for (const x of [39.8, 62.2]) S.box(.4, 10, 17, '#566268', x, 12.6, 29.3);
    S.box(1.2, 10, 1.2, '#39444a', 40.6, 12.6, 38.6); S.box(1.2, 10, 1.2, '#39444a', 61.4, 12.6, 38.6);
    // transom and stern
    S.box(.5, 14, 32, '#5a656a', -166, 10.5, 0); S.box(8, .5, 30, '#424c51', -169, 8.5, 0); for (let z = -14; z <= 14; z += 7) S.box(.5, 9, .5, '#6b767b', -172, 13, z);

    /* ---------------------------------------------------------- island */
    const isl = (w, h, d, c, x, y, z, ry) => S.box(w, h, d, c, -45 + x, 20 + y, 31 + z, 0, ry);
    const grey = '#77848a'; isl(30, 10, 9, grey, 0, 5, 0); isl(24, 8, 8, grey, 1, 14, 0); isl(20, 6, 9, grey, 2, 21, 0); isl(13, 3.4, 6.5, '#6c797f', 2, 25.6, 0);
    for (const [w, d, y, x] of [[31, 10, 10.1, 0], [25, 9, 18.1, 1], [21.4, 10.4, 24.1, 2], [21.4, 10.4, 20.2, 2]]) { isl(w, .25, d, '#8b979c', x, y, 0); for (const s of [-1, 1]) { D.box(w, .07, .07, '#a4afb3', -45 + x, 21.05 + y, 31 + s * d / 2); D.box(w, .05, .05, '#a4afb3', -45 + x, 20.55 + y, 31 + s * d / 2); for (let k = -w / 2; k <= w / 2; k += 2) D.box(.06, 1, .06, '#a4afb3', -45 + x + k, 20.55 + y, 31 + s * d / 2) } }
    for (const [x, y, z, r] of [[-6.5, 14.4, -4.1, 0], [8.5, 14.4, -4.1, 0], [-11.1, 14.4, 0, Math.PI / 2]]) isl(5.4, 5.4, .3, '#27343b', x, y, z, r);
    for (let k = 0; k < 15; k++) { G.box(1.05, 1.15, .1, '#ffd9a0', -45 + 2 - 9.1 + k * 1.3, 42.3, 26.4); G.box(1.05, 1.15, .1, '#ffd9a0', -45 + 2 - 9.1 + k * 1.3, 42.3, 35.6) }
    for (let k = 0; k < 6; k++) { G.box(.1, 1.15, 1.1, '#ffd9a0', -32.9, 42.3, 27.6 + k * 1.35); G.box(.1, 1.15, 1.1, '#ffd9a0', -53.1, 42.3, 27.6 + k * 1.35) }
    for (let i = 0; i < 26; i++) G.box(.35, .35, .1, rnd() > .3 ? '#ffc98a' : '#bfe8ff', -45 - 13 + rnd() * 26, 21.6 + Math.floor(rnd() * 3) * 3, 26.44);
    for (const x of [-57, -40, -33]) { D.box(1.3, 2.3, .16, '#59666c', x, 21.3, 26.42); G.box(.5, .16, .16, '#ff5a48', x, 22.75, 26.3) }
    for (const [dx, dz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) S.cyl(.14, .22, 20, '#8a969b', -43 + dx * .7, 57, 31 + dz * .7, dz * .035, 0, -dx * .035, 8);
    for (let y = 48; y < 66; y += 2.4) { D.box(2.9, .12, .12, '#8a969b', -43, y, 29.9); D.box(2.9, .12, .12, '#8a969b', -43, y, 32.1); D.box(.12, .12, 2.6, '#8a969b', -44.1, y, 31); D.box(.12, .12, 2.6, '#8a969b', -41.9, y, 31); D.box(.1, 3.2, .1, '#8a969b', -43, y + 1.2, 29.9, 0, 0, .8) }
    S.box(13, .25, .3, '#8a969b', -43, 59, 31); S.box(.3, .25, 9, '#8a969b', -43, 63, 31); S.add(new T.SphereGeometry(1.6, 18, 12), '#c9d0d0', -52, 47, 31); S.add(new T.SphereGeometry(1.1, 18, 12), '#c9d0d0', -36, 46, 33);
    for (const x of [-49, -47.5, -38.5, -37]) S.cyl(.05, .08, 8, '#9ba7ab', x, 63, 31, 0, 0, 0, 6);
    const radar = new T.Mesh(new T.BoxGeometry(7, 1.5, .5), std({ color: '#4f5b60', roughness: .5, metalness: .4 })); radar.position.set(-43, 68, 31); outside.add(radar);
    { const t = tex(256, 160, (g, w, h) => { g.font = '900 170px Archivo,Arial,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff'; g.fillText('78', w / 2, h / 2 + 8) }); for (const [z, r] of [[26.4, Math.PI], [35.6, 0]]) { const m = new T.Mesh(new T.PlaneGeometry(8, 5), new T.MeshBasicMaterial({ map: t, transparent: true, color: '#cfe0dc' })); m.position.set(-47, 25.6, z + (r ? -.06 : .06)); m.rotation.y = r; outside.add(m) } }
    // jet blast deflectors, arresting wires
    // jet blast deflectors: an instanced set of their own (hinge at the local origin, panel leaning aft) so the
    // Blender model can replace the plain slabs
    const JBDS = [[57, -4.6, 0], [57, 8, 0], [-62, -37, .1]];
    const jbdGeo = (() => { const B = Batch(T); B.box(.35, 5, 9, '#6a767b', -1.8, 1.7, 0, 0, 0, .8); B.box(2.6, .2, 8, '#3a4449', -3.4, .9, 0, 0, 0, -.5); for (const k of [-3, 0, 3]) B.box(.4, 5, .12, '#2c3539', -1.76, 1.7, k, 0, 0, .8); return B.geo() })();
    const jbdSet = (() => { const m = new T.InstancedMesh(jbdGeo, painted, JBDS.length), o = new T.Object3D(); JBDS.forEach(([x, z, r], i) => { o.position.set(x + 1.8 * Math.cos(r), 20, z - 1.8 * Math.sin(r)); o.rotation.set(0, r, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }); m.frustumCulled = false; outside.add(m); return m })();
    for (let i = 0; i < 3; i++) { const x = -128 + i * 13, z = -6 - (x + 166) * .17; S.cyl(.09, .09, 24, '#c2c8c6', x, 20.14, z, Math.PI / 2, 0, -.17 * 1, 6) }

    /* ---------------------------------------------------------- aircraft (generic) */
    const jetGeo = folded => {
      const B = Batch(T), st = [[8.6, .02, .03, .03], [8, 0, .2, .2], [6.8, .02, .44, .46], [5, .1, .66, .74], [3, .12, .92, .8], [.8, .05, 1.35, .78], [-2, 0, 1.45, .74], [-5, .02, 1.35, .62], [-7.2, .05, 1.1, .5]].reverse(), M = 14;
      const f = loft(T, st.map(s => s[0]), x => { const s = st.find(k => k[0] === x); return Array.from({ length: M + 1 }, (_, j) => { const a = j / M * Math.PI * 2, c = Math.cos(a), n = Math.sin(a); return [1.9 + s[1] + Math.sign(c) * Math.pow(Math.abs(c), .8) * s[3], Math.sign(n) * Math.pow(Math.abs(n), .7) * s[2]] }) }, () => '#fff');
      B.add(f, '#7f8b91'); B.add(new T.SphereGeometry(1, 16, 10), '#0c1519', 4, 2.62, 0, 0, 0, -.05, [2.1, .55, .5]);
      const flat = (pts, th, c, x, y, z, rx, ry = 0, rz = 0) => { const g = new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(...p))), { depth: th, bevelEnabled: false }); B.add(g, c, x, y, z, rx, ry, rz) };
      for (const s of [1, -1]) {
        const m = p => p.map(([x, y]) => [x, y * s]); const w = folded ? 3.2 : 5.6;
        flat(m([[2.2, .9], [-.6, w], [-3, w], [-4, .9]]), .13, '#75828a', 0, 1.95, 0, Math.PI / 2); flat(m([[5.4, .5], [2, 1.7], [-1, 1.4], [-1, .5]]), .1, '#7f8b91', 0, 2.12, 0, Math.PI / 2);
        if (folded) { const g = new T.ExtrudeGeometry(new T.Shape([[-.7, 0], [-1.9, 2.1], [-3, 2.1], [-3.1, 0]].map(p => new T.Vector2(...p))), { depth: .1, bevelEnabled: false }); B.add(g, '#75828a', 0, 2, s * 3.15, -s * .34) }
        flat(m([[-5.2, .9], [-7.4, 3.2], [-8.6, 3.2], [-8, .9]]), .1, '#75828a', 0, 1.9, 0, Math.PI / 2);
        const t = new T.ExtrudeGeometry(new T.Shape([[-3.4, 0], [-5.4, 3], [-6.9, 3], [-6.7, 0]].map(p => new T.Vector2(...p))), { depth: .1, bevelEnabled: false }); B.add(t, '#717e85', 0, 2.25, s * 1.0, s * .36);
        B.cyl(.5, .56, 1.3, '#23292c', -7.6, 1.95, s * .55, 0, 0, Math.PI / 2); B.cyl(.36, .36, .4, '#0a0c0d', -8.1, 1.95, s * .55, 0, 0, Math.PI / 2);
        B.box(.12, 1.3, .12, '#c8ced0', -1.4, .9, s * 1.45); B.cyl(.4, .4, .28, '#14181a', -1.4, .4, s * 1.55, Math.PI / 2);
      }
      B.box(.12, 1.4, .12, '#c8ced0', 5, .85, 0); B.cyl(.3, .3, .34, '#14181a', 5, .3, 0, Math.PI / 2); return B.geo();
    };
    const JETSETS = []; // every instanced jet set, so the Blender-built models can replace the procedural shape
    const jets = (parent, geo, list) => { const m = new T.InstancedMesh(geo, painted, list.length), o = new T.Object3D(); JETSETS.push({ m, folded: geo === JF }); list.forEach(([x, y, z, r], i) => { o.position.set(x, y, z); o.rotation.set(0, r, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }); m.frustumCulled = false; parent.add(m); return m };
    const JO = jetGeo(false), JF = jetGeo(true);
    const deckF = [[-122, 23, -2.3], [-108, 24, -2.3], [-94, 24.5, -2.3], [-80, 25, -2.3], [-8, 25, -2.2], [6, 26, -2.2], [20, 27, -2.2], [80, 27, 2.6], [94, 27, 2.6], [108, 25, 2.6], [120, 22, 2.6], [-152, 21, 1.5], [-140, 21, 1.6], [24, 13, 2.8]].map(([x, z, r]) => [x, 20, z, r]), deckO = [[74, 20, -4.6, .02], [73, 20, 8, 0], [-26, 20, -33.5, .1]];
    jets(outside, JF, deckF); jets(outside, JO, deckO);
    { // soft contact shadows: there is no sun to cast real ones
      const t = tex(64, 64, g => { const a = g.createRadialGradient(32, 32, 4, 32, 32, 31); a.addColorStop(0, 'rgba(0,0,0,.75)'); a.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = a; g.fillRect(0, 0, 64, 64) }), mt = new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, fog: false });
      hangar.userData.blob = (parent, list, sx, sz) => { const g = new T.PlaneGeometry(sx, sz); g.rotateX(-Math.PI / 2); const m = new T.InstancedMesh(g, mt, list.length), o = new T.Object3D(); list.forEach(([x, y, z, r], i) => { o.position.set(x, y + .04, z); o.rotation.set(0, r, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }); m.frustumCulled = false; parent.add(m) };
    }
    const blob = hangar.userData.blob; blob(outside, deckF.concat(deckO), 19, 9); blob(outside, [[-45, 20, 31, 0]], 40, 17);
    // tow tractors: their own instanced set (not part of the detail batch) so the Blender model can take over
    const TUGS = [[-62, 20, .3], [66, 19, .5], [34, 14, 0], [-30, 21, .1]];
    const tugGeo = (() => { const B = Batch(T); B.box(3.6, .9, 1.9, '#c79a28', 0, .8, 0); B.box(1, .7, 1.5, '#22292c', -.9, 1.5, 0); for (const k of [-1.1, 1.1]) B.cyl(.42, .42, 2.1, '#101314', k, .42, 0, Math.PI / 2); return B.geo() })();
    const tugSet = (() => { const m = new T.InstancedMesh(tugGeo, painted, TUGS.length), o = new T.Object3D(); TUGS.forEach(([x, z, r], i) => { o.position.set(x, 20, z); o.rotation.set(0, r, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix) }); m.frustumCulled = false; outside.add(m); return m })();

    /* ---------------------------------------------------------- crew */
    const manGeo = (() => { const B = Batch(T); for (const s of [-1, 1]) { B.cyl(.1, .085, .82, '#1c2733', 0, .41, s * .11, 0, 0, 0, 8); B.cyl(.06, .055, .6, '#fff', .06, 1.14, s * .27, 0, 0, -.25, 8); B.box(.28, .1, .13, '#0c0f11', .04, .05, s * .11) } B.cyl(.21, .17, .66, '#fff', 0, 1.13, 0, 0, 0, 0, 12); B.add(new T.SphereGeometry(.125, 12, 10), '#b98d70', .01, 1.6, 0); B.add(new T.SphereGeometry(.15, 12, 8, 0, 7, 0, 1.7), '#fff', -.01, 1.63, 0); return B.geo() })();
    const cloth = std({ vertexColors: true, roughness: .8, metalness: 0 }); // its own material: r128 cannot share one between coloured and plain instances
    const crew = (parent, list) => { const m = new T.InstancedMesh(manGeo, cloth, list.length), o = new T.Object3D(), c = new T.Color(); list.forEach(([x, y, z, r, k], i) => { o.position.set(x, y, z); o.rotation.set(0, r, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, c.set(k).convertSRGBToLinear()) }); m.frustumCulled = false; parent.add(m); blob(parent, list, 1.1, 1.1) };
    const Y = '#e2b52e', GR = '#2f9a5e', BL = '#2f6fb5', RD = '#c23a31', WH = '#e6e9e6', BR = '#7a5236', PU = '#74509a';
    crew(outside, [[66, 20, -1, 0, Y], [67, 20, 1.5, 3, GR], [81, 20, -8, 2, GR], [79, 20, 12, -2, Y], [60, 20, 14, 1, PU], [56, 20, 13, 2, BL], [44, 20, 15, 1, BL], [-20, 20, -26, .5, Y], [-33, 20, -29, .4, GR], [-60, 20, 24, 1, WH], [-30, 20, 23, 2, BR], [14, 20, 18, 2, BR], [28, 20, 8, 2.4, RD], [88, 20, 20, 2, PU], [100, 20, 18, 1, BL], [54, 20, 18.6, 1.4, Y]]);

    /* ---------------------------------------------------------- hangar */
    const FY = 7.6, CY = 16.4, H = Batch(T), HL = Batch(T);
    const zWall = 18.6, X0 = -110, X1 = 72;
    H.box(X1 - X0, .3, zWall * 2, '#59646a', (X0 + X1) / 2, CY + .9, 0);
    H.box(X1 - X0, CY - FY + 1.2, .3, '#7d8b8c', (X0 + X1) / 2, (CY + FY) / 2 + .4, -zWall);
    H.box(DOOR.x0 - X0, CY - FY + 1.2, .3, '#7d8b8c', (X0 + DOOR.x0) / 2, (CY + FY) / 2 + .4, zWall); H.box(X1 - DOOR.x1, CY - FY + 1.2, .3, '#7d8b8c', (X1 + DOOR.x1) / 2, (CY + FY) / 2 + .4, zWall);
    H.box(.3, CY - FY + 1.2, zWall * 2, '#7d8b8c', X1, (CY + FY) / 2 + .4, 0);
    for (let x = X0 + 4; x < X1; x += 6) { H.box(.45, .9, zWall * 2, '#7e898c', x, CY + .3, 0); H.box(.7, .12, zWall * 2, '#8d989b', x, CY - .15, 0); for (const s of [-1, 1]) { if (s > 0 && x > DOOR.x0 - .5 && x < DOOR.x1 + .5) continue; H.box(.35, CY - FY, .7, '#929d9f', x, (CY + FY) / 2, s * (zWall - .4)); H.box(.35, 1.8, .35, '#929d9f', x, CY - .7, s * (zWall - 1.4), s * .8) } }
    for (const [z, r, c, y] of [[-14.5, .28, '#b5bdbc', 15.6], [-13.7, .16, '#a8433a', 15.7], [-13.2, .12, '#3f7f9c', 15.75], [14.2, .34, '#b5bdbc', 15.5], [13.3, .12, '#c79a28', 15.7], [5.2, .1, '#8d989b', 16], [-5.2, .1, '#8d989b', 16]]) H.cyl(r, r, X1 - X0, c, (X0 + X1) / 2, y, z, 0, 0, Math.PI / 2, 10);
    for (let x = X0 + 7; x < X1; x += 6) for (const z of [-8.6, 8.6]) { H.box(3.4, .16, .7, '#d6dcda', x, CY - .22, z); HL.box(3.2, .06, .5, '#fff6e4', x, CY - .33, z) }
    for (const x of [-2, -58]) { for (const s of [-1, 1]) { H.box(1.3, CY - FY, 3.4, '#8d989b', x, (CY + FY) / 2, s * (zWall - 1.9)); for (let k = 0; k < 7; k++) H.box(1.36, .62, .5, k % 2 ? '#1a1e20' : '#d6a92c', x, FY + .4 + k * 1.24, s * (zWall - 3.7)) } H.box(1.3, 1.4, zWall * 2, '#8d989b', x, CY - .1, 0) }
    for (let k = 0; k < 9; k++) H.box(.8, .5, 1.1, k % 2 ? '#1a1e20' : '#d6a92c', DOOR.x0 - .3, FY + .5 + k * .95, zWall - .3), H.box(.8, .5, 1.1, k % 2 ? '#1a1e20' : '#d6a92c', DOOR.x1 + .3, FY + .5 + k * .95, zWall - .3);
    for (let i = 0; i < 24; i++) { const x = X0 + 6 + i * 6.9, s = i % 2 ? 1 : -1; if (s > 0 && x > 36 && x < 66) continue; const c = ['#a8433a', '#3f6f8c', '#5a666b', '#c79a28'][i % 4]; H.box(2 + rnd() * 1.6, 1.1 + rnd() * .8, .9, c, x, FY + .75, s * (zWall - 1.5)); if (i % 3 === 0) { H.cyl(.45, .45, 4.6, '#cfd6d5', x + 1, FY + 4.4, s * (zWall - 1), 0, 0, Math.PI / 2); H.add(new T.ConeGeometry(.45, 1, 14), '#cfd6d5', x + 3.8, FY + 4.4, s * (zWall - 1), 0, 0, -Math.PI / 2) } }
    // aft bulkhead with the way through to the arresting gear room
    H.box(.4, CY - FY + 1.2, 15, '#7d8b8c', X0, (CY + FY) / 2 + .4, -11.4); H.box(.4, CY - FY + 1.2, 15, '#7d8b8c', X0, (CY + FY) / 2 + .4, 11.4); H.box(.4, 3.2, 8, '#7d8b8c', X0, 15.6, 0); for (const s of [-1, 1]) H.box(.7, 6.6, .4, '#d6a92c', X0, FY + 3.2, s * 3.9); H.box(.7, .4, 8, '#d6a92c', X0, 14.1, 0);
    const floorTex = tex(1024, 1024, (g, w, h) => { g.fillStyle = '#4b5558'; g.fillRect(0, 0, w, h); for (let i = 0; i < 16000; i++) { const v = rnd() > .5 ? 255 : 0; g.fillStyle = `rgba(${v},${v},${v},${rnd() * .045})`; g.fillRect(rnd() * w, rnd() * h, 3, 2) } for (let i = 0; i < 16; i++) { const x = rnd() * w, y = rnd() * h, r = 30 + rnd() * 120, a = g.createRadialGradient(x, y, 0, x, y, r); a.addColorStop(0, 'rgba(12,16,17,.3)'); a.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = a; g.fillRect(x - r, y - r, 2 * r, 2 * r) } g.fillStyle = 'rgba(15,18,19,.9)'; g.strokeStyle = 'rgba(190,200,198,.4)'; for (let x = 64; x < w; x += 128) for (let y = 64; y < h; y += 128) { g.beginPath(); g.arc(x, y, 7, 0, 7); g.fill(); g.stroke() } }, [8, 2]);
    const floor = new T.Mesh(new T.PlaneGeometry(X1 - X0, zWall * 2), std({ map: floorTex, roughness: .74, metalness: .1 })); floor.rotation.x = -Math.PI / 2; floor.position.set((X0 + X1) / 2, FY, 0); hangar.add(floor);
    for (const z of [-9.6, 9.6]) H.box(X1 - X0 - 4, .02, .22, '#d6a92c', (X0 + X1) / 2, FY + .012, z);
    for (let x = X0 + 6; x < X1; x += 8) H.box(3.4, .02, .16, '#dfe4e0', x, FY + .012, 0);
    hangar.add(new T.Mesh(H.geo(), painted), new T.Mesh(HL.geo(), lamp));
    const hj = [[24, 13.2, -2.5], [8, -13.2, 2.5], [-16, 13.2, -2.5], [-34, -13, 2.5], [-50, 13.2, -2.5], [-74, -13.2, 2.5], [-88, 13.2, -2.5], [62, -10, 2.9], [36, -13.3, 2.5]].map(([x, z, r]) => [x, FY, z, r]); jets(hangar, JF, hj); blob(hangar, hj, 17, 8);
    crew(hangar, [[17, FY, 7.6, 1, GR], [18.4, FY, 6.8, 3.6, BR], [2, FY, -7.8, 1, GR], [-23, FY, 7.2, .4, WH], [-28, FY, -7, 2, GR], [-29.3, FY, -7.4, 0, BL], [-62, FY, 7, 1, BR], [-70, FY, -7, 1, GR], [44, FY, -5, 1, Y]]);

    /* elevator platform: rides down with the camera */
    const lift = new T.Group(); { const B = Batch(T), cx = (LIFT.x0 + LIFT.x1) / 2, cz = (LIFT.z0 + LIFT.z1) / 2, w = LIFT.x1 - LIFT.x0, d = LIFT.z1 - LIFT.z0; B.box(w, 1.1, d, '#3a4246', cx, -.55, cz); for (const [a, b, c, e] of [[w - 1, .3, 0, d / 2 - .6], [w - 1, .3, 0, -d / 2 + .6], [.3, d - 1, w / 2 - .6, 0], [.3, d - 1, -w / 2 + .6, 0]]) B.box(a, .03, b, '#d6a92c', cx + c, .015, cz + e); for (let k = 0; k <= w; k += 2.2) B.box(.08, 1.1, .08, '#9aa6aa', LIFT.x0 + k, .55, LIFT.z1); B.box(w, .07, .07, '#9aa6aa', cx, 1.1, LIFT.z1); lift.add(new T.Mesh(B.geo(), painted)) } sc.add(lift);

    /* ---------------------------------------------------------- log pages: loose paper that settles into clean records */
    const LOGS = [['12/10 AWE3 dr intlk flt lndg 3', '-- reseated conn, ok??', '(no hull#)', 'Elevator 3 door interlock', '2026-12-10', 'Connector corrosion', '93%'], ['2026-13-02 VCHT zn4 clogd,', 'flushed manualy,', '12 heads OOS', 'Zone 4 collection main', '2026-12-02', 'Scale blockage', '88%'], ['AAG ENG 2 TWISTER H2O', 'OVERTEMP 74C SECURED', 'RECOVERY 20 MIN', 'Engine 2 water twister', '2026-11-21', 'Water over temperature', '96%'], ['cat 2 pcm smell burning,', 'arc marks found,', 'pulled module', 'Catapult 2 power module', '2026-12-09', 'Electrical arcing', '97%']];
    const pages = tex(2048, 1024, (g, W, Hh) => LOGS.forEach((l, i) => {
      const x = i * 512; g.save(); g.beginPath(); g.rect(x, 0, 512, 512); g.clip(); g.fillStyle = ['#d9d3bf', '#d3cdb6', '#ddd8c8', '#cfc8b0'][i]; g.fillRect(x, 0, 512, 512); g.strokeStyle = 'rgba(70,110,130,.35)'; g.lineWidth = 2; for (let y = 110; y < 512; y += 46) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 512, y); g.stroke() }
      const s = g.createRadialGradient(x + 390, 390, 40, x + 390, 390, 62); s.addColorStop(0, 'rgba(110,70,30,.05)'); s.addColorStop(.75, 'rgba(110,70,30,.32)'); s.addColorStop(1, 'rgba(110,70,30,0)'); g.fillStyle = s; g.fillRect(x, 0, 512, 512); g.translate(x + 34, 90); g.rotate(-.045 + i * .02); g.fillStyle = '#1d2a4a'; g.font = '700 37px "Bradley Hand","Segoe Print","Comic Sans MS",cursive'; for (let k = 0; k < 3; k++) g.fillText(l[k], (k % 2) * 14, 60 + k * 92 + (rnd() - .5) * 14); g.strokeStyle = '#b3352b'; g.lineWidth = 5; g.beginPath(); g.ellipse(96, 46, 130, 40, -.04, 0, 6.6); g.stroke(); g.restore();
      g.fillStyle = '#06201f'; g.fillRect(x, 512, 512, 512); g.strokeStyle = '#2fd08a'; g.lineWidth = 8; g.strokeRect(x + 4, 516, 504, 504); g.fillStyle = '#eef5f3'; g.font = '700 38px Inter,Arial,sans-serif'; g.fillText(l[3], x + 36, 594, 440); [['Date', l[4]], ['Ship', 'CVN-78'], ['Fault', l[5]], ['Confidence', l[6]]].forEach(([a, b], k) => { g.font = '500 28px Inter,Arial,sans-serif'; g.fillStyle = '#8fb0ae'; g.fillText(a, x + 36, 680 + k * 76); g.fillStyle = k === 3 ? '#2fd08a' : '#eef5f3'; g.font = '600 32px Inter,Arial,sans-serif'; g.fillText(b, x + 210, 680 + k * 76, 270) });
    }));
    const pageM = std({ map: pages, side: T.DoubleSide, roughness: .85, emissive: '#fff', emissiveMap: pages, emissiveIntensity: .16 }), cleanM = new T.MeshBasicMaterial({ map: pages, side: T.DoubleSide, toneMapped: false, color: '#dfe9e6' });
    const cards = []; for (let i = 0; i < 40; i++) {
      const k = i % 4, face = row => { const g = new T.PlaneGeometry(1.75, 1.75), uv = g.attributes.uv; for (let j = 0; j < 4; j++) uv.setXY(j, (k + uv.getX(j)) / 4, (uv.getY(j) + row) / 2); return g };
      const g = new T.Group(), a = new T.Mesh(face(1), pageM), b = new T.Mesh(face(0), cleanM); g.add(a, b); hangar.add(g);
      const col = Math.floor(i / 4), side = i % 2 ? 1 : -1, row = Math.floor(i / 2) % 2, x = 12 - col * 5.2;
      cards.push({ g, a, b, x, from: [x + (rnd() - .5) * 7, 9.2 + rnd() * 6, (rnd() - .5) * 11], rot: [(rnd() - .5) * 2.4, (rnd() - .5) * 3 + 1.4, (rnd() - .5) * 2.4], to: [x, 10.6 + row * 2.1, side * 4.6], ry: Math.PI / 2 - side * .62, w: rnd() * 6.3 });
    }

    /* ---------------------------------------------------------- arresting gear room */
    const RX0 = -145, A = Batch(T), AM = Batch(T), AL = Batch(T);
    A.box(35, .3, 34, '#4a5558', -127.6, FY - .15, 0); A.box(35, .3, 34, '#4b5659', -127.6, CY + .6, 0); for (const s of [-1, 1]) A.box(35, 10, .3, '#6f7d7e', -127.6, 12.2, s * 16); A.box(.3, 10, 34, '#6f7d7e', RX0, 12.2, 0);
    for (let x = -143; x < -111; x += 4) { A.box(.35, .8, 32, '#717d80', x, CY + .1, 0); for (const s of [-1, 1]) A.box(.3, 9, .5, '#5f6d6e', x, 12, s * 15.6) } for (let z = -14; z <= 14; z += 4) A.box(.5, 9, .3, '#5f6d6e', -144.7, 12, z);
    for (const [z, y, r, c] of [[-12, 15, .3, '#b5bdbc'], [-11, 15.2, .16, '#3f7f9c'], [12, 14.6, .22, '#a8433a'], [11.2, 15.1, .3, '#b5bdbc']]) A.cyl(r, r, 34, c, -128, y, z, 0, 0, Math.PI / 2, 12);
    for (const [x, z] of [[-137, -6], [-137, 6], [-122, -6], [-122, 6]]) { A.box(4, .16, .7, '#d6dcda', x, CY - .5, z); AL.box(3.8, .05, .5, '#fff3da', x, CY - .61, z) }
    // engine bed, cable drum, motor, water twister
    A.box(15, .8, 5.4, '#4d585c', -131, FY + .4, -4.6); for (const x of [-137.6, -131.4]) A.box(.5, 3.6, 3.4, '#5f6c70', x, FY + 2.3, -4.6);
    for (const x of [-137, -132]) AM.cyl(2.05, 2.05, .24, '#8b979b', x, FY + 3.1, -4.6, 0, 0, Math.PI / 2, 40);
    for (let k = 0; k < 24; k++) AM.add(new T.TorusGeometry(1.5, .1, 8, 40), '#b9b19c', -136.7 + k * .19, FY + 3.1, -4.6, 0, Math.PI / 2);
    AM.cyl(.3, .3, 9, '#aeb8ba', -130.5, FY + 3.1, -4.6, 0, 0, Math.PI / 2); A.cyl(1.25, 1.25, 3, '#4f7d8c', -128.4, FY + 3.1, -4.6, 0, 0, Math.PI / 2, 28); for (let k = 0; k < 10; k++) A.cyl(1.36, 1.36, .1, '#456f7d', -129.7 + k * .28, FY + 3.1, -4.6, 0, 0, Math.PI / 2, 28);
    A.cyl(1.5, 1.6, 2.6, '#b87f3a', -124.6, FY + 2.3, -4.9, 0, 0, 0, 28); A.add(new T.SphereGeometry(1.5, 28, 12, 0, 7, 0, 1.57), '#b87f3a', -124.6, FY + 3.6, -4.9); for (let k = 0; k < 14; k++) AM.cyl(.07, .07, .16, '#cfd6d5', -124.6 + Math.cos(k * .449) * 1.55, FY + 3.66, -4.9 + Math.sin(k * .449) * 1.55, 0, 0, 0, 6); A.cyl(.2, .2, 5, '#3f7f9c', -124.6, 13.6, -4.9);
    // sheaves and the cable
    const ropeP = [[-134.4, FY + 4.62, -4.6], [-133.2, FY + 5, -2.2], [-131.6, FY + 4.7, -.4], [-129.6, FY + 3.6, .6], [-127.4, FY + 3.05, .9], [-125, FY + 3.4, 1], [-123.6, FY + 5.4, 1.1], [-123.4, FY + 9, 1.1]].map(p => new T.Vector3(...p)), ropeC = new T.CatmullRomCurve3(ropeP);
    AM.add(new T.TorusGeometry(1.0, .16, 10, 40), '#8b979b', -124.7, FY + 4.5, 1.05); AM.cyl(.95, .95, .12, '#66747a', -124.7, FY + 4.5, 1.05, Math.PI / 2, 0, 0, 36); A.box(.4, 5, .3, '#5f6c70', -124.7, FY + 2.4, .5); A.box(1.8, .3, 1.6, '#4d585c', -124.7, FY + .15, .3);
    const ropeTex = tex(128, 128, (g, w, h) => { g.fillStyle = '#4b4740'; g.fillRect(0, 0, w, h); g.lineWidth = 15; for (let i = -4; i < 9; i++) { g.strokeStyle = i % 2 ? '#b7b0a2' : '#968f80'; g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32 + 64, h); g.stroke() } }, [90, 2]);
    room.add(new T.Mesh(new T.TubeGeometry(ropeC, 220, .1, 14), std({ map: ropeTex, bumpMap: ropeTex, bumpScale: .03, roughness: .36, metalness: .75 })));
    // laser wear gauge around the worn length
    const fault = ropeC.getPointAt(.52), ft = ropeC.getTangentAt(.52), gauge = new T.Group(); gauge.position.copy(fault); gauge.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), ft); room.add(gauge);
    { const B = Batch(T); B.add(new T.TorusGeometry(.46, .07, 12, 40), '#20282b'); for (let k = 0; k < 3; k++) { const a = k * 2.094 + .5; B.box(.2, .24, .24, '#c79a28', Math.cos(a) * .52, Math.sin(a) * .52, 0, 0, 0, a) } gauge.add(new T.Mesh(B.geo(), painted)); A.box(.14, FY + 3 - FY - .4, .14, '#5f6c70', fault.x, FY + 1.5, fault.z + .05); A.box(.8, .12, .8, '#4d585c', fault.x, FY + .06, fault.z) }
    const wearU = { ...U, hot: { value: 0 } };
    const wear = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(Array.from({ length: 12 }, (_, i) => ropeC.getPointAt(.44 + i * .0145))), 60, .116, 14), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: wearU, vertexShader: 'varying vec2 vU;void main(){vU=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vU;uniform float time,hot;void main(){float e=smoothstep(0.,.4,vU.x)*smoothstep(1.,.6,vU.x);float s=.55+.45*smoothstep(.2,.9,fract(vU.x*9.+vU.y*2.));gl_FragColor=vec4(vec3(1.,.27,.13)*e*s*hot*(1.1+.35*sin(time*3.)),1.);}' })); room.add(wear);
    const laser = new T.Group(); gauge.add(laser); for (let k = 0; k < 3; k++) { const m = new T.Mesh(new T.CylinderGeometry(.008, .008, .4, 5), new T.MeshBasicMaterial({ color: '#ff4a35', toneMapped: false })), a = k * 2.094 + .5; m.position.set(Math.cos(a) * .27, Math.sin(a) * .27, 0); m.rotation.z = a + Math.PI / 2; laser.add(m) }
    // side equipment, workbench, tablet
    for (let k = 0; k < 5; k++) { A.box(2.2, 3.4, 1.1, '#7f8b8c', -140 + k * 2.4, FY + 1.7, -14.8); AL.box(.5, .3, .04, k === 2 ? '#e9bf55' : '#2fd08a', -140.4 + k * 2.4, FY + 2.8, -14.22); for (let j = 0; j < 5; j++) A.box(1.5, .06, .04, '#4b5659', -140 + k * 2.4, FY + .7 + j * .25, -14.23) }
    A.box(3.4, .12, 1.4, '#b5bdbc', -138, FY + 1.1, 5.5); for (const [a, b] of [[-1.5, -.5], [1.5, -.5], [-1.5, .5], [1.5, .5]]) A.box(.1, 1.1, .1, '#5f6c70', -138 + a, FY + .55, 5.5 + b); A.box(.9, .4, .5, '#a8433a', -138.8, FY + 1.36, 5.4);
    room.add(new T.Mesh(A.geo(), painted), new T.Mesh(AM.geo(), metal), new T.Mesh(AL.geo(), lamp));
    crew(room, [[-129.7, FY, 2.7, 1.2, GR], [-128, FY, 3, 1.9, WH], [-139.4, FY, -.4, .6, GR]]);
    const tablet = new T.Mesh(new T.BoxGeometry(.05, .26, .38), new T.MeshBasicMaterial({ color: '#6df0bd', toneMapped: false })); tablet.position.set(-129.2, FY + 1.1, 2.45); tablet.rotation.set(0, .7, .7); room.add(tablet);

    /* ---------------------------------------------------------- under the hull */
    const props = [], bladeGeo = (() => { const g = new T.PlaneGeometry(2.3, 3, 8, 14), P = g.attributes.position; for (let i = 0; i < P.count; i++) { const r = (P.getY(i) + 1.5) / 3, w = Math.sin(Math.pow(r, .8) * Math.PI * .86 + .32); const x = P.getX(i) * w + r * r * .9, tw = 1.05 - r * .65; P.setXYZ(i, x * Math.sin(tw), .7 + r * 2.7, x * Math.cos(tw)) } g.computeVertexNormals(); return g })();
    const bronze = std({ color: '#a07a3e', roughness: .3, metalness: .85, side: T.DoubleSide }), hubB = Batch(T);
    for (const z of [-15, -6.4, 6.4, 15]) { const g = new T.Group(); g.position.set(-153, -7.6, z); for (let i = 0; i < 5; i++) { const b = new T.Mesh(bladeGeo, bronze); b.rotation.x = i * Math.PI * .4; g.add(b) } const h = new T.Mesh(new T.CylinderGeometry(.85, .7, 2.4, 20), bronze), c = new T.Mesh(new T.ConeGeometry(.7, 1.5, 20), bronze); h.rotation.z = -Math.PI / 2; c.rotation.z = Math.PI / 2; c.position.x = -1.95; g.add(h, c); below.add(g); props.push(g); hubB.cyl(.45, .45, 34, '#59646a', -135, -7.6, z, 0, 0, Math.PI / 2, 12); for (const dx of [-148, -138]) hubB.box(.8, 5.5, .35, '#4a1a17', dx, -5, z * .97, z > 0 ? .3 : -.3) }
    for (const z of [-10.7, 10.7]) hubB.box(5, 9, .8, '#5b201c', -161.5, -5.5, z); below.add(new T.Mesh(hubB.geo(), painted));
    const shaft = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, uniforms: { ...U, k: { value: 1 } }, vertexShader: 'varying vec2 vU;varying float vS;void main(){vU=uv;vec4 w=modelMatrix*vec4(position,1.);vS=modelMatrix[3].x;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: `varying vec2 vU;varying float vS;uniform float time,k;${NOISE}void main(){float a=smoothstep(0.,.5,vU.x)*smoothstep(1.,.5,vU.x)*pow(vU.y,1.6);a*=.5+.5*vn(vec2(vU.x*7.+vS,time*.25));gl_FragColor=vec4(vec3(.10,.34,.36)*a*k*.36,1.);}` });
    const rays = []; for (let i = 0; i < 16; i++) { const m = new T.Mesh(new T.PlaneGeometry(14 + rnd() * 26, 130), shaft); m.position.set(-230 + i * 34 + rnd() * 20, -62, (i % 2 ? 1 : -1) * (42 + rnd() * 50)); m.rotation.set(.12 * (i % 2 ? 1 : -1), 0, .2); deep.add(m); rays.push(m) }
    const SN = small ? 900 : 2200, snowP = new Float32Array(SN * 3); for (let i = 0; i < SN * 3; i++) snowP[i] = rnd();
    const snowG = new T.BufferGeometry(); snowG.setAttribute('position', new T.BufferAttribute(snowP, 3));
    const snow = new T.Points(snowG, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { ...U, px: { value: 1 } }, vertexShader: 'uniform float time,px;varying float vA;void main(){vec3 b=vec3(70.);vec3 p=position*b+vec3(time*.5,-time*.35,sin(time*.2+position.x*20.)*.8);p=mod(p-cameraPosition+b*.5,b)-b*.5+cameraPosition;vec4 m=viewMatrix*vec4(p,1.);float d=-m.z;vA=smoothstep(36.,8.,d)*smoothstep(.6,3.,d)*step(p.y,-.5);gl_PointSize=px*clamp(26./d,1.,5.);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying float vA;void main(){float r=length(gl_PointCoord-.5);gl_FragColor=vec4(vec3(.45,.8,.78)*smoothstep(.5,.1,r)*vA*.6,1.);}' })); snow.frustumCulled = false; deep.add(snow);
    // an unmanned underwater vehicle, inspecting with its lamp
    const glowT = tex(128, 128, g => { const a = g.createRadialGradient(64, 64, 0, 64, 64, 64); a.addColorStop(0, 'rgba(255,255,255,1)'); a.addColorStop(.18, 'rgba(255,255,255,.55)'); a.addColorStop(.5, 'rgba(255,255,255,.1)'); a.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = a; g.fillRect(0, 0, 128, 128) });
    const glow = (parent, c, s, x, y, z, o = 1) => { const m = new T.Sprite(new T.SpriteMaterial({ map: glowT, color: c, blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: o, fog: false })); m.scale.setScalar(s); m.position.set(x, y, z); parent.add(m); return m };
    const uuv = new T.Group(); { const B = Batch(T); B.cyl(.55, .55, 5.4, '#dba632', 0, 0, 0, 0, 0, Math.PI / 2, 24); B.add(new T.SphereGeometry(.55, 24, 14), '#1a2226', 2.7, 0, 0); B.add(new T.ConeGeometry(.55, 1.6, 24), '#dba632', -3.5, 0, 0, 0, 0, Math.PI / 2); B.box(.5, .1, .1, '#dba632', 0, .6, 0); for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + .78; B.box(.7, .9, .08, '#1a2226', -3.3, Math.cos(a) * .62, Math.sin(a) * .62, a) } B.cyl(.57, .57, .5, '#1a2226', .9, 0, 0, 0, 0, Math.PI / 2, 24); B.box(.12, .7, .12, '#1a2226', -1, .8, 0); uuv.add(new T.Mesh(B.geo(), painted)) }
    const cone = new T.Mesh(new T.ConeGeometry(4.6, 20, 32, 1, true), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, blending: T.AdditiveBlending, vertexShader: 'varying float vY;varying vec3 vN,vV;void main(){vY=uv.y;vN=normalize(normalMatrix*normal);vec4 m=modelViewMatrix*vec4(position,1.);vV=normalize(-m.xyz);gl_Position=projectionMatrix*m;}', fragmentShader: 'varying float vY;varying vec3 vN,vV;void main(){float e=pow(abs(dot(vN,vV)),1.6);gl_FragColor=vec4(vec3(.55,.95,.85)*pow(vY,2.2)*e*.42,1.);}' })); cone.rotation.z = Math.PI / 2; cone.position.x = 13; uuv.add(cone);
    glow(uuv, '#c8fff0', 2.6, 3.2, 0, 0); uuv.position.set(-172, -12, 17); uuv.rotation.set(0, .32, .16); below.add(uuv); const lampU = new T.SpotLight('#c8fff0', 0, 60, .34, .6, 1); lampU.position.set(3.4, 0, 0); lampU.target.position.set(20, 0, 0); uuv.add(lampU, lampU.target);

    /* ---------------------------------------------------------- the deep: the keeper of the locker */
    const armU = { ...U, wake: { value: 0 } };
    const armM = new T.ShaderMaterial({
      uniforms: armU, side: T.FrontSide,
      vertexShader: 'attribute float along;attribute float id;uniform float time;varying vec2 vU;varying float vA,vI;varying vec3 vN,vW;void main(){vU=uv;vA=along;vI=id;vec3 p=position;float s=along*along;p.x+=sin(time*.32+id*2.1+along*4.)*9.*s;p.y+=sin(time*.27+id*1.3+along*3.)*6.*s;p.z+=cos(time*.29+id*1.7+along*4.)*8.*s;vec4 w=modelMatrix*vec4(p,1.);vW=w.xyz;vN=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `precision highp float;varying vec2 vU;varying float vA,vI;varying vec3 vN,vW;uniform float time,fogD,wake;uniform vec3 fogC;${SKY}${NOISE}
      void main(){vec3 N=normalize(vN),V=cameraPosition-vW;float d=length(V);V/=d;
       float mott=vI>8.?fbm(vW.xy*.09)*1.1:fbm(vec2(vA*46.,vU.y*7.+vI*3.));vec3 c=mix(vec3(.006,.030,.036),vec3(.020,.090,.090),mott);
       c*=.35+.9*max(N.y,0.);c+=vec3(.05,.30,.27)*pow(1.-max(dot(N,V),0.),3.2)*.55;
       float rows=72.,cell=vA*rows;vec2 q=vec2(fract(cell)-.5,0.);float inner=abs(fract(vU.y+.5)-.5)*6.2832;float side=abs(inner-.34)*mix(3.4,2.2,vA);
       float r=length(vec2(q.x*.9,side));float cup=smoothstep(.36,.22,r)*smoothstep(.10,.2,r)+smoothstep(.12,.0,r)*.8;
       float pulse=pow(.5+.5*sin(vA*22.-time*1.5+vI*1.7),6.);vec3 bio=mix(vec3(.10,.85,.62),vec3(.20,.62,1.),fract(vI*.37));
       c+=bio*pulse*wake*.05*smoothstep(.05,.3,vA);c+=bio*cup*(.35+pulse*1.6)*wake*smoothstep(.03,.2,vA);
       if(vI>8.){float sp=smoothstep(.45,.75,fbm(vW.xy*.09))*smoothstep(.3,.7,vn(vW.xy*.03+time*.12));c=c*.6+vec3(.04,.36,.27)*sp*wake*.45;}
       float f=1.-exp(-fogD*fogD*d*d*.85);gl_FragColor=vec4(mix(c,waterCol(-V,fogC),f),1.);${OUT}}` });
    const tips = [];
    const arm = (i, base, yaw, len, r0, lean, curl, twist) => { // integrate a heading so the arm rises, leans in, then coils
      const n = small ? 110 : 170, rad = 16, pts = [], p = new T.Vector3(...base), out = new T.Vector3(Math.cos(yaw), 0, Math.sin(yaw)), up = new T.Vector3(0, 1, 0), sideV = new T.Vector3().crossVectors(out, up); let a = lean;
      for (let k = 0; k <= n; k++) { const s = k / n; pts.push(p.clone()); a += (curl[0] * Math.sin(s * 3.6) + curl[1] * Math.pow(s, 5)) / n; p.addScaledVector(out, Math.sin(a) * len / n).addScaledVector(up, Math.cos(a) * len / n).addScaledVector(sideV, Math.sin(s * 3 + i) * twist / n) }
      const pos = [], nor = [], uv = [], al = [], id = [], idx = [], t = new T.Vector3(), nn = new T.Vector3(), b = new T.Vector3();
      for (let k = 0; k <= n; k++) { const s = k / n; t.subVectors(pts[Math.min(n, k + 1)], pts[Math.max(0, k - 1)]).normalize(); b.copy(sideV).addScaledVector(t, -sideV.dot(t)).normalize(); nn.crossVectors(b, t).normalize(); if (curl[1] > 0) nn.negate(); const r = r0 * Math.pow(1 - s, .85) + .28;
        for (let j = 0; j <= rad; j++) { const q = j / rad * Math.PI * 2, c = Math.cos(q), e = Math.sin(q), sq = 1 - .22 * Math.max(0, c); const x = -nn.x * c * sq + b.x * e, y = -nn.y * c * sq + b.y * e, z = -nn.z * c * sq + b.z * e; pos.push(pts[k].x + x * r, pts[k].y + y * r, pts[k].z + z * r); nor.push(x, y, z); uv.push(s, j / rad); al.push(s); id.push(i) } }
      const w = rad + 1; for (let k = 0; k < n; k++) for (let j = 0; j < rad; j++) { const q = k * w + j; idx.push(q, q + 1, q + w, q + 1, q + w + 1, q + w) }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('along', new T.Float32BufferAttribute(al, 1)); g.setAttribute('id', new T.Float32BufferAttribute(id, 1)); g.setIndex(idx);
      { const A0 = new T.Vector3().fromArray(pos, 0), B0 = new T.Vector3().fromArray(pos, 3), C0 = new T.Vector3().fromArray(pos, w * 3), fn = new T.Vector3().crossVectors(B0.clone().sub(A0), C0.clone().sub(A0)); if (fn.dot(new T.Vector3().fromArray(nor, 0)) < 0) for (let q = 0; q < idx.length; q += 3) { const s = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = s } g.setIndex(idx) }
      const m = new T.Mesh(g, armM); m.frustumCulled = false; deep.add(m); tips[i] = pts;
    };
    //   base                yaw    length radius lean  curl(near,tip) twist
    arm(0, [-62, -262, -20], 2.9, 330, 15, .5, [-.9, -13], 30);
    arm(1, [-34, -262, 14], 2.3, 285, 13, .35, [-.6, -15], -26);
    arm(2, [58, -262, 4], .3, 320, 15, .55, [-1.0, -13], -22);
    arm(3, [38, -262, 18], .85, 250, 12, .42, [-.5, -16], 34);
    arm(4, [-14, -262, -40], -2.1, 330, 14, .3, [-.5, -12], 22);
    arm(5, [18, -262, -44], -1.0, 340, 14, .34, [-.6, -12], -28);
    arm(6, [82, -262, -30], -.25, 350, 15, .62, [-.7, -11], 18);
    arm(7, [-90, -262, -34], 3.4, 350, 15, .62, [-.7, -11], -18);
    const headG = new T.SphereGeometry(1, 64, 40); { const P = headG.attributes.position; for (let i = 0; i < P.count; i++) { const y = P.getY(i), z = P.getZ(i), k = y > 0 ? 1 + y * .12 : 1 - .32 * y * y; P.setXYZ(i, P.getX(i) * k * 64, y * (y > 0 ? 82 : 60), z * k * 58) } headG.computeVertexNormals(); const n = P.count; headG.setAttribute('along', new T.Float32BufferAttribute(new Float32Array(n), 1)); headG.setAttribute('id', new T.Float32BufferAttribute(new Float32Array(n).fill(9), 1)) }
    const head = new T.Mesh(headG, armM); head.position.set(4, -214, -34); deep.add(head);
    const eyeU = { ...U, open: { value: 0 } }, eyes = []; for (const s of [-1, 1]) { const m = new T.Mesh(new T.PlaneGeometry(30, 18), new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: eyeU, vertexShader: 'varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 vU;uniform float open,time;${NOISE}void main(){vec2 p=vU*vec2(1.,1.15);float lid=open*(1.-p.x*p.x)*.62;float in1=smoothstep(.10,-.06,abs(p.y)-lid);float r=length(p*vec2(1.25,.95));float iris=smoothstep(.62,.18,r)*(.6+.4*vn(vec2(atan(p.y,p.x)*7.,r*5.)));float slit=smoothstep(.035,.10,abs(p.y)+max(0.,abs(p.x)-.34)*.6);vec3 c=mix(vec3(.08,.75,.52),vec3(.75,1.,.62),smoothstep(.5,.1,r))*iris*slit*in1*1.1;c+=vec3(.03,.32,.24)*exp(-r*r*3.2)*open*.55;gl_FragColor=vec4(c*smoothstep(1.,.8,abs(vU.x))*smoothstep(1.,.75,abs(vU.y)),1.);}` })); m.position.set(4 + s * 27, -176, 24); m.rotation.set(.1, s * .42, -s * .1); m.renderOrder = 4; deep.add(m); eyes.push(m) }

    /* ---------------------------------------------------------- surface: unmanned craft and the link home */
    const usvGeo = L => { const B = Batch(T), xs2 = Array.from({ length: 31 }, (_, i) => -L / 2 + i * L / 30), W = L * .068; const g = loft(T, xs2, x => { const t = (x + L / 2) / L, w = W * (t > .55 ? Math.max(.03, 1 - Math.pow((t - .55) / .45, 2)) : 1), sh = 2.5 + Math.pow(Math.max(0, t - .4), 2) * 3.4; const P = [[sh, w * .82], [1.5, w], [.35, w * .96], [-.8, w * .7], [-1.6, .05]]; return [[sh, 0], ...P.map(([y, z]) => [y, -z]), ...P.slice().reverse(), [sh, 0]] }, y => y > .4 ? '#8f9b9f' : '#1a1f22'); B.add(g, '#8f9b9f');
      B.box(.3, 3, W * 1.9, '#7f8b90', -L / 2, 1, 0); const hs = (w, h, d, x, y, c = '#87949a') => { const s = new T.CylinderGeometry(.72, 1, 1, 4, 1); s.rotateY(Math.PI / 4); B.add(s, c, x, y, 0, 0, 0, 0, [w * .707, h, d * .707]) }; hs(L * .24, 2.6, W * 1.5, -L * .02, 4.2); hs(L * .11, 1.7, W, -L * .02, 6.2); hs(L * .13, 1.2, W * 1.3, -L * .3, 3.2, '#5c686d');
      B.cyl(.09, .16, 6, '#a4afb3', -L * .03, 9.6, 0, 0, 0, 0, 8); B.box(.14, .14, 2.6, '#a4afb3', -L * .03, 10.8, 0); B.add(new T.SphereGeometry(.55, 18, 12), '#dfe5e4', -L * .03, 12.9, 0); B.add(new T.SphereGeometry(.42, 18, 12), '#dfe5e4', -L * .1, 5.9, 0); B.box(L * .2, .35, W * 1.3, '#0e2027', L * .012, 4.5, 0);
      for (const s of [-1, 1]) for (let k = -L * .46; k < L * .3; k += 2) { B.cyl(.03, .03, .8, '#c3cbcc', k, 2.9, s * W * .8, 0, 0, 0, 5) } return B.geo() };
    const uG = usvGeo(40), boats = [[262, 96, 1], [150, 190, 1], [60, 330, 1], [330, -170, 1]].map(([x, z], i) => { const g = new T.Group(); g.add(new T.Mesh(uG, painted)); g.position.set(x, 0, z); surface.add(g); glow(g, '#6df0bd', i ? 9 : 4.5, -1.2, 13.4, 0); glow(g, '#fff0d0', i ? 5 : 2, 1, 7.4, 0, .7); return g });
    const linkU = { ...U, on: { value: 0 } }, linkM = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: linkU, vertexShader: 'varying float vX;void main(){vX=uv.x;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying float vX;uniform float time,on;void main(){float p=smoothstep(.90,1.,fract(vX*3.-time*.34))+smoothstep(.94,1.,fract(-vX*2.-time*.26));float d=smoothstep(on+.001,on-.04,vX);gl_FragColor=vec4(vec3(.18,.95,.62)*(.24+p*1.6)*d,1.);}' });
    const mastTop = new T.Vector3(-43, 68, 31); boats.forEach((b, i) => { const a = new T.Vector3(b.position.x - 1.2, 13.4, b.position.z), m = a.clone().lerp(mastTop, .5); m.y += 14 + a.distanceTo(mastTop) * .14; surface.add(new T.Mesh(new T.TubeGeometry(new T.QuadraticBezierCurve3(a, m, mastTop), 80, i ? .28 : .14, 6), linkM)) });

    /* ---------------------------------------------------------- lights you can see */
    outside.add(new T.Mesh(S.geo(), painted), new T.Mesh(D.geo(), painted), new T.Mesh(G.geo(), lamp));
    { const p = [], c = [], s = [], q = new T.Color(), pt = (x, y, z, k, z2) => { p.push(x, y, z); q.set(k); c.push(q.r, q.g, q.b); s.push(z2) };
      DECK.forEach((a, i) => { const b = DECK[(i + 1) % DECK.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (i > 2 && i < 6) return; for (let k = 4; k < l; k += 11) pt(a[0] + (b[0] - a[0]) * k / l, 20.25, a[1] + (b[1] - a[1]) * k / l, '#4aa8ff', 1.7) });
      for (let k = 0; k <= 20; k++) { const x = -160 + k * 9.4; pt(x, 20.15, 4 - (x + 166) * .17, '#dff6ff', 1.2); pt(x, 20.15, -16 - (x + 166) * .17, '#dff6ff', 1.2) } for (let k = 0; k < 9; k++) pt(-168, 20.2, -14 + k * 2, '#3df09a', 1.5);
      for (const [x, y, z, k, w] of [[-43, 69, 31, '#ff4a38', 6], [-43, 60, 26.8, '#ff4a38', 3.4], [-43, 60, 35.2, '#ff4a38', 3.4], [-57, 31, 26, '#ffd9a0', 7], [-45, 31, 26, '#ffd9a0', 7], [-33, 31, 26, '#ffd9a0', 7], [172, 21, 0, '#dff6ff', 3], [-31, 42, 31, '#ffd9a0', 5]]) pt(x, y, z, k, w);
      for (let k = 0; k < 12; k++) pt(-52 + k * 1.7, 42.3, 26.2, '#ffcf90', 2.2);
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('color', new T.Float32BufferAttribute(c, 3)); g.setAttribute('sz', new T.Float32BufferAttribute(s, 1));
      const m = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { ...U, px: snow.material.uniforms.px, map: { value: glowT }, vh: { value: 800 } }, vertexShader: 'attribute vec3 color;attribute float sz;uniform float vh,px,dawn;varying vec3 vC;void main(){vC=color*(1.-dawn*.45);vec4 m=modelViewMatrix*vec4(position,1.);gl_PointSize=max(3.*px,sz*vh*projectionMatrix[1][1]*.5/-m.z);gl_Position=projectionMatrix*m;}', fragmentShader: 'uniform sampler2D map;varying vec3 vC;void main(){gl_FragColor=vec4(vC*texture2D(map,gl_PointCoord).a,1.);}' })); m.frustumCulled = false; outside.add(m); outside.userData.lights = m }

    /* ---------------------------------------------------------- Blender-built aircraft
     * tools/blender/build_assets.py makes a generic strike fighter (spread and folded) with baked ambient
     * occlusion and weathering. When the loader and files are there, they replace the procedural jets in
     * place: same origin on the deck, nose toward +X. Without them the procedural jets stay. */
    if (T.GLTFLoader) {
      const ld = new T.GLTFLoader(), get = n => new Promise((res, rej) => ld.load(models + n + '.glb?v=1', g => {
        let mesh = null; g.scene.updateMatrixWorld(true); g.scene.traverse(o => { if (o.isMesh && !mesh) mesh = o });
        if (!mesh) return rej(new Error('no mesh in ' + n));
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), mat = mesh.material;
        mat.side = T.FrontSide; mat.envMapIntensity = .85; ['map', 'roughnessMap', 'aoMap'].forEach(k => { if (mat[k]) mat[k].anisotropy = Math.min(8, R.capabilities.getMaxAnisotropy()) });
        res({ geo, mat }) }, undefined, rej));
      get('blast_deflector').then(k => { jbdSet.geometry = k.geo; jbdSet.material = k.mat; jbdGeo.dispose() }).catch(e => console.warn('[journey] blast deflector not loaded', e));
      get('tow_tractor').then(k => { tugSet.geometry = k.geo; tugSet.material = k.mat; tugGeo.dispose() }).catch(e => console.warn('[journey] tow tractor not loaded', e));
      Promise.all([get('strike_fighter'), get('strike_fighter_folded')]).then(([open, fold]) => {
        JETSETS.forEach(({ m, folded }) => { const k = folded ? fold : open; m.geometry = k.geo; m.material = k.mat });
        JO.dispose(); JF.dispose();
      }).catch(e => console.warn('[journey] detail aircraft not loaded; procedural jets kept', e));
    }

    /* ---------------------------------------------------------- one frame */
    // No shadow maps here, on purpose: the journey is a night scene lit by deck floodlights and a grazing sun, and a
    // sun shadow map was tested (Dec 30) and changed almost no pixels while doubling draw calls. Contact darkness comes from baked AO.
    const proj = { x: 0, y: 0, on: false }; // project() fills this one object, every frame
    const st = { p: [0, 0, 0], t: [0, 0, 0], fov: 40 }, look = new T.Vector3(), v = new T.Vector3(), air = new T.Color(), sea1 = new T.Color('#04272d').convertSRGBToLinear(), sea2 = new T.Color('#021216').convertSRGBToLinear();
    let W = 1, Hh = 1, u = 0, shiftX = 0, shiftY = 0;
    const api = {
      resize(w, h, dpr) { W = w; Hh = h; R.setPixelRatio(dpr); R.setSize(w, h, false); snow.material.uniforms.px.value = dpr; outside.userData.lights.material.uniforms.vh.value = h * dpr; cam.aspect = w / h; const wide = w > 900; shiftX = wide ? -.15 : 0; shiftY = wide ? 0 : .17; },
      seek(x) { u = x },
      // Height of the viewpoint above (or below) the waterline, for the depth gauge.
      get height() { return st.p[1] },
      // How dark to draw the page cover while the camera passes through deck plating.
      get stats() { return R.info.render },
      get cover() { return smooth(3.24, 3.38, u) * (1 - smooth(3.6, 3.7, u)) },
      // Returns the same object every call (no per-frame allocation): read it before the next call.
      project(p) { v.fromArray(p).project(cam); proj.x = (v.x * .5 + .5) * W; proj.y = (-v.y * .5 + .5) * Hh; proj.on = v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1; return proj },
      sources: () => [[1, .86], [3, .8], [2, .62], [5, .5]].map(([i, k]) => tips[i][Math.round((tips[i].length - 1) * k)].toArray()),
      fault: [fault.x, fault.y + .6, fault.z],
      // `time` in seconds; `mx`, `my` in -1..1 lean the view toward the pointer.
      render(time, mx = 0, my = 0) {
        route(u, st); U.time.value = time;
        const inside = smooth(1.6, 1.9, u) * (1 - smooth(3.4, 3.5, u)), under = st.p[1] < 0 && u > 3.45, sway = 1 - inside * .75;
        cam.position.set(st.p[0], st.p[1] + (u < 1 || u > 5.7 ? Math.sin(time * .5) * .35 : 0), st.p[2]); look.set(...st.t);
        const dist = cam.position.distanceTo(look); cam.lookAt(look); cam.translateX(mx * dist * .035 * sway); cam.translateY(-my * dist * .02 * sway); cam.lookAt(look);
        cam.fov = cam.aspect < 1 ? Math.min(82, st.fov * mix(2.1, 1.1, cam.aspect)) : st.fov; cam.setViewOffset(W, Hh, W * shiftX, Hh * shiftY, W, Hh); cam.updateProjectionMatrix();
        // light and air for wherever the camera is
        const dawn = smooth(5.2, 6.5, u), deepK = smooth(4.1, 4.9, u) * (1 - smooth(5.3, 5.7, u)); U.dawn.value = dawn; U.under.value = under ? 1 : 0;
        if (under) { sc.fog.color.copy(sea1).lerp(sea2, deepK); sc.fog.density = mix(.0125, .0036, deepK) } else { air.setRGB(mix(.02, .19, dawn), mix(.058, .26, dawn), mix(.068, .265, dawn)); sc.fog.color.copy(air); sc.fog.density = mix(.0007, .0001, inside) } U.fogD.value = sc.fog.density;
        hemi.intensity = under ? mix(.9, .35, deepK) : mix(mix(.34, .95, dawn), .34, inside); hemi.color.set(under ? '#3fb4b0' : inside > .5 ? '#eef3ee' : '#8fc0cc'); hemi.groundColor.set(inside > .5 && !under ? '#5a6462' : '#0d1c20');
        rim.intensity = under ? 0 : mix(mix(.62, 1.5, dawn), 0, inside); key.intensity = under ? .12 : mix(mix(.26, .5, dawn), 0, inside);
        const inRoom = smooth(2.7, 2.95, u); if (inside > .02) { L1.distance = L2.distance = 60; L1.intensity = L2.intensity = mix(.62, .72, inRoom) * inside; L1.position.set(mix(st.p[0] - 9, -127, inRoom), 14.6, mix(4, 5, inRoom)); L2.position.set(mix(st.p[0] - 34, -134, inRoom), 14.6, mix(-3, -1, inRoom)) }
        else { L1.distance = L2.distance = 190; L1.intensity = L2.intensity = under ? 0 : 1.15 * (1 - dawn * .5) * (1 - smooth(1.5, 1.6, u)); L1.position.set(-40, 44, 4); L2.position.set(60, 46, 6) } // floodlit deck lampU.intensity = under && u < 4.7 ? 5 : 0;
        sky.position.copy(cam.position);  sea.position.set(cam.position.x, 0, cam.position.z); sea.visible = u < 1.95 || u > 3.42;
        outside.visible = u < 1.95 || u > 3.42; hangar.visible = u > .9 && u < 3.06; room.visible = u > 2.4 && u < 3.55; below.visible = u > 3.45 && u < 5.75; deep.visible = under && u < 5.8; surface.visible = u < 1.2 || u > 5.4;
        lift.position.y = Math.min(20, Math.max(FY + .05, u < 1.5 ? 20 : mix(20, FY + .05, smooth(1.5, 1.7, u))));
        radar.rotation.y = time * .8; props.forEach((p, i) => p.rotation.x = time * (i < 2 ? .9 : -.9)); boats.forEach((b, i) => { b.position.y = Math.sin(time * .9 + i) * .3; b.rotation.z = Math.sin(time * .7 + i) * .012; b.rotation.x = Math.sin(time * .8 + i * 2) * .025 });
        uuv.position.y = -12 + Math.sin(time * .5) * .4;
        if (hangar.visible) cards.forEach(c => { // each page sorts itself out just ahead of the viewer
          const k = smooth(0, 1, (u - 1.93 - (12 - c.x) * .0045) / .17), dr = Math.sin(time * .5 + c.w) * .25 * (1 - k); c.g.position.set(mix(c.from[0], c.to[0], k), mix(c.from[1], c.to[1], k) + dr, mix(c.from[2], c.to[2], k)); c.g.rotation.set(c.rot[0] * (1 - k), mix(c.rot[1] + time * .1, c.ry, k), c.rot[2] * (1 - k)); c.a.visible = k < .5; c.b.visible = k >= .5; c.g.scale.setScalar(1 - .35 * Math.sin(k * Math.PI)) });
        wearU.hot.value = smooth(2.86, 3, u); laser.rotation.z = Math.sin(time * 1.3) * .5; armU.wake.value = smooth(4.3, 4.95, u); eyeU.open.value = smooth(4.8, 5.02, u) * (1 - .96 * smooth(.985, .999, Math.sin(time * .55))); linkU.on.value = smooth(5.84, 6.12, u) * 1.05; shaft.uniforms.k.value = 1 - .3 * deepK;
        R.render(sc, cam);
      },
      // Releases every geometry, material and texture this scene made, then the context.
      dispose() { if (window.RenderCore) RenderCore.disposeTree(sc); else sc.traverse(o => { o.geometry && o.geometry.dispose() }); R.renderLists.dispose(); R.dispose(); R.forceContextLoss() },
    };
    return api;
  }

  window.Journey = { create, chapters: 7, end: 6.7 };
})();
