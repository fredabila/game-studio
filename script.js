/* =========================================================
   YOLO — Buzz Innovations Ltd
   Landing page interactions + real-city 3D hero
   Map data © OpenStreetMap contributors (ODbL)
   ========================================================= */
(() => {
  "use strict";

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------------------------------------------------
     0. Places and clocks
     --------------------------------------------------------- */
  const HERO_CITIES = {
    osu:     { label: "Osu, Accra",   short: "Osu",     tz: "Africa/Accra",   lat: 5.5560,  lon: -0.1790 },
    yaba:    { label: "Yaba, Lagos",  short: "Yaba",    tz: "Africa/Lagos",   lat: 6.5095,  lon: 3.3780 },
    nairobi: { label: "Nairobi CBD",  short: "Nairobi", tz: "Africa/Nairobi", lat: -1.2850, lon: 36.8225 },
  };
  const PLACES = [
    ["Dansoman", "Accra", "Africa/Accra", 1], ["Osu", "Accra", "Africa/Accra", 1], ["Adum", "Kumasi", "Africa/Accra", 1],
    ["Ikoyi", "Lagos", "Africa/Lagos", 1], ["Yaba", "Lagos", "Africa/Lagos", 1], ["Wuse", "Abuja", "Africa/Lagos", 1],
    ["Nairobi CBD", "", "Africa/Nairobi", 1], ["Braamfontein", "Johannesburg", "Africa/Johannesburg", 1],
    ["Dakar Plateau", "", "Africa/Dakar", 1], ["Zamalek", "Cairo", "Africa/Cairo", 1],
    ["London", "", "Europe/London", 0], ["Paris", "", "Europe/Paris", 0], ["New York", "", "America/New_York", 0],
    ["Mumbai", "", "Asia/Kolkata", 0], ["Rio", "", "America/Sao_Paulo", 0], ["Tokyo", "", "Asia/Tokyo", 0],
  ];
  const fmtCache = {};
  const zoned = (tz) => {
    if (!fmtCache[tz]) {
      try { fmtCache[tz] = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
      catch { fmtCache[tz] = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }); }
    }
    const parts = fmtCache[tz].formatToParts(new Date());
    const h = +parts.find((p) => p.type === "hour").value, m = +parts.find((p) => p.type === "minute").value;
    return { h, m, mins: h * 60 + m, text: `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}` };
  };
  // Offset of a zone from UTC, in minutes, right now
  const tzOffset = (tz) => {
    const z = zoned(tz).mins, d = new Date(), u = d.getUTCHours() * 60 + d.getUTCMinutes();
    let o = z - u; if (o > 720) o -= 1440; if (o < -720) o += 1440; return o;
  };
  const fmt = (m) => `${String(Math.floor(((m % 1440) + 1440) % 1440 / 60)).padStart(2, "0")}:${String(Math.floor(((m % 60) + 60) % 60)).padStart(2, "0")}`;

  // Solar position for a city given its local clock minutes (equation of time ignored)
  function sunVector(city, clockMins) {
    const now = new Date();
    const doy = Math.floor((now - new Date(now.getFullYear(), 0, 0)) / 864e5);
    const decl = -23.44 * Math.cos((2 * Math.PI * (doy + 10)) / 365) * Math.PI / 180;
    const utcMins = clockMins - tzOffset(city.tz);
    const solar = utcMins + city.lon * 4;
    const H = ((solar / 60) - 12) * 15 * Math.PI / 180;
    const phi = city.lat * Math.PI / 180;
    const sinE = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(H);
    const E = Math.asin(clamp(sinE, -1, 1));
    const cosAz = (Math.sin(decl) - Math.sin(E) * Math.sin(phi)) / (Math.cos(E) * Math.cos(phi) + 1e-6);
    let Az = Math.acos(clamp(cosAz, -1, 1));
    if (Math.sin(H) > 0) Az = 2 * Math.PI - Az; // afternoon: sun in the west
    // world: +x east, -z north, +y up
    return { x: Math.cos(E) * Math.sin(Az), y: Math.sin(E), z: -Math.cos(E) * Math.cos(Az) };
  }

  /* ---------------------------------------------------------
     1. Real-city hero (three.js)
     --------------------------------------------------------- */
  const loadCityData = (key) => new Promise((resolve, reject) => {
    if (window.YOLO_CITIES && window.YOLO_CITIES[key]) return resolve(window.YOLO_CITIES[key]);
    const s = document.createElement("script");
    s.src = `data/${key}.js`;
    s.onload = () => (window.YOLO_CITIES && window.YOLO_CITIES[key]) ? resolve(window.YOLO_CITIES[key]) : reject();
    s.onerror = reject;
    document.head.appendChild(s);
  });

  const World = (() => {
    const canvas = $("#world");
    const noop = { ok: false, setMinutes() {}, setCity() { return Promise.reject(); }, start() {} };
    if (!canvas || !window.THREE) return noop;
    const T = window.THREE;
    let renderer;
    try {
      renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: false });
    } catch { return noop; }
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFSoftShadowMap;

    const scene = new T.Scene();
    scene.fog = new T.Fog(0x888888, 380, 1500);
    const camera = new T.PerspectiveCamera(38, 1, 5, 6000);

    // Sky dome
    const skyU = {
      uSun: { value: new T.Vector3(0, 1, 0) }, uHor: { value: new T.Color() }, uZen: { value: new T.Color() },
      uSunCol: { value: new T.Color() }, uNight: { value: 0 },
    };
    const sky = new T.Mesh(new T.SphereGeometry(3000, 48, 24), new T.ShaderMaterial({
      side: T.BackSide, depthWrite: false, fog: false, uniforms: skyU,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uSun, uHor, uZen, uSunCol; uniform float uNight; varying vec3 vDir;
        float hash(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        void main(){
          vec3 d = normalize(vDir);
          float y = max(d.y, 0.0);
          vec3 col = mix(uHor, uZen, pow(y, 0.55));
          float s = max(dot(d, normalize(uSun)), 0.0);
          col += uSunCol * (pow(s, 6.0)*0.18*smoothstep(-0.01, 0.2, d.y) + pow(s, 64.0)*0.5 + pow(s, 2400.0)*30.0);
          float st = hash(floor(d*520.0));
          col += vec3(0.9,0.92,1.0) * smoothstep(0.9975, 1.0, st) * uNight * smoothstep(0.05, 0.3, d.y) * 2.0;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
          // fog is mixed after tone mapping, so fade into the raw haze colour at the horizon to hide the seam
          gl_FragColor.rgb = mix(uHor, gl_FragColor.rgb, smoothstep(-0.01, 0.16, d.y));
        }`,
    }));
    sky.renderOrder = -1;
    scene.add(sky);

    // Lights
    const hemi = new T.HemisphereLight(0xaabbdd, 0x3a2e28, 0.6);
    scene.add(hemi);
    const sun = new T.DirectionalLight(0xffffff, 2);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -720, right: 720, top: 720, bottom: -720, near: 10, far: 2600 });
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.6;
    scene.add(sun, sun.target);

    // Ground
    const groundMat = new T.MeshStandardMaterial({ color: new T.Color(0x7a5140).convertSRGBToLinear(), roughness: 1 });
    const ground = new T.Mesh(new T.CircleGeometry(4000, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Night windows + glowing places of worship, injected into the standard material
    const nightU = { value: 0 };
    const bldMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    bldMat.onBeforeCompile = (sh) => {
      sh.uniforms.uNight = nightU;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float glow;\nvarying vec3 vWP; varying vec3 vWN; varying float vGlow;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed,1.0)).xyz; vWN = normalize(mat3(modelMatrix) * objectNormal); vGlow = glow;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uNight; varying vec3 vWP; varying vec3 vWN; varying float vGlow;\nfloat h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*45758.5453); }")
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
          float wall = smoothstep(0.3, 0.05, abs(vWN.y));
          vec2 tng = normalize(vec2(-vWN.z, vWN.x) + 1e-5);
          vec2 g = vec2(dot(vWP.xz, tng) / 2.6, (vWP.y - 0.6) / 3.2);
          vec2 f = fract(g), id = floor(g);
          float win = step(0.22, f.x) * step(f.x, 0.78) * step(0.32, f.y) * step(f.y, 0.78) * step(0.5, g.y);
          float on = step(0.48, h21(id + floor(vWP.xz / 23.0) * 7.31));
          vec3 wc = mix(vec3(1.0, 0.68, 0.38), vec3(0.75, 0.82, 1.0), step(0.85, h21(id.yx + 3.7)));
          totalEmissiveRadiance += uNight * wall * win * on * wc * 2.2;
          totalEmissiveRadiance += vGlow * vec3(0.83, 0.62, 0.2) * (0.3 + 2.0 * uNight);`);
    };
    const roadMat = new T.MeshStandardMaterial({ color: new T.Color(0x45434a).convertSRGBToLinear(), roughness: 1, emissive: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });

    // Players moving along the streets
    const AGENTS = 260;
    const agents = new T.InstancedMesh(new T.SphereGeometry(1.9, 8, 6), new T.MeshBasicMaterial({ toneMapped: false }), AGENTS);
    agents.instanceMatrix.setUsage(T.DynamicDrawUsage);
    const brand = [0xd4af37, 0xf3e5ab, 0x22d3ee, 0x4ade80, 0x3b82f6];
    for (let i = 0; i < AGENTS; i++) agents.setColorAt(i, new T.Color(brand[i % brand.length]).multiplyScalar(1.6));
    scene.add(agents);
    let agentState = [], roadLines = [];
    const tmpM = new T.Matrix4();

    let cityGroup = null, cityKey = null;
    // Painted walls and tin or tile roofs, the way these neighbourhoods actually look
    const palette = [0xeadcc2, 0xf1ece2, 0xd9a066, 0xc8734f, 0xe9c7a0, 0xa9c4bb, 0x9cbcd6, 0xe2b09a, 0xeadcc2, 0xf1ece2, 0xd8b884, 0xc9d3c3].map((c) => new T.Color(c).convertSRGBToLinear());
    const roofs = [0x8e4a32, 0x9aa0a6, 0x6e5a50, 0xb05a3a, 0x7d8a8f, 0x8e4a32, 0xa7a9a6].map((c) => new T.Color(c).convertSRGBToLinear());
    const shopCol = new T.Color(0xf0d9a8).convertSRGBToLinear(), holyCol = new T.Color(0xf6f2ea).convertSRGBToLinear();
    const leafCols = [0x3f6b35, 0x4d7a3a, 0x355c2f, 0x5b8a41, 0x2f5530].map((c) => new T.Color(c).convertSRGBToLinear());
    const treeMat = new T.MeshStandardMaterial({ roughness: 1, flatShading: true });
    const treeGeo = new T.IcosahedronGeometry(1, 1);
    const TREES = 1600;

    function buildCity(data) {
      const pos = [], col = [], glow = [];
      const c = new T.Color();
      const pushV = (x, y, z, cc, g) => { pos.push(x, y, z); col.push(cc.r, cc.g, cc.b); glow.push(g); };
      data.b.forEach((b, bi) => {
        const h = b[0] / 10, kind = b[1];
        let pts = [];
        for (let i = 2; i < b.length; i += 2) pts.push([b[i] / 10, b[i + 1] / 10]);
        if (pts.length < 3) return;
        let A = 0;
        for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p[0] * q[1] - q[0] * p[1]; }
        if (A < 0) pts.reverse();
        const base = kind === 1 ? holyCol : kind === 2 ? shopCol : palette[(bi * 7919) % palette.length];
        const g = kind === 1 ? 1 : 0;
        c.copy(base).multiplyScalar(0.88 + ((bi * 2654435761) % 100) / 100 * 0.18);
        const roofC = kind === 1 ? holyCol.clone().multiplyScalar(0.9) : roofs[(bi * 104729) % roofs.length].clone().multiplyScalar(0.9 + ((bi * 31) % 20) / 100);
        const foot = c.clone().multiplyScalar(0.58);
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], q = pts[(i + 1) % pts.length];
          // (a0, b1, b0) and (a0, a1, b1) face outward for a positive-area ring; walls darken toward the ground
          pushV(a[0], 0, a[1], foot, g); pushV(q[0], h, q[1], c, g); pushV(q[0], 0, q[1], foot, g);
          pushV(a[0], 0, a[1], foot, g); pushV(a[0], h, a[1], c, g); pushV(q[0], h, q[1], c, g);
        }
        const tris = T.ShapeUtils.triangulateShape(pts.map((p) => new T.Vector2(p[0], p[1])), []);
        tris.forEach(([i0, i1, i2]) => {
          const p = pts[i0], q = pts[i1], r = pts[i2];
          const ny = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]);
          (ny >= 0 ? [p, q, r] : [p, r, q]).forEach((v) => pushV(v[0], h, v[1], roofC, g));
        });
      });
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3));
      geo.setAttribute("color", new T.Float32BufferAttribute(col, 3));
      geo.setAttribute("glow", new T.Float32BufferAttribute(glow, 1));
      geo.computeVertexNormals();
      const mesh = new T.Mesh(geo, bldMat);
      mesh.castShadow = mesh.receiveShadow = true;

      // Streets as flat ribbons
      const widths = [3.5, 5.5, 8, 11, 14];
      const rp = [];
      roadLines = [];
      data.r.forEach((r) => {
        const w = widths[r[0]] / 2, line = [];
        for (let i = 1; i < r.length; i += 2) line.push([r[i], r[i + 1]]);
        if (r[0] >= 1 && line.length > 1) roadLines.push(line);
        for (let i = 0; i < line.length - 1; i++) {
          const [ax, az] = line[i], [bx, bz] = line[i + 1];
          const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L * w, nz = dx / L * w, y = 0.15;
          rp.push(ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
          rp.push(ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz);
        }
      });
      const rgeo = new T.BufferGeometry();
      rgeo.setAttribute("position", new T.Float32BufferAttribute(rp, 3));
      rgeo.computeVertexNormals();
      const roads = new T.Mesh(rgeo, roadMat);
      roads.receiveShadow = true;

      // Street trees: canopies set back from the kerb, a few per block
      const trees = new T.InstancedMesh(treeGeo, treeMat, TREES);
      const tm = new T.Matrix4(), tq = new T.Quaternion(), tv = new T.Vector3(), ts = new T.Vector3();
      let tn = 0, seed = 12345;
      const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
      data.r.forEach((r) => {
        const w = widths[r[0]] / 2;
        for (let i = 1; i < r.length - 2 && tn < TREES; i += 2) {
          const ax = r[i], az = r[i + 1], bx = r[i + 2], bz = r[i + 3];
          const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
          for (let d = 6; d < L && tn < TREES; d += 11 + rnd() * 16) {
            if (rnd() > 0.42) continue;
            const side = rnd() < 0.5 ? 1 : -1, off = w + 2.5 + rnd() * 3, f = d / L;
            const rad = 2.6 + rnd() * 3.4;
            tv.set(ax + dx * f - dz / L * off * side, rad * 0.9 + 1.5 + rnd() * 2, az + dz * f + dx / L * off * side);
            ts.set(rad, rad * (0.8 + rnd() * 0.35), rad);
            tq.setFromAxisAngle(new T.Vector3(0, 1, 0), rnd() * 6.28);
            tm.compose(tv, tq, ts);
            trees.setMatrixAt(tn, tm);
            trees.setColorAt(tn, leafCols[(rnd() * leafCols.length) | 0].clone().multiplyScalar(0.85 + rnd() * 0.3));
            tn++;
          }
        }
      });
      trees.count = tn;
      trees.castShadow = true; trees.receiveShadow = true;

      const group = new T.Group();
      group.add(roads, mesh, trees);
      agentState = [];
      if (roadLines.length) {
        for (let i = 0; i < AGENTS; i++) {
          const line = roadLines[(Math.random() * roadLines.length) | 0];
          agentState.push({ line, seg: (Math.random() * (line.length - 1)) | 0, t: Math.random(), dir: Math.random() < 0.5 ? 1 : -1, v: 6 + Math.random() * 14 });
        }
      }
      return group;
    }

    function stepAgents(dt) {
      for (let i = 0; i < AGENTS; i++) {
        const a = agentState[i];
        if (!a) { tmpM.makeTranslation(0, -999, 0); agents.setMatrixAt(i, tmpM); continue; }
        const p = a.line[a.seg], q = a.line[a.seg + 1];
        const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        a.t += (a.v * dt / L) * a.dir;
        if (a.t > 1 || a.t < 0) {
          a.seg += a.dir;
          if (a.seg < 0 || a.seg >= a.line.length - 1) {
            a.line = roadLines[(Math.random() * roadLines.length) | 0];
            a.seg = (Math.random() * (a.line.length - 1)) | 0; a.dir = Math.random() < 0.5 ? 1 : -1;
          }
          a.t = a.dir > 0 ? 0 : 1;
        }
        const pp = a.line[a.seg], qq = a.line[a.seg + 1];
        tmpM.makeTranslation(lerp(pp[0], qq[0], a.t), 2.2, lerp(pp[1], qq[1], a.t));
        agents.setMatrixAt(i, tmpM);
      }
      agents.instanceMatrix.needsUpdate = true;
    }

    // Lighting for a sun direction
    const C = (r, g, b) => new T.Color(r, g, b);
    const horDay = C(0.72, 0.8, 0.9), horNight = C(0.035, 0.055, 0.12), horDusk = C(1.0, 0.58, 0.3);
    const zenDay = C(0.09, 0.22, 0.6), zenNight = C(0.003, 0.008, 0.03), zenDusk = C(0.07, 0.12, 0.3);
    const sunLow = C(1.0, 0.42, 0.18), sunHigh = C(1.0, 0.94, 0.86);
    function applySun(v) {
      const e = v.y;
      const day = smooth(-0.12, 0.3, e);
      const gold = 1 - smooth(0.0, 0.32, Math.abs(e - 0.02));
      const night = 1 - smooth(-0.14, 0.04, e);
      const hor = horNight.clone().lerp(horDay, day).lerp(horDusk, gold * 0.85);
      const zen = zenNight.clone().lerp(zenDay, day).lerp(zenDusk, gold * 0.55);
      skyU.uHor.value.copy(hor); skyU.uZen.value.copy(zen);
      const sc = sunLow.clone().lerp(sunHigh, smooth(0.05, 0.5, e));
      skyU.uSunCol.value.copy(sc).multiplyScalar(smooth(-0.06, 0.04, e));
      skyU.uSun.value.set(v.x, v.y, v.z);
      skyU.uNight.value = night;
      sun.color.copy(sc);
      sun.intensity = 3.0 * smooth(-0.02, 0.1, e);
      sun.position.set(v.x * 1200, Math.max(v.y, 0.02) * 1200, v.z * 1200);
      hemi.color.copy(zen.clone().lerp(hor, 0.4));
      hemi.groundColor.setRGB(0.22, 0.17, 0.14).multiplyScalar(0.3 + day);
      hemi.intensity = 0.22 + 0.38 * day;
      scene.fog.color.copy(hor);
      scene.fog.near = lerp(200, 420, day); scene.fog.far = lerp(1300, 1900, day);
      nightU.value = night;
      roadMat.emissive.setRGB(1.0, 0.5, 0.3).multiplyScalar(0.16 * night);
      renderer.toneMappingExposure = lerp(0.82, 1.0, gold) + night * 0.6;
    }

    let city = HERO_CITIES.osu, minutes = 1065, target = 1065, sunV = sunVector(city, minutes);
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    addEventListener("pointermove", (e) => { mouse.tx = e.clientX / innerWidth * 2 - 1; mouse.ty = e.clientY / innerHeight * 2 - 1; }, { passive: true });

    const maxPr = Math.min(devicePixelRatio || 1, 1.5);
    let visible = true, last = performance.now(), t0 = 0, pr = maxPr, frames = 0, fpsT = 0;
    const resize = () => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.fov = w / h < 0.8 ? 58 : 38;
      camera.updateProjectionMatrix();
    };
    addEventListener("resize", resize);
    resize();

    function frame(now) {
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!reduceMotion) t0 += dt;
      mouse.x = lerp(mouse.x, mouse.tx, 0.04); mouse.y = lerp(mouse.y, mouse.ty, 0.04);
      if (Math.abs(target - minutes) > 0.05) { minutes = lerp(minutes, target, 0.1); sunV = sunVector(city, minutes); applySun(sunV); }
      const ang = t0 * 0.035 + 0.6 + mouse.x * 0.25;
      const rad = 540, hgt = 150 - mouse.y * 40;
      camera.position.set(Math.sin(ang) * rad, hgt, Math.cos(ang) * rad);
      camera.lookAt(0, 10, 0);
      sky.position.copy(camera.position);
      if (!reduceMotion) stepAgents(dt);
      renderer.render(scene, camera);

      frames++; fpsT += dt;
      if (fpsT > 1.5) {
        const fps = frames / fpsT;
        if (fps < 30 && pr > 0.6) { pr = Math.max(0.6, pr - 0.25); resize(); }
        else if (fps > 58 && pr < maxPr) { pr = Math.min(pr + 0.1, maxPr); resize(); }
        frames = 0; fpsT = 0;
      }
    }
    function loop(now) {
      if (!visible) return;
      frame(now);
      if (!reduceMotion || Math.abs(target - minutes) > 0.05) requestAnimationFrame(loop);
    }
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) { last = performance.now(); requestAnimationFrame(loop); } }).observe(canvas);

    return {
      ok: true,
      start() { applySun(sunV); requestAnimationFrame(loop); },
      setMinutes(m) { target = m; if (reduceMotion) requestAnimationFrame(loop); },
      async setCity(key) {
        if (key === cityKey) return window.YOLO_CITIES[key];
        const data = await loadCityData(key);
        if (cityGroup) { canvas.classList.add("is-switching"); await new Promise((r) => setTimeout(r, 350)); }
        if (cityGroup) { scene.remove(cityGroup); cityGroup.traverse((o) => o.geometry && o.geometry.dispose()); }
        cityGroup = buildCity(data);
        scene.add(cityGroup);
        cityKey = key; city = HERO_CITIES[key];
        sunV = sunVector(city, minutes); applySun(sunV);
        if (reduceMotion) requestAnimationFrame(loop);
        canvas.classList.remove("is-switching");
        return data;
      },
    };
  })();

  /* ---------------------------------------------------------
     2. Local details per city (currency, transport, names)
     --------------------------------------------------------- */
  const LOCAL = {
    osu:     { cur: "GH₵", ride: "Trotro", stop: "Circle", work: "Oxford Street", friend: "Ama", gift: 40, rent: 350, wallet: 1240.5 },
    yaba:    { cur: "₦", ride: "Danfo", stop: "Sabo", work: "Herbert Macaulay Way", friend: "Tolu", gift: 5000, rent: 45000, wallet: 152400 },
    nairobi: { cur: "KSh", ride: "Matatu", stop: "Kencom", work: "Moi Avenue", friend: "Wanjiru", gift: 400, rent: 3500, wallet: 12850 },
  };
  const money = (cur, v) => `${cur} ${v.toLocaleString("en-GB", { minimumFractionDigits: v < 10000 ? 2 : 0, maximumFractionDigits: 2 })}`;

  /* ---------------------------------------------------------
     3. Scene clock, city switch, HUD
     --------------------------------------------------------- */
  const range = $("#timeRange"), out = $("#timeOut"), syncBtn = $("#syncTime"), capInfo = $("#capInfo");
  const walletEl = $("#wallet"), lockPlace = $("#lockPlace"), lockDate = $("#lockDate");
  let heroKey = "osu", synced = false, syncTimer = null, wallet = LOCAL.osu.wallet;
  const setTime = (m) => {
    range.value = Math.round(m);
    out.textContent = fmt(m);
    $$(".js-phtime").forEach((el) => (el.textContent = fmt(m)));
    World.setMinutes(+m);
  };
  const caption = (data) => {
    if (data) capInfo.textContent = `${HERO_CITIES[heroKey].label}: ${data.b.length.toLocaleString("en-GB")} real buildings and ${data.r.length.toLocaleString("en-GB")} streets from OpenStreetMap. Drag the clock and the sun follows.`;
  };
  const showWallet = () => (walletEl.textContent = money(LOCAL[heroKey].cur, wallet));
  const showDate = () => {
    try { lockDate.textContent = new Intl.DateTimeFormat("en-GB", { timeZone: HERO_CITIES[heroKey].tz, weekday: "long", day: "numeric", month: "long" }).format(new Date()); } catch { /* keep default */ }
    lockPlace.textContent = HERO_CITIES[heroKey].label;
  };
  const syncTick = () => setTime(zoned(HERO_CITIES[heroKey].tz).mins);
  const setSync = (on) => {
    synced = on;
    syncBtn.setAttribute("aria-pressed", on);
    clearInterval(syncTimer);
    if (on) { syncTick(); syncTimer = setInterval(syncTick, 30000); }
  };
  range.addEventListener("input", () => { if (synced) setSync(false); setTime(+range.value); });
  syncBtn.addEventListener("click", () => setSync(!synced));
  setTime(+range.value);
  showWallet(); showDate();

  $$(".hud__cities button").forEach((b) => b.addEventListener("click", async () => {
    const key = b.dataset.city;
    if (key === heroKey) return;
    $$(".hud__cities button").forEach((x) => x.classList.toggle("is-on", x === b));
    heroKey = key; wallet = LOCAL[key].wallet;
    showWallet(); showDate();
    if (synced) syncTick();
    notifQueue = buildNotifs(key); notifIdx = 0; $("#notifs").innerHTML = ""; pushNotif(); pushNotif();
    try { caption(await World.setCity(key)); } catch { /* keep the previous city on screen */ }
  }));

  World.setCity("osu").then(caption).catch(() => {}).finally(() => World.start());

  // Needs drain slowly while you watch; eating or sleeping tops them up
  const needs = ["food", "energy", "mood", "clean"].map((k) => ({ el: $(`#n-${k}`), v: parseFloat($(`#n-${k}`).style.width) }));
  setInterval(() => {
    if (document.hidden) return;
    needs.forEach((n) => {
      n.v -= 0.6 + Math.random() * 1.2;
      if (n.v < 18) n.v = 82 + Math.random() * 16;
      n.el.style.width = `${n.v.toFixed(1)}%`;
    });
  }, 2200);

  /* ---------------------------------------------------------
     4. Phone notifications in the hero
     --------------------------------------------------------- */
  const buildNotifs = (key) => {
    const L = LOCAL[key];
    return [
      { a: "#eab308", app: "Mobile money", h: "Payment received", b: `${money(L.cur, L.gift)} from ${L.friend}`, gift: L.gift },
      { a: "#f59e0b", app: "Work", h: "Shift starts at 09:00", b: `Cashier on ${L.work}. Leave by 08:40.` },
      { a: "#22c55e", app: "Maps", h: `${L.ride} to ${L.work}`, b: `Next one from ${L.stop} in 4 min.` },
      { a: "#3b82f6", app: "Messages", h: L.friend, b: "Wedding is at 4 on Saturday. You coming?" },
      { a: "#f97316", app: "Home", h: "Rent due in 3 days", b: `${money(L.cur, L.rent)} to your landlord.` },
      { a: "#ef4444", app: "Council", h: "Polls close at 22:00", b: "Your ward election. 1,204 votes in so far." },
      { a: "#8b5cf6", app: "News", h: "Market day tomorrow", b: "Stalls open from 06:00." },
    ];
  };
  const notifEl = $("#notifs");
  let notifQueue = buildNotifs("osu"), notifIdx = 0, heroVisible = true;
  const pushNotif = () => {
    const n = notifQueue[notifIdx++ % notifQueue.length];
    const li = document.createElement("li");
    li.className = "notif";
    li.style.setProperty("--a", n.a);
    const h = document.createElement("p"); h.className = "notif__h";
    h.textContent = n.app;
    const t = document.createElement("small"); t.textContent = "now"; h.appendChild(t);
    const b = document.createElement("p"); b.className = "notif__b";
    const bh = document.createElement("b"); bh.textContent = n.h + " "; b.append(bh, n.b);
    li.append(h, b);
    $$(".notif small", notifEl).forEach((s, i) => (s.textContent = `${(i + 1) * 3}m ago`));
    notifEl.prepend(li);
    while (notifEl.children.length > 4) notifEl.lastElementChild.remove();
    if (n.gift) { wallet += n.gift; showWallet(); }
  };
  pushNotif(); pushNotif();
  const heroObs = new IntersectionObserver(([en]) => (heroVisible = en.isIntersecting));
  heroObs.observe($(".hero"));
  if (!reduceMotion) setInterval(() => { if (heroVisible && !document.hidden) pushNotif(); }, 3600);

  /* ---------------------------------------------------------
     5. Header turns solid once the page scrolls
     --------------------------------------------------------- */
  const topBar = $(".top");
  const onScroll = () => topBar.classList.toggle("is-solid", scrollY > 40);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  /* ---------------------------------------------------------
     6. A day in YOLO: steps drive the stage and the phone
     --------------------------------------------------------- */
  const steps = $$(".step"), stageImgs = $$(".stage__img"), screens = $$(".day .screen");
  const stageTime = $("#stageTime"), stagePh = $("#stagePhTime");
  let dayIdx = -1;
  const setStep = (i) => {
    if (i === dayIdx) return;
    dayIdx = i;
    steps.forEach((s, k) => s.classList.toggle("is-on", k === i));
    stageImgs.forEach((im, k) => im.classList.toggle("is-on", k === i));
    screens.forEach((s) => s.classList.toggle("is-on", +s.dataset.screen === i));
    const t = steps[i].querySelector(".step__time").textContent;
    stageTime.textContent = t; stagePh.textContent = t;
    if (i === 1) drawMap(); else stopMap();
  };
  const stepObs = new IntersectionObserver((ents) => ents.forEach((en) => { if (en.isIntersecting) setStep(+en.target.dataset.i); }), { rootMargin: "-45% 0px -45% 0px" });
  steps.forEach((s) => stepObs.observe(s));

  // Work: shift ring and pay tick along
  const ring = $("#shiftRing"), shiftLeft = $("#shiftLeft"), earnedEl = $("#earned"), salesEl = $("#sales");
  let shift = 0.31, earned = 31.2, sales = 1284;
  setInterval(() => {
    if (document.hidden) return;
    shift = shift >= 1 ? 0 : shift + 0.004;
    earned = shift === 0 ? 0 : earned + 0.35;
    const left = Math.round((1 - shift) * 480);
    ring.style.strokeDashoffset = (314.16 * (1 - shift)).toFixed(1);
    shiftLeft.textContent = `${Math.floor(left / 60)}h ${String(left % 60).padStart(2, "0")}m`;
    earnedEl.textContent = money("GH₵", earned);
    if (Math.random() < 0.4) { sales += 6 + Math.round(Math.random() * 40); salesEl.textContent = money("GH₵", sales); }
  }, 1000);

  // Maps: Osu's real streets from the same OpenStreetMap data as the hero
  const mapCv = $("#mapCanvas");
  let mapRaf = 0, mapT = 0;
  function drawMap() {
    const data = window.YOLO_CITIES && window.YOLO_CITIES.osu;
    if (!data || !mapCv.clientWidth) return;
    const dpr = Math.min(devicePixelRatio || 1, 2), W = mapCv.clientWidth, H = mapCv.clientHeight;
    mapCv.width = W * dpr; mapCv.height = H * dpr;
    const ctx = mapCv.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const span = 700, s = Math.max(W, H) / span, cx = W / 2, cy = H * 0.4;
    const P = (x, z) => [cx + x * s, cy + z * s];
    const lines = data.r.map((r) => { const l = []; for (let i = 1; i < r.length; i += 2) l.push(P(r[i], r[i + 1])); return [r[0], l]; });
    let route = null, best = 0;
    lines.forEach(([c, l]) => {
      if (c < 1) return;
      let len = 0; for (let i = 1; i < l.length; i++) len += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
      const mid = l[Math.floor(l.length / 2)], onScreen = mid[0] > 0 && mid[0] < W && mid[1] > 0 && mid[1] < H;
      if (onScreen && len > best) { best = len; route = l; }
    });
    const stroke = (l, w, col) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath(); l.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.stroke(); };
    const frame = () => {
      ctx.fillStyle = "#eef1f4"; ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = "#dde2e8";
      data.b.forEach((b) => {
        ctx.beginPath();
        for (let i = 2; i < b.length; i += 2) { const [x, y] = P(b[i] / 10, b[i + 1] / 10); i === 2 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
        ctx.fill();
      });
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      lines.forEach(([c, l]) => stroke(l, (c >= 1 ? 7 : 4) * Math.min(1.4, s * 2.4), "#cfd5dd"));
      lines.forEach(([c, l]) => stroke(l, (c >= 1 ? 5 : 2.6) * Math.min(1.4, s * 2.4), c >= 3 ? "#fde68a" : "#ffffff"));
      if (route) {
        stroke(route, 6, "#3b82f6");
        let total = 0; const seg = [];
        for (let i = 1; i < route.length; i++) { const d = Math.hypot(route[i][0] - route[i - 1][0], route[i][1] - route[i - 1][1]); seg.push(d); total += d; }
        let d = (mapT * 40) % total, i = 0;
        while (i < seg.length - 1 && d > seg[i]) { d -= seg[i]; i++; }
        const f = seg[i] ? d / seg[i] : 0, x = lerp(route[i][0], route[i + 1][0], f), y = lerp(route[i][1], route[i + 1][1], f);
        ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(x, y, 9, 0, 7); ctx.fill();
        ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fill();
        const [ex, ey] = route[route.length - 1];
        ctx.fillStyle = "#ef4444"; ctx.beginPath(); ctx.arc(ex, ey, 7, 0, 7); ctx.fill();
      }
      ctx.fillStyle = "rgba(15,23,42,.55)"; ctx.font = "600 10px system-ui, sans-serif"; ctx.fillText("© OpenStreetMap contributors", 8, 14);
    };
    cancelAnimationFrame(mapRaf);
    let last = performance.now();
    const loop = (now) => { mapT += (now - last) / 1000; last = now; frame(); if (!reduceMotion) mapRaf = requestAnimationFrame(loop); };
    mapRaf = requestAnimationFrame(loop);
  }
  function stopMap() { cancelAnimationFrame(mapRaf); }

  /* ---------------------------------------------------------
     7. Cities: a select screen with live local skies
     --------------------------------------------------------- */
  const COUNTRY = {
    "Africa/Accra": "Ghana", "Africa/Lagos": "Nigeria", "Africa/Nairobi": "Kenya", "Africa/Johannesburg": "South Africa",
    "Africa/Dakar": "Senegal", "Africa/Cairo": "Egypt", "Europe/London": "United Kingdom", "Europe/Paris": "France",
    "America/New_York": "United States", "Asia/Kolkata": "India", "America/Sao_Paulo": "Brazil", "Asia/Tokyo": "Japan",
  };
  const SKY = {
    night: ["#0b1430", "#1d2b55", "#e6ecff", "Night"], dawn: ["#33406f", "#f4a25b", "#fff7e6", "Sunrise"],
    day: ["#4f8fd6", "#b9dbff", "#0b1120", "Day"], dusk: ["#2b2f5e", "#f08a4b", "#fff7e6", "Sunset"],
  };
  const skyFor = (h) => h < 5.5 || h >= 19.5 ? "night" : h < 7.5 ? "dawn" : h < 17 ? "day" : "dusk";
  const tilesEl = $("#tiles");
  const skyline = (seed) => {
    let s = seed, x = 0, out = "";
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    let win = "", stars = "";
    while (x < 240) {
      const w = 10 + rnd() * 22, h = 18 + rnd() * 62, top = 210 - h;
      out += `<rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${(w - 2).toFixed(1)}" height="${h.toFixed(1)}"/>`;
      for (let wy = top + 5; wy < 200; wy += 7) for (let wx = x + 3; wx < x + w - 5; wx += 5) if (rnd() < 0.38) win += `<rect x="${wx.toFixed(1)}" y="${wy.toFixed(1)}" width="2" height="3"/>`;
      x += w;
    }
    for (let i = 0; i < 18; i++) stars += `<circle cx="${(rnd() * 240).toFixed(1)}" cy="${(rnd() * 110).toFixed(1)}" r="${(0.5 + rnd() * 0.8).toFixed(2)}"/>`;
    return `<g class="tile__stars" fill="#fff">${stars}</g><g class="tile__city">${out}</g><g class="tile__win" fill="#ffd68a">${win}</g>`;
  };
  tilesEl.innerHTML = PLACES.map(([n, c, tz], i) => `
    <li class="tile" data-tz="${tz}">
      <svg viewBox="0 0 240 210" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <circle class="tile__sun" cx="120" cy="100" r="14"/>
        ${skyline(i * 7919 + 13)}
      </svg>
      <p class="tile__time">--:--</p><p class="tile__part"></p>
      <p class="tile__name">${n}<small>${c ? c + ", " : ""}${COUNTRY[tz] || ""}</small></p>
    </li>`).join("");
  const tickTiles = () => $$(".tile", tilesEl).forEach((li) => {
    const z = zoned(li.dataset.tz), h = z.h + z.m / 60, k = skyFor(h), [s1, s2, fg, word] = SKY[k];
    li.classList.toggle("is-night", k === "night"); li.classList.toggle("is-dusk", k === "dusk" || k === "dawn");
    li.style.setProperty("--s1", s1); li.style.setProperty("--s2", s2); li.style.setProperty("--fg", fg);
    li.querySelector(".tile__time").textContent = z.text;
    li.querySelector(".tile__part").textContent = word;
    const sun = li.querySelector(".tile__sun"), night = k === "night";
    const f = night ? ((h + 24 - 19.5) % 24) / 10 : (h - 5.5) / 14;
    sun.setAttribute("cx", (40 + clamp(f, 0, 1) * 170).toFixed(1));
    sun.setAttribute("cy", (165 - Math.sin(clamp(f, 0, 1) * Math.PI) * 88).toFixed(1));
    sun.setAttribute("fill", night ? "#e8ecf8" : k === "day" ? "#fff6c9" : "#ffd27a");
    li.querySelector(".tile__city").setAttribute("fill", night ? "#060a18" : k === "day" ? "#2c4a73" : "#2a1f3d");
    li.querySelector(".tile__city").setAttribute("opacity", night ? "1" : ".85");
  });
  tickTiles(); setInterval(tickTiles, 30000);

  /* ---------------------------------------------------------
     8. Developers: the sample trip moves through its states
     --------------------------------------------------------- */
  const tripLis = $$("#tripSteps li");
  let tripI = 0;
  setInterval(() => { tripI = (tripI + 1) % (tripLis.length + 1); tripLis.forEach((li, k) => li.classList.toggle("is-done", k < tripI)); }, 1400);

  /* ---------------------------------------------------------
     9. New life card
     --------------------------------------------------------- */
  const startBtn = $("#startBtn");
  $$(".newlife__opts button").forEach((b) => b.addEventListener("click", () => {
    $$(".newlife__opts button").forEach((x) => x.classList.toggle("is-on", x === b));
    startBtn.textContent = `Start in ${b.dataset.start}`;
  }));

  $("#year").textContent = new Date().getFullYear();
})();
