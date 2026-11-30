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
          col = mix(col, uHor*0.55, smoothstep(0.0, -0.25, d.y));
          float s = max(dot(d, normalize(uSun)), 0.0);
          col += uSunCol * (pow(s, 6.0)*0.18 + pow(s, 64.0)*0.5 + pow(s, 2400.0)*30.0);
          float st = hash(floor(d*520.0));
          col += vec3(0.9,0.92,1.0) * smoothstep(0.9975, 1.0, st) * uNight * smoothstep(0.05, 0.3, d.y) * 2.0;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <encodings_fragment>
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
    const groundMat = new T.MeshStandardMaterial({ color: 0x4a423d, roughness: 1 });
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
    const roadMat = new T.MeshStandardMaterial({ color: 0x5a5560, roughness: 1, emissive: 0x000000, polygonOffset: true, polygonOffsetFactor: -2 });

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
    const palette = [0xd8c9b3, 0xc9a184, 0xbdb6aa, 0xe4d8c4, 0xa98f7a, 0xcdbfcf, 0xd4b98f, 0xb9a89a].map((c) => new T.Color(c));
    const shopCol = new T.Color(0xead8c0), holyCol = new T.Color(0xf3efe8);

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
        const roofC = c.clone().multiplyScalar(0.82);
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], q = pts[(i + 1) % pts.length];
          // (a0, b1, b0) and (a0, a1, b1) face outward for a positive-area ring
          pushV(a[0], 0, a[1], c, g); pushV(q[0], h, q[1], c, g); pushV(q[0], 0, q[1], c, g);
          pushV(a[0], 0, a[1], c, g); pushV(a[0], h, a[1], c, g); pushV(q[0], h, q[1], c, g);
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

      const group = new T.Group();
      group.add(roads, mesh);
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
    const horDay = C(0.62, 0.72, 0.88), horNight = C(0.015, 0.025, 0.06), horDusk = C(1.0, 0.58, 0.3);
    const zenDay = C(0.16, 0.32, 0.68), zenNight = C(0.003, 0.008, 0.03), zenDusk = C(0.07, 0.12, 0.3);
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
      sun.intensity = 3.2 * smooth(-0.02, 0.1, e);
      sun.position.set(v.x * 1200, Math.max(v.y, 0.02) * 1200, v.z * 1200);
      hemi.color.copy(zen.clone().lerp(hor, 0.4));
      hemi.groundColor.setRGB(0.22, 0.17, 0.14).multiplyScalar(0.3 + day);
      hemi.intensity = 0.25 + 0.55 * day;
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
     2. City + time-of-day controls, HUD
     --------------------------------------------------------- */
  const range = $("#timeRange"), out = $("#timeOut"), syncBtn = $("#syncTime");
  let heroKey = "osu", synced = false, syncTimer = null;
  const tbTime = $("#tbTime"), tbCity = $("#tbCity"), timebar = $("#timebar"), timeToggle = $("#timeToggle"), timePanel = $("#timePanel");
  const setTime = (m) => { range.value = Math.round(m); out.textContent = fmt(m); tbTime.textContent = fmt(m); World.setMinutes(+m); };
  const setPanel = (open) => {
    timePanel.hidden = !open;
    timebar.classList.toggle("is-open", open);
    timeToggle.setAttribute("aria-expanded", open);
  };
  timeToggle.addEventListener("click", () => setPanel(timePanel.hidden));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !timePanel.hidden) { setPanel(false); timeToggle.focus(); } });
  document.addEventListener("pointerdown", (e) => { if (!timePanel.hidden && !timebar.contains(e.target)) setPanel(false); });
  const syncTick = () => setTime(zoned(HERO_CITIES[heroKey].tz).mins);
  range.addEventListener("input", () => {
    synced = false; syncBtn.classList.remove("is-on"); clearInterval(syncTimer);
    setTime(+range.value);
  });
  syncBtn.addEventListener("click", () => {
    synced = !synced;
    syncBtn.classList.toggle("is-on", synced);
    clearInterval(syncTimer);
    if (synced) { syncTick(); syncTimer = setInterval(syncTick, 30000); }
  });
  setTime(+range.value);

  const hud = { city: $("#hudCity"), lat: $("#hudLat"), lon: $("#hudLon"), local: $("#hudLocal"), b: $("#hudBuildings"), s: $("#hudStreets") };
  const updateHud = (key, data) => {
    const c = HERO_CITIES[key];
    hud.city.textContent = c.label;
    hud.lat.textContent = `${Math.abs(c.lat).toFixed(4)}° ${c.lat >= 0 ? "N" : "S"}`;
    hud.lon.textContent = `${Math.abs(c.lon).toFixed(4)}° ${c.lon >= 0 ? "E" : "W"}`;
    if (data) { hud.b.textContent = data.b.length.toLocaleString("en-GB"); hud.s.textContent = data.r.length.toLocaleString("en-GB"); }
  };
  const tickClocks = () => {
    const c = HERO_CITIES[heroKey];
    const z = zoned(c.tz).text;
    hud.local.textContent = z;
    const nc = $("#needsClock"); if (nc) nc.textContent = `${c.short} · ${z}`;
  };
  setInterval(tickClocks, 15000);

  $$(".citypick .chip").forEach((b) => b.addEventListener("click", async () => {
    const key = b.dataset.city;
    $$(".citypick .chip").forEach((x) => x.classList.toggle("is-on", x === b));
    heroKey = key;
    tbCity.textContent = HERO_CITIES[key].short;
    tickClocks();
    updateHud(key);
    if (synced) syncTick();
    try { updateHud(key, await World.setCity(key)); } catch { /* keep the previous city on screen */ }
  }));

  /* ---------------------------------------------------------
     3. Loader
     --------------------------------------------------------- */
  const statuses = ["Loading the map…", "Raising the buildings…", "Laying the streets…", "Setting the clock to Accra…", "Opening the markets…", "Welcome."];
  const loadCount = $("#loadCount"), loadBar = $("#loadBar"), loadStatus = $("#loadStatus");
  const loadStart = performance.now();
  let cityReady = false, loaded = false;
  updateHud("osu"); tickClocks();
  const firstCity = World.setCity("osu").then((d) => updateHud("osu", d)).catch(() => {}).finally(() => { cityReady = true; });
  const finishLoad = () => {
    $(".loader").classList.add("is-done");
    document.body.classList.remove("is-loading");
    document.body.classList.add("is-ready");
    setTimeout(() => $$(".hero .reveal-up").forEach((el, i) => setTimeout(() => el.classList.add("is-in"), i * 120)), 400);
  };
  const loadTick = () => {
    if (loaded) return;
    const p = clamp((performance.now() - loadStart) / 1800, 0, cityReady ? 1 : 0.92);
    const lp = 1 - Math.pow(1 - p, 3);
    loadCount.textContent = String(Math.round(lp * 100)).padStart(3, "0");
    loadBar.style.transform = `scaleX(${lp})`;
    loadStatus.textContent = statuses[Math.min(statuses.length - 1, Math.floor(lp * (statuses.length - 1)))];
    if (p >= 1 || performance.now() - loadStart > 8000) { loaded = true; setTimeout(finishLoad, 250); }
  };
  const loadTimer = setInterval(() => { loadTick(); if (loaded) clearInterval(loadTimer); }, 30);
  firstCity.then(() => World.start());

  /* ---------------------------------------------------------
     4. Cursor
     --------------------------------------------------------- */
  const cursor = $(".cursor");
  if (matchMedia("(hover: hover) and (pointer: fine)").matches) {
    document.body.classList.add("has-cursor");
    const dot = $(".cursor__dot"), ring = $(".cursor__ring"), label = $(".cursor__label");
    const c = { x: innerWidth / 2, y: innerHeight / 2, rx: innerWidth / 2, ry: innerHeight / 2 };
    addEventListener("pointermove", (e) => { c.x = e.clientX; c.y = e.clientY; }, { passive: true });
    const tick = () => {
      c.rx = lerp(c.rx, c.x, 0.18); c.ry = lerp(c.ry, c.y, 0.18);
      dot.style.transform = `translate(${c.x}px, ${c.y}px) translate(-50%,-50%)`;
      ring.style.transform = `translate(${c.rx}px, ${c.ry}px) translate(-50%,-50%)`;
      label.style.transform = `translate(${c.rx}px, ${c.ry}px) translate(-50%,-50%)`;
      requestAnimationFrame(tick);
    };
    tick();
    document.addEventListener("pointerover", (e) => {
      const t = e.target.closest("[data-hover], a, button, input, summary");
      cursor.classList.toggle("is-hover", !!t);
      label.textContent = t && t.dataset.hover ? t.dataset.hover : "";
    });
  }

  /* ---------------------------------------------------------
     5. Nav
     --------------------------------------------------------- */
  const nav = $(".nav"), burger = $(".nav__burger"), menu = $(".mobile-menu");
  let lastY = 0;
  const onScrollNav = () => {
    const y = scrollY;
    nav.classList.toggle("is-scrolled", y > 40);
    nav.classList.toggle("is-hidden", y > lastY && y > innerHeight * 0.8 && !menu.classList.contains("is-open"));
    lastY = y;
  };
  burger.addEventListener("click", () => {
    const open = !menu.classList.contains("is-open");
    menu.classList.toggle("is-open", open);
    burger.setAttribute("aria-expanded", open);
    menu.setAttribute("aria-hidden", !open);
    document.body.style.overflow = open ? "hidden" : "";
  });
  $$(".mobile-menu a").forEach((a) => a.addEventListener("click", () => { if (menu.classList.contains("is-open")) burger.click(); }));

  /* ---------------------------------------------------------
     6. Reveal on scroll + counters
     --------------------------------------------------------- */
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (!en.isIntersecting) return;
      en.target.classList.add("is-in");
      const num = en.target.querySelector("[data-count]");
      if (num) countUp(num);
      io.unobserve(en.target);
    });
  }, { threshold: 0.2, rootMargin: "0px 0px -8% 0px" });
  $$(".reveal-up:not(.hero .reveal-up), .onelife__title").forEach((el) => io.observe(el));

  function countUp(el) {
    const end = +el.dataset.count, start = performance.now(), dur = 1400;
    if (!end) { el.textContent = "0"; return; }
    const step = (now) => {
      const p = clamp((now - start) / dur, 0, 1);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 4)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------------------------------------------------
     7. Manifesto word-by-word reveal
     --------------------------------------------------------- */
  const manifesto = $("#manifesto");
  const accentWords = new Set(["real", "YOLO"]);
  manifesto.innerHTML = manifesto.textContent.trim().split(/\s+/)
    .map((w) => `<span class="w${accentWords.has(w) ? " accent" : ""}">${w}</span>`).join(" ");
  const words = $$(".w", manifesto);
  const onScrollManifesto = () => {
    const r = manifesto.getBoundingClientRect();
    const p = clamp((innerHeight * 0.85 - r.top) / (r.height + innerHeight * 0.35), 0, 1);
    const n = Math.floor(p * words.length * 1.05);
    words.forEach((w, i) => w.classList.toggle("on", i < n));
  };

  /* ---------------------------------------------------------
     8. Horizontal "Your life" scroller
     --------------------------------------------------------- */
  const sys = $("#life"), track = $("#sysTrack"), sysProg = $("#sysProgress");
  const onScrollSystems = () => {
    if (innerWidth <= 640) { track.style.transform = ""; return; }
    const r = sys.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - innerHeight), 0, 1);
    const max = track.scrollWidth - innerWidth;
    track.style.transform = `translate3d(${-max * p}px,0,0)`;
    sysProg.style.transform = `scaleX(${p})`;
  };

  /* ---------------------------------------------------------
     9. Places list with live local times
     --------------------------------------------------------- */
  const list = $("#cityList");
  list.innerHTML = PLACES.map(([n, c, tz]) =>
    `<li class="city" data-tz="${tz}"><span class="city__name">${n}${c ? `<small>${c}</small>` : ""}</span><span class="city__sky"></span><span class="city__time">--:--</span></li>`).join("");
  const tickPlaces = () => $$(".city", list).forEach((li) => {
    const z = zoned(li.dataset.tz), h = z.h + z.m / 60, sky = li.querySelector(".city__sky");
    li.querySelector(".city__time").textContent = z.text;
    sky.className = "city__sky " + (h >= 7 && h < 17 ? "day" : (h >= 5.5 && h < 7) || (h >= 17 && h < 19) ? "dusk" : "night");
    sky.title = h >= 6 && h < 18.5 ? "Daytime there" : "Night-time there";
  });
  tickPlaces(); setInterval(tickPlaces, 15000);

  /* ---------------------------------------------------------
     10. Scroll dispatcher
     --------------------------------------------------------- */
  let ticking = false;
  const onScroll = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => { onScrollNav(); onScrollManifesto(); onScrollSystems(); ticking = false; });
  };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", onScroll);
  onScroll();

  /* ---------------------------------------------------------
     11. "Your life" card animations (2D canvas)
     --------------------------------------------------------- */
  const PINK = "212,175,55", PURP = "59,130,246", YEL = "243,229,171", CYAN = "34,211,238", GRN = "74,222,128", INK = "248,250,252";
  const BG = "#020617";
  const mono = "10px JetBrains Mono, monospace";

  const vizzes = {
    // Work: a 24-hour dial with today's shift and pay
    shift(ctx, w, h) {
      let earned = 0;
      return (t, dt) => {
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
        const cx = w / 2, cy = h / 2 + 8, R = Math.min(w, h) * 0.3;
        const day = (t * 0.06) % 1;
        const A = (f) => f * Math.PI * 2 - Math.PI / 2;
        ctx.lineWidth = 1;
        for (let i = 0; i < 24; i++) {
          const a = A(i / 24), r1 = R + 10, r2 = R + (i % 6 ? 15 : 22);
          ctx.strokeStyle = `rgba(${INK},${i % 6 ? 0.25 : 0.6})`;
          ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
        }
        ctx.lineWidth = 10;
        ctx.strokeStyle = `rgba(${INK},0.1)`; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
        const s0 = 9 / 24, s1 = 17 / 24;
        ctx.strokeStyle = `rgba(${PURP},0.45)`; ctx.beginPath(); ctx.arc(cx, cy, R, A(s0), A(s1)); ctx.stroke();
        const working = day > s0 && day < s1;
        if (working) { earned += dt * 9.5; ctx.strokeStyle = `rgb(${PINK})`; ctx.beginPath(); ctx.arc(cx, cy, R, A(s0), A(day)); ctx.stroke(); }
        if (day < 0.01) earned = 0;
        ctx.fillStyle = `rgb(${YEL})`; ctx.beginPath(); ctx.arc(cx + Math.cos(A(day)) * R, cy + Math.sin(A(day)) * R, 6, 0, Math.PI * 2); ctx.fill();
        ctx.textAlign = "center"; ctx.fillStyle = `rgb(${INK})`; ctx.font = "600 28px Plus Jakarta Sans, sans-serif"; ctx.fillText(fmt(day * 1440), cx, cy + 4);
        ctx.font = mono; ctx.fillStyle = working ? `rgb(${PINK})` : `rgba(${INK},0.5)`; ctx.fillText(working ? "ON SHIFT" : "OFF SHIFT", cx, cy + 24);
        ctx.textAlign = "left"; ctx.fillStyle = `rgba(${INK},0.6)`; ctx.fillText("TODAY'S PAY", 16, 24);
        ctx.fillStyle = `rgb(${GRN})`; ctx.font = "600 18px Plus Jakarta Sans, sans-serif"; ctx.fillText(`+ ${earned.toFixed(2)}`, 16, 46);
      };
    },
    // Business: sales coming in
    market(ctx, w, h) {
      const n = 40; let v = 0.4, acc = 0, total = 0;
      const data = Array.from({ length: n }, () => (v = clamp(v + (Math.random() - 0.45) * 0.08, 0.1, 0.9)));
      return (t, dt) => {
        acc += dt;
        if (acc > 0.4) { acc = 0; data.shift(); v = clamp(v + (Math.random() - 0.46) * 0.1, 0.1, 0.9); data.push(v); total += v * 12; }
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = `rgba(${INK},0.06)`; ctx.lineWidth = 1;
        for (let i = 1; i < 5; i++) { ctx.beginPath(); ctx.moveTo(0, h / 5 * i); ctx.lineTo(w, h / 5 * i); ctx.stroke(); }
        const bw = w / n, base = h - 14;
        data.forEach((d, i) => {
          const bh = d * (h - 76);
          const g = ctx.createLinearGradient(0, base - bh, 0, base);
          g.addColorStop(0, i === n - 1 ? `rgb(${PINK})` : `rgba(${PURP},0.85)`); g.addColorStop(1, `rgba(${PURP},0.1)`);
          ctx.fillStyle = g; ctx.fillRect(i * bw + bw * 0.18, base - bh, bw * 0.64, bh);
        });
        ctx.font = mono; ctx.textAlign = "left"; ctx.fillStyle = `rgba(${INK},0.6)`; ctx.fillText("YOUR RESTAURANT · SALES TODAY", 16, 24);
        ctx.fillStyle = `rgb(${YEL})`; ctx.font = "600 18px Plus Jakarta Sans, sans-serif"; ctx.fillText(total.toFixed(2), 16, 46);
      };
    },
    // Getting around: vehicles on a street grid
    traffic(ctx, w, h) {
      const cols = 6, rows = 5, gx = w / cols, gy = h / rows;
      const cars = Array.from({ length: 34 }, (_, i) => {
        const horiz = Math.random() < 0.5;
        return { horiz, lane: ((Math.random() * (horiz ? rows - 1 : cols - 1)) | 0) + 1, p: Math.random() * (horiz ? w : h), v: (30 + Math.random() * 60) * (Math.random() < 0.5 ? 1 : -1), kind: i % 4 };
      });
      return (t, dt) => {
        ctx.fillStyle = "rgba(2,6,23,0.45)"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = `rgba(${INK},0.08)`; ctx.lineWidth = 6;
        for (let i = 1; i < cols; i++) { ctx.beginPath(); ctx.moveTo(i * gx, 0); ctx.lineTo(i * gx, h); ctx.stroke(); }
        for (let j = 1; j < rows; j++) { ctx.beginPath(); ctx.moveTo(0, j * gy); ctx.lineTo(w, j * gy); ctx.stroke(); }
        for (const c of cars) {
          c.p += c.v * dt;
          const L = c.horiz ? w : h;
          if (c.p > L + 10) c.p = -10; if (c.p < -10) c.p = L + 10;
          const off = c.v > 0 ? 2.5 : -2.5;
          const x = c.horiz ? c.p : c.lane * gx + off, y = c.horiz ? c.lane * gy + off : c.p;
          ctx.fillStyle = `rgb(${c.kind === 0 ? YEL : c.kind === 1 ? PINK : c.kind === 2 ? CYAN : INK})`;
          const len = c.kind === 0 ? 11 : 7;
          if (c.horiz) ctx.fillRect(x - len / 2, y - 2, len, 4); else ctx.fillRect(x - 2, y - len / 2, 4, len);
        }
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, 36);
        ctx.font = mono; ctx.textAlign = "left";
        ctx.fillStyle = `rgb(${YEL})`; ctx.fillText("■ TROTRO", 16, 24);
        ctx.fillStyle = `rgb(${PINK})`; ctx.fillText("■ TAXI", 100, 24);
        ctx.fillStyle = `rgb(${CYAN})`; ctx.fillText("■ CAR", 164, 24);
        ctx.fillStyle = `rgb(${INK})`; ctx.fillText("■ WALKING", 216, 24);
      };
    },
    // Community: people gather for a service, then head home
    gather(ctx, w, h) {
      const venue = { x: w / 2, y: h / 2 + 10 };
      const ppl = Array.from({ length: 90 }, () => ({ x: Math.random() * w, y: Math.random() * h, hx: Math.random() * w, hy: 40 + Math.random() * (h - 40), vx: 0, vy: 0 }));
      return (t) => {
        ctx.fillStyle = "rgba(2,6,23,0.4)"; ctx.fillRect(0, 0, w, h);
        const phase = (t % 12) / 12, gathering = phase < 0.55;
        const pulse = gathering ? smooth(0, 0.2, phase) : 1 - smooth(0.55, 0.75, phase);
        ctx.strokeStyle = `rgba(${PURP},${0.15 + pulse * 0.5})`; ctx.lineWidth = 1;
        for (let r = 0; r < 3; r++) { ctx.beginPath(); ctx.arc(venue.x, venue.y, 26 + r * 22 + (t * 12) % 22, 0, Math.PI * 2); ctx.stroke(); }
        ctx.fillStyle = `rgb(${PURP})`; ctx.fillRect(venue.x - 12, venue.y - 12, 24, 24);
        ctx.fillStyle = `rgb(${INK})`; ctx.fillRect(venue.x - 1, venue.y - 8, 2, 16); ctx.fillRect(venue.x - 5, venue.y - 4, 10, 2);
        ppl.forEach((p, i) => {
          const ang = i / ppl.length * Math.PI * 2, rr = 22 + (i % 5) * 7;
          const tx = gathering ? venue.x + Math.cos(ang) * rr : p.hx, ty = gathering ? venue.y + Math.sin(ang) * rr : p.hy;
          p.vx = lerp(p.vx, (tx - p.x) * 0.02, 0.1); p.vy = lerp(p.vy, (ty - p.y) * 0.02, 0.1);
          p.x += p.vx + Math.sin(t * 2 + i) * 0.15; p.y += p.vy + Math.cos(t * 2 + i) * 0.15;
          ctx.fillStyle = `rgba(${INK},0.85)`; ctx.beginPath(); ctx.arc(p.x, p.y, 2.2, 0, Math.PI * 2); ctx.fill();
        });
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, 36);
        ctx.font = mono; ctx.textAlign = "left"; ctx.fillStyle = `rgba(${INK},0.6)`;
        ctx.fillText(gathering ? "SUNDAY · SERVICE AT 09:00" : "SERVICE OVER · HEADING HOME", 16, 24);
      };
    },
    // Have a say: an example council count
    ballot(ctx, w, h) {
      const cands = [{ n: "CANDIDATE A", c: PINK }, { n: "CANDIDATE B", c: CYAN }, { n: "YOU", c: YEL }];
      let votes = [0, 0, 0], acc = 0;
      return (t, dt) => {
        acc += dt;
        if (acc > 0.08) { acc = 0; const r = Math.random(); votes[r < 0.33 ? 0 : r < 0.6 ? 1 : 2]++; }
        if (votes.reduce((a, b) => a + b) > 180) votes = [0, 0, 0];
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
        const total = Math.max(1, votes.reduce((a, b) => a + b)), lead = votes.indexOf(Math.max(...votes));
        ctx.font = mono; ctx.textAlign = "left"; ctx.fillStyle = `rgba(${INK},0.6)`;
        ctx.fillText("COUNCIL ELECTION · COUNTING", 16, 24);
        const top = 60, gap = (h - top - 24) / 3;
        cands.forEach((c, i) => {
          const y = top + i * gap, bw = (w - 32) * (votes[i] / total);
          ctx.fillStyle = `rgba(${INK},0.06)`; ctx.fillRect(16, y + 16, w - 32, 14);
          ctx.fillStyle = `rgb(${c.c})`; ctx.fillRect(16, y + 16, bw, 14);
          ctx.fillStyle = i === lead ? `rgb(${INK})` : `rgba(${INK},0.6)`;
          ctx.fillText(c.n + (i === lead ? "  ▲ LEADING" : ""), 16, y + 8);
          ctx.textAlign = "right"; ctx.fillText(`${Math.round(votes[i] / total * 100)}%`, w - 16, y + 8); ctx.textAlign = "left";
        });
      };
    },
    // Phone: messages and mobile money moving between players
    society(ctx, w, h) {
      const nodes = Array.from({ length: 40 }, () => ({ x: Math.random() * w, y: 40 + Math.random() * (h - 40), vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, r: 1.5 + Math.random() * 3 }));
      const pulses = []; let acc = 0;
      return (t, dt) => {
        ctx.fillStyle = BG; ctx.fillRect(0, 0, w, h);
        acc += dt;
        for (const n of nodes) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > w) n.vx *= -1; if (n.y < 40 || n.y > h) n.vy *= -1; }
        const links = [];
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 95) { links.push([a, b]); ctx.strokeStyle = `rgba(${INK},${(1 - d / 95) * 0.28})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        }
        if (acc > 0.22 && links.length) { acc = 0; const l = links[(Math.random() * links.length) | 0]; pulses.push({ a: l[0], b: l[1], p: 0, money: Math.random() < 0.3 }); }
        for (let i = pulses.length - 1; i >= 0; i--) {
          const p = pulses[i]; p.p += dt * 1.3;
          if (p.p >= 1) { pulses.splice(i, 1); continue; }
          const x = lerp(p.a.x, p.b.x, p.p), y = lerp(p.a.y, p.b.y, p.p), col = p.money ? GRN : PINK;
          ctx.fillStyle = `rgb(${col})`; ctx.beginPath(); ctx.arc(x, y, 2.6, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = `rgba(${col},0.6)`; ctx.beginPath(); ctx.moveTo(p.a.x, p.a.y); ctx.lineTo(x, y); ctx.stroke();
        }
        nodes.forEach((n) => { ctx.fillStyle = `rgba(${INK},0.9)`; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill(); });
        ctx.font = mono; ctx.textAlign = "left";
        ctx.fillStyle = `rgb(${PINK})`; ctx.fillText("● MESSAGE", 16, 24);
        ctx.fillStyle = `rgb(${GRN})`; ctx.fillText("● MOBILE MONEY", 110, 24);
      };
    },
  };

  $$(".sys-viz").forEach((cv) => {
    const ctx = cv.getContext("2d");
    let frame = null, running = false, last = 0, t = 0;
    const setup = () => {
      const dpr = Math.min(devicePixelRatio || 1, 2);
      const w = cv.clientWidth, h = cv.clientHeight;
      cv.width = w * dpr; cv.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      frame = vizzes[cv.dataset.viz](ctx, w, h);
    };
    const loop = (now) => {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000 || 0.016); last = now; t += dt;
      frame(t, dt);
      if (!reduceMotion) requestAnimationFrame(loop);
    };
    new IntersectionObserver(([en]) => {
      running = en.isIntersecting;
      if (running) { if (!frame) setup(); last = performance.now(); requestAnimationFrame(loop); }
    }).observe(cv);
    addEventListener("resize", () => { if (frame) setup(); });
  });

  $("#year").textContent = new Date().getFullYear();
})();
