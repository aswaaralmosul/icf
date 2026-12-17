/* 3D ICF block: two 5 cm EPS panels joined by EPS bridges every 20 cm (no plastic ties), with a 10 cm core for
   the concrete. Block 120 x 30 cm, wall 20 cm. Ribbed faces for the plaster, teeth on top, recesses underneath.
   A classic script so the page still works when opened straight from disk; three.js comes in through dynamic
   import() resolved by the page's import map. Units are centimetres.

   ICFBlock3D.mount(stage, options) builds the interactive viewer inside `stage` and resolves to a small api.
     options.buttons, options.caption  the module wires the mode buttons and writes the captions itself (standalone
                                       viewer); leave them out when the page drives its own chips through api.setMode
     options.zoom                      wheel and pinch zoom, default true; false keeps page scrolling free over the block
   The canvas goes in over whatever the stage already shows (a still poster). After the first frame it gets .shown
   (the page fades it in), then the stage gets .ready and api.ready resolves. Frames are drawn only while something
   moves, only while the stage is on screen, and never while api.hold(true) is in force.
   ICFBlock3D.exportGLB() returns the bare block as a .glb Blob (in metres). */
(() => {
  const L = 120, H = 30, FOAM = 5, CORE = 10, TILE = 20;            // TILE: cm covered by one texture tile
  const STUD = 1.5, PITCH = 5, TOOTH = 2.5, TOOTH_D = 2.4;           // teeth on top / recesses underneath
  const RIB = { pitch: 3, w: 2, d: .6 };                             // vertical ribs on both faces of a panel
  const BRIDGES_X = [-50, -30, -10, 10, 30, 50], BRIDGE_T = 4;       // a foam bridge every 20 cm
  const SADDLE = { y: 24, r: 3.5 }, ARCH = { y: 6, r: 3 }, BAR_R = .6;
  const BAR_Y = SADDLE.y - SADDLE.r + BAR_R, PANEL_Z = CORE / 2 + FOAM / 2, EXPLODE = 14;
  const NB = ' ';                                               // a figure and its unit never part at a line end

  const CAPTIONS = {
    block: `قطعة وحدة: طول ١٢٠${NB}سم، ارتفاع ٣٠${NB}سم، وسمك ٢٠${NB}سم. الأسنان اللي فوق تتعشّق ويه القطعة اللي فوقها، والتخديد يمسّك اللبخ.`,
    // «الربط», not «الجسور»: elsewhere on the page «الجسور» means the concrete beams
    bridges: `اللوحين مربوطين بربط فلين كل ٢٠${NB}سم — ٦${NB}ربطات بالقطعة، وكلها فلين.`,
    rebar: 'الشيش الأفقي ينحط على سروج الربط، والعمودي ينزل بين الربطات.',
    pour: `وبعدين الصبّة بالنص: فلين ٥ + صبّة ١٠ + فلين ٥ = جدار ٢٠${NB}سم.`,
  };

  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  // hand the main thread back between the heavy steps of the boot, so a tap or a scroll never waits long
  const breathe = () => (globalThis.scheduler && scheduler.yield ? scheduler.yield() : new Promise(r => setTimeout(r, 0)));

  // jsDelivr serves minified copies of the same 0.160.0 addons; the plain files are the fallback
  const addon = p => import(`three/addons/${p}.min.js`).catch(() => import(`three/addons/${p}.js`));
  let lib;
  const load = () => lib || (lib = Promise.all([import('three'), addon('controls/OrbitControls'),
    addon('environments/RoomEnvironment'), addon('utils/BufferGeometryUtils')])
    .then(([THREE, oc, env, bgu]) => ({ THREE, OrbitControls: oc.OrbitControls, RoomEnvironment: env.RoomEnvironment,
      merge: bgu.mergeGeometries }))
    .catch(e => { lib = null; throw e; }));

  // seeded random so the foam and concrete textures look the same on every load
  const rng = seed => () => (seed = seed * 16807 % 2147483647) / 2147483647;

  function kit({ THREE, merge }) {
    const tex = (draw, size = 256) => {
      const c = document.createElement('canvas');
      c.width = c.height = size;
      draw(c.getContext('2d'), size);
      const map = new THREE.CanvasTexture(c), bump = new THREE.CanvasTexture(c);
      for (const t of [map, bump]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
      map.colorSpace = THREE.SRGBColorSpace;
      return { map, bump };
    };

    // EPS: packed pure-white beads (no tint), drawn wrapped so the tile repeats without seams
    const eps = tex((g, s) => {
      const r = rng(7);
      g.fillStyle = '#f7f7f7'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 520; i++) {
        const x = r() * s, y = r() * s, rad = 5 + r() * 5, l = 97 + r() * 3;
        for (const dx of [-s, 0, s]) for (const dy of [-s, 0, s]) {
          if (x + dx < -rad || x + dx > s + rad || y + dy < -rad || y + dy > s + rad) continue;
          g.beginPath(); g.arc(x + dx, y + dy, rad, 0, Math.PI * 2);
          g.fillStyle = `hsl(0 0% ${l}%)`; g.fill();
          g.strokeStyle = 'rgba(140,140,140,.12)'; g.lineWidth = 1; g.stroke();
        }
      }
    });
    const concrete = tex((g, s) => {
      const r = rng(11);
      g.fillStyle = '#a7adb5'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 5000; i++) {
        const v = 140 + r() * 70 | 0;
        g.fillStyle = `rgba(${v},${v},${v + 4},.55)`; g.fillRect(r() * s, r() * s, 1 + r() * 2, 1 + r() * 2);
      }
      for (let i = 0; i < 60; i++) {
        g.beginPath(); g.arc(r() * s, r() * s, .8 + r() * 1.8, 0, Math.PI * 2);
        g.fillStyle = 'rgba(70,75,82,.6)'; g.fill();
      }
    });
    // rebar ribs: diagonal stripes whose offset equals their spacing, so the tile wraps both ways
    const ribs = tex((g, s) => {
      g.fillStyle = '#808080'; g.fillRect(0, 0, s, s);
      g.strokeStyle = '#fff'; g.lineWidth = 9;
      for (let k = -s; k < 2 * s; k += 32) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 32, s); g.stroke(); }
    }, 128);

    const foam = () => new THREE.MeshStandardMaterial({ map: eps.map, bumpMap: eps.bump, bumpScale: .25, roughness: .9 });
    const mats = {
      back: foam(), front: foam(), bridge: foam(),
      steel: new THREE.MeshStandardMaterial({ color: 0x59616c, metalness: .55, roughness: .5, bumpMap: ribs.bump, bumpScale: 1.5 }),
      concrete: new THREE.MeshStandardMaterial({ map: concrete.map, bumpMap: concrete.bump, bumpScale: .8, roughness: .95 }),
    };

    // BoxGeometry maps every face to 0..1; rescale the UVs so the texture keeps one size on all faces
    // (faces come in the order +x, -x, +y, -y, +z, -z)
    const boxGeo = (w, h, d, x = 0, y = 0, z = 0) => {
      const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
      const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) for (let i = f * 4; i < f * 4 + 4; i++)
        uv.setXY(i, uv.getX(i) * dims[f][0] / TILE, uv.getY(i) * dims[f][1] / TILE);
      return g.translate(x, y, z);
    };
    const mesh = (geo, mat, name) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = m.receiveShadow = true;
      if (name) m.name = name;
      return m;
    };

    // one foam panel, merged into a single mesh: a solid core layer, ribs on both faces, teeth on top,
    // and recesses underneath that take the teeth of the course below
    const panel = (zc, mat, name) => {
      const core = FOAM - 2 * RIB.d, lip = (core - TOOTH_D) / 2, parts = [];
      parts.push(boxGeo(L, H - STUD, core, 0, STUD + (H - STUD) / 2, zc));
      for (const side of [-1, 1]) parts.push(boxGeo(L, STUD, lip, 0, STUD / 2, zc + side * (core - lip) / 2));
      for (let x0 = -L / 2; x0 < L / 2; x0 += PITCH) {
        parts.push(boxGeo(PITCH - TOOTH, STUD, TOOTH_D, x0 + TOOTH + (PITCH - TOOTH) / 2, STUD / 2, zc));
        parts.push(boxGeo(TOOTH, STUD, TOOTH_D, x0 + TOOTH / 2, H + STUD / 2, zc));
      }
      for (let x = -L / 2 + RIB.pitch / 2; x < L / 2; x += RIB.pitch)
        for (const side of [-1, 1]) parts.push(boxGeo(RIB.w, H, RIB.d, x, H / 2, zc + side * (core + RIB.d) / 2));
      const g = new THREE.Group();
      g.name = name;
      g.add(mesh(merge(parts), mat, name));
      return g;
    };

    // foam bridge across the core: a saddle on top for the horizontal rebar and an arch underneath for the concrete
    const bridgeGeo = x => {
      const c = CORE / 2 + RIB.d, s = new THREE.Shape();              // reaches into the panels' ribs
      s.moveTo(-c, ARCH.y); s.lineTo(-ARCH.r, ARCH.y);
      s.absarc(0, ARCH.y, ARCH.r, Math.PI, 0, true);
      s.lineTo(c, ARCH.y); s.lineTo(c, SADDLE.y); s.lineTo(SADDLE.r, SADDLE.y);
      s.absarc(0, SADDLE.y, SADDLE.r, 0, Math.PI, true);
      s.lineTo(-c, SADDLE.y); s.closePath();
      const geo = new THREE.ExtrudeGeometry(s, { depth: BRIDGE_T, bevelEnabled: false, curveSegments: 20 });
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / TILE, uv.getY(i) / TILE);
      geo.rotateY(Math.PI / 2);                                       // extrusion now runs along x
      return geo.translate(x - BRIDGE_T / 2, 0, 0);
    };

    const build = () => {
      const root = new THREE.Group(), bridges = new THREE.Group();
      root.name = 'ICF block 120x30x20 (EPS 5 + core 10 + EPS 5)';
      bridges.name = 'foam bridges';
      bridges.add(mesh(merge(BRIDGES_X.map(bridgeGeo)), mats.bridge, 'foam bridges'));
      const front = panel(PANEL_Z, mats.front, 'foam panel outer'), back = panel(-PANEL_Z, mats.back, 'foam panel inner');
      root.add(front, back, bridges);
      return { root, front, back, bridges };
    };

    const bar = len => {
      const g = new THREE.CylinderGeometry(BAR_R, BAR_R, len, 14), uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, uv.getY(i) * len / 4);
      const m = mesh(g, mats.steel);
      m.receiveShadow = false;
      return m;
    };
    const rebar = () => {
      const g = new THREE.Group(), h = bar(L + 6);
      h.rotation.z = Math.PI / 2;
      h.position.set(0, BAR_Y, 0);                                    // resting in the bridges' saddles
      g.add(h);
      for (const x of [-40, 0, 40]) {                                 // between the bridges, sticking out on top
        const v = bar(45);
        v.position.set(x, 23.5, 2 * BAR_R);
        g.add(v);
      }
      return g;
    };
    const pour = () => mesh(boxGeo(L - .2, H, CORE - .1).translate(0, H / 2, 0), mats.concrete);

    return { mats, build, rebar, pour };
  }

  const CSS = `
    .icf3d-lbls{position:absolute;inset:0;pointer-events:none;overflow:hidden}
    .icf3d-lbl{position:absolute;left:0;top:0;opacity:0;transition:opacity .3s}
    .icf3d-lbl.on{opacity:1;transition-delay:.35s}
    .icf3d-lbl span{position:absolute;bottom:30px;left:0;transform:translateX(-50%);white-space:nowrap;
      background:#06101f;color:#fff;font:700 14px/1.6 Cairo,Tahoma,sans-serif;padding:4px 12px;border-radius:9px;
      box-shadow:0 8px 20px -8px rgba(6,16,31,.6)}
    .icf3d-lbl::before{content:"";position:absolute;left:-1px;bottom:0;width:2px;height:30px;background:#06101f}
    .icf3d-lbl::after{content:"";position:absolute;left:-5px;bottom:-5px;width:10px;height:10px;border-radius:50%;
      background:#0aa0d6;box-shadow:0 0 0 3px #fff}
    @media (max-width:620px){.icf3d-lbl span{font-size:12px;padding:3px 9px}}
    @media (prefers-reduced-motion:reduce){.icf3d-lbl,.icf3d-lbl.on{transition:none}}`;

  async function mount(stage, { buttons = [], caption, zoom = true } = {}) {
    const libs = await load(), { THREE, OrbitControls, RoomEnvironment } = libs;
    await breathe();
    const K = kit(libs), { mats } = K;
    await breathe();

    if (!document.getElementById('icf3d-css')) {
      const st = document.createElement('style');
      st.id = 'icf3d-css'; st.textContent = CSS;
      document.head.append(st);
    }

    const coarse = matchMedia('(pointer: coarse)').matches;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.debug.checkShaderErrors = false;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.5 : 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = .85;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;                            // the light never moves: redraw the shadow only when the parts do
    const canvas = renderer.domElement;
    canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;outline:none';
    const poster = stage.querySelector('.poster');
    if (poster) poster.after(canvas); else stage.prepend(canvas);
    await breathe();                                                  // the renderer and the studio-light bake run as separate tasks

    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(35, 1, 1, 3000);
    // soft studio light for the shading, plus a sun for the shadow
    const pmrem = new THREE.PMREMGenerator(renderer);
    const studio = () => pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.environment = studio();
    for (const k in mats) mats[k].envMapIntensity = .45;
    scene.add(new THREE.HemisphereLight(0xffffff, 0xd0d0d0, .4));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(80, 140, 110);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, { left: -100, right: 100, top: 100, bottom: -100, near: 10, far: 400 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.normalBias = .2;
    scene.add(sun);
    const fill = new THREE.DirectionalLight(0xffffff, .6);
    fill.position.set(-90, 40, -60);
    scene.add(fill);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(800, 800), new THREE.ShadowMaterial({ opacity: .16 }));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    await breathe();

    const m = K.build(), bars = K.rebar(), conc = K.pour();
    m.root.add(bars, conc);
    scene.add(m.root);

    // keep the view direction, pull back on narrow stages so the whole block stays in frame
    const VIEW = new THREE.Vector3(.5, .55, .8).normalize();
    let w = 0, h = 0, placed = false;
    const fit = () => {
      w = stage.clientWidth; h = stage.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const dir = placed ? camera.position.clone().sub(controls.target).normalize() : VIEW;
      camera.position.copy(controls.target).addScaledVector(dir, 170 * Math.max(1, 1.3 / camera.aspect));
      placed = true;
      labels.forEach(l => { l.half = 0; });                           // label widths change with the breakpoint
      needs = true; kick();
    };

    // compile every shader the chips will ever need before anything is shown, so no tap waits on a compile
    await breathe();
    bars.visible = conc.visible = true;
    const compile = () => renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera));
    try {
      await compile();
      Object.assign(mats.front, { transparent: true, depthWrite: false }); mats.front.needsUpdate = true;
      await compile();
    } catch { /* a slow or missing parallel compile only costs a stall later */ }
    Object.assign(mats.front, { transparent: false, depthWrite: true }); mats.front.needsUpdate = true;
    bars.visible = conc.visible = false;

    const controls = new OrbitControls(camera, canvas);
    // r160 sets touch-action:none on the canvas; on the page a vertical swipe over the block must still scroll
    if (!zoom) canvas.style.touchAction = 'pan-y pinch-zoom';
    Object.assign(controls, { enableDamping: true, dampingFactor: .08, enablePan: false, enableZoom: zoom, minDistance: 100,
      maxDistance: 420, minPolarAngle: Math.PI * .25, maxPolarAngle: Math.PI * .48, rotateSpeed: .8, autoRotateSpeed: 0 });
    controls.target.set(0, 15, 0);

    // auto-rotation never switches on at full speed: it eases up from rest (one turn takes 75 s at any refresh rate)
    const SPIN = .8;
    let ramp = null, idle;
    let handOn = false, handOffAt = -1e9;                             // a hand on the block, and when it let go
    const spinTo = (to, ms) => {
      if ((RM.matches || handOn) && to > 0) return;                   // while a hand holds it, the block stays where it is put
      ramp = { from: controls.autoRotateSpeed, to, t0: performance.now(), ms: Math.max(1, ms) };
      kick();
    };
    controls.addEventListener('start', () => {
      ramp = null; controls.autoRotateSpeed = 0; controls.autoRotate = false; handOn = true;
      clearTimeout(idle); stage.classList.add('touched');
    });
    controls.addEventListener('end', () => {
      handOn = false; handOffAt = performance.now();
      clearTimeout(idle); if (!RM.matches) idle = setTimeout(() => spinTo(SPIN, 1500), 6000);
    });
    controls.addEventListener('change', () => { needs = true; kick(); });
    RM.addEventListener('change', () => {
      clearTimeout(idle);
      if (RM.matches) { ramp = null; controls.autoRotateSpeed = 0; controls.autoRotate = false; }
      else spinTo(SPIN, 1500);
    });

    // labels: [mode, text, parent, local position, wide-only]; parents move with the explode / drop animations.
    // Wide-only labels are dropped on narrow stages, where they would sit on top of the others.
    const layer = document.createElement('div');
    layer.className = 'icf3d-lbls';
    stage.append(layer);
    const top = H + STUD;
    const DEFS = [
      ['block', 'أسنان تتعشّق ويه الصف اللي فوق', m.front, [-18.75, top, PANEL_Z]],
      ['block', 'تخديد حتى يمسك اللبخ', m.front, [37.5, 14, PANEL_Z + FOAM / 2], true],
      ['bridges', `ربط فلين كل ٢٠${NB}سم`, m.root, [10, SADDLE.y, CORE / 2 - .5]],
      ['bridges', `لوح فلين ٥${NB}سم`, m.front, [-35, top, PANEL_Z], true],
      ['bridges', `لوح فلين ٥${NB}سم`, m.back, [35, top, -PANEL_Z], true],
      ['rebar', 'شيش أفقي على الربط', bars, [-52, BAR_Y, 0]],
      ['rebar', 'شيش عمودي', bars, [40, 46, 2 * BAR_R], true],
      ['pour', `فلين ٥${NB}سم`, m.front, [45, top, PANEL_Z]],
      ['pour', `صبّة ١٠${NB}سم`, m.root, [0, H, 0]],
      ['pour', `فلين ٥${NB}سم`, m.back, [-45, top, -PANEL_Z]],
      ['pour', `سمك الجدار ٢٠${NB}سم`, m.root, [L / 2, 10, 0], true],
    ];
    const labels = DEFS.map(([mode, text, parent, p, wide = false]) => {
      const a = new THREE.Object3D(), el = document.createElement('div');
      a.position.set(...p);
      parent.add(a);
      el.className = 'icf3d-lbl';
      el.innerHTML = `<span>${text}</span>`;
      layer.append(el);
      return { mode, a, el, span: el.firstChild, wide, on: false, half: 0, dx: 0 };
    });

    // every animated quantity eases toward its goal and cannot overshoot; the pour waits until the rebar has landed,
    // and once it is full the front panel turns solid again so it reads as a finished wall
    let mode = 'block';
    const cur = { explode: 0, ghost: 0, bars: 0, pour: 0 };
    const SPEED = { explode: 4, ghost: 5, bars: 3.2, pour: 1.1 };
    const goal = () => ({
      explode: +(mode === 'bridges'),
      ghost: +(mode === 'rebar' || (mode === 'pour' && cur.pour < .95)), bars: +(mode === 'rebar' || mode === 'pour'),
      pour: +(mode === 'pour' && cur.bars > .9),
    });
    let ghosted = false;
    const apply = () => {
      m.front.position.z = cur.explode * EXPLODE;
      m.back.position.z = -cur.explode * EXPLODE;
      const op = 1 - cur.ghost * .84, tr = op < .995;
      if (tr !== ghosted) {
        ghosted = tr;
        Object.assign(mats.front, { transparent: tr, depthWrite: !tr });
        mats.front.needsUpdate = true;
        m.front.traverse(o => { if (o.isMesh) o.castShadow = !tr; });
      }
      mats.front.opacity = op;
      bars.visible = cur.bars > .01;
      bars.position.y = (1 - cur.bars) * 50;
      conc.visible = cur.pour > .003;
      conc.scale.y = Math.max(cur.pour, .003);
    };

    // promises that resolve once a part has come far enough, e.g. when('pour', .95)
    const waiters = [];
    const checkWaiters = () => {
      for (let i = waiters.length - 1; i >= 0; i--) if (cur[waiters[i].k] >= waiters[i].v) waiters.splice(i, 1)[0].res();
    };

    let labelsOK = false;
    const v = new THREE.Vector3();
    const placeLabels = () => {
      for (const l of labels) {
        let show = labelsOK && l.mode === mode && (!l.wide || w >= 560);
        if (show) {
          l.a.getWorldPosition(v).project(camera);
          show = v.z < 1;
          if (show) {
            const x = (v.x + 1) / 2 * w, y = (1 - v.y) / 2 * h;
            l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
            // the text slides to stay inside the stage; the pin and its leader stay on the anchor
            if (!l.half) l.half = l.span.offsetWidth / 2;
            const dx = Math.round(Math.min(Math.max(x, l.half + 6), w - l.half - 6) - x);
            if (dx !== l.dx) { l.dx = dx; l.span.style.transform = dx ? `translateX(calc(-50% + ${dx}px))` : ''; }
          }
        }
        if (show !== l.on) { l.on = show; l.el.classList.toggle('on', show); }
      }
    };

    const setMode = (md, { instant = RM.matches } = {}) => {
      mode = md;
      buttons.forEach(b => {
        const on = b.dataset.mode === md;
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', on);
      });
      if (caption) caption.textContent = CAPTIONS[md];
      if (instant) {                                                  // jump straight to the end state
        for (let i = 0; i < 4; i++) { const g = goal(); for (const k in cur) cur[k] = g[k]; }
        apply(); shadowDirty = true; checkWaiters();
      }
      needs = true; kick();
    };
    buttons.forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));

    // the canvas is handed over once it has something on it: it fades in over the poster, then the poster goes
    let firstFrame = false, readyResolve;
    const ready = new Promise(r => { readyResolve = r; });
    const handover = () => requestAnimationFrame(() => {
      canvas.classList.add('shown');
      const ms = (parseFloat(getComputedStyle(canvas).transitionDuration) || 0) * 1000;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        stage.classList.add('ready');
        labelsOK = true; needs = true; kick();
        if (!RM.matches && !stage.classList.contains('touched')) spinTo(SPIN, 1500);
        readyResolve();
      };
      if (!ms) finish();
      else { canvas.addEventListener('transitionend', finish, { once: true }); setTimeout(finish, ms + 150); }
    });

    // draw only while something moves, only while the stage is at least a fifth on screen and the tab is in front
    let visible = false, held = false, lost = false, raf = 0, inFrame = false, last = 0, needs = true, shadowDirty = true;
    const canRun = () => visible && !held && !lost && document.visibilityState === 'visible';
    function kick() {
      if (inFrame || raf || !canRun()) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
    function frame(now) {
      raf = 0;
      if (!canRun()) return;
      // 60 frames a second while a hand or a part is moving; the slow idle spin needs only 30
      const g0 = goal(), brisk = handOn || ramp || needs || now - handOffAt < 1500 || Object.keys(cur).some(k => Math.abs(g0[k] - cur[k]) > 1e-3);
      if (now - last < (brisk ? 15 : 31)) { raf = requestAnimationFrame(frame); return; }
      inFrame = true;
      const dt = Math.min((now - last) / 1000, .05);
      last = now;
      if (ramp) {
        const k = Math.min(1, (now - ramp.t0) / ramp.ms);
        controls.autoRotateSpeed = ramp.from + (ramp.to - ramp.from) * (1 - (1 - k) ** 3);
        if (k >= 1) ramp = null;
      }
      controls.autoRotate = controls.autoRotateSpeed > .001;
      const g = goal();
      let moving = false;
      for (const k in cur) {
        const d = g[k] - cur[k];
        if (Math.abs(d) > 1e-3) { cur[k] += d * (1 - Math.exp(-dt * SPEED[k])); moving = true; } else cur[k] = g[k];
      }
      if (moving) { apply(); shadowDirty = true; }
      checkWaiters();
      const moved = controls.update(dt);
      if (moved || moving || needs) {
        if (shadowDirty) { renderer.shadowMap.needsUpdate = true; shadowDirty = false; }
        renderer.render(scene, camera);
        placeLabels();
        needs = false;
        if (!firstFrame) { firstFrame = true; handover(); }
      }
      inFrame = false;
      if ((moved || moving || ramp || controls.autoRotate) && !raf) raf = requestAnimationFrame(frame);
    }
    // one callback can carry several entries (a smooth scroll crosses both thresholds at once): the newest one is the truth
    new IntersectionObserver(es => { const e = es[es.length - 1]; visible = e.intersectionRatio >= .2; if (visible) { needs = true; kick(); } },
      { threshold: [0, .2] }).observe(stage);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { needs = true; kick(); } });

    // if the GPU drops the context, show the poster again; when it comes back, rebuild the studio light and hand over again
    canvas.addEventListener('webglcontextlost', e => {
      e.preventDefault();
      lost = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0; firstFrame = false; labelsOK = false;
      canvas.classList.remove('shown'); stage.classList.remove('ready');
      labels.forEach(l => { l.on = false; l.el.classList.remove('on'); });
    });
    canvas.addEventListener('webglcontextrestored', () => {
      lost = false;
      scene.environment = studio();
      shadowDirty = true; needs = true; kick();
    });

    fit();
    new ResizeObserver(fit).observe(stage);
    setMode('block', { instant: true });
    // for automated checks only: ?icf3d-debug in the address exposes the viewer's state
    if (/[?&]icf3d-debug\b/.test(location.search)) window.__icf3d = { controls, camera, cur, get mode() { return mode; }, get running() { return !!raf; }, get handOn() { return handOn; } };

    return {
      setMode,
      get mode() { return mode; },
      progress: k => cur[k],
      when: (k, val) => new Promise(res => { if (cur[k] >= val) res(); else waiters.push({ k, v: val, res }); }),
      spin: (to = SPIN, ms = 1500) => spinTo(to, ms),
      hold: on => { held = !!on; if (!held) { needs = true; kick(); } },
      ready,
    };
  }

  async function exportGLB() {
    const libs = await load();
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
    const { root } = kit(libs).build();
    root.scale.setScalar(.01);                                        // glTF works in metres
    const glb = await new GLTFExporter().parseAsync(root, { binary: true });
    return new Blob([glb], { type: 'model/gltf-binary' });
  }

  window.ICFBlock3D = { mount, exportGLB, CAPTIONS };
})();
