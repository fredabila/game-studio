/* =========================================================
   YOLO — Buzz Innovations Ltd
   Landing page interactions + real-time WebGL world
   ========================================================= */
(() => {
  "use strict";

  const $ = (s, c = document) => c.querySelector(s);
  const $$ = (s, c = document) => [...c.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* ---------------------------------------------------------
     1. Real-time terrain (raymarched heightfield, WebGL1)
     --------------------------------------------------------- */
  const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p,0.0,1.0); }`;

  const FRAG = `
precision highp float;
uniform vec2  uRes;
uniform float uTime;
uniform vec3  uSun;
uniform vec2  uMouse;

const mat2 m2 = mat2(0.8,-0.6,0.6,0.8);

float hash(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float hash3(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx+31.32); return fract((p.x+p.y)*p.z); }

vec3 noised(vec2 x){
  vec2 p = floor(x), f = fract(x);
  vec2 u = f*f*(3.0-2.0*f);
  vec2 du = 6.0*f*(1.0-f);
  float a = hash(p), b = hash(p+vec2(1,0)), c = hash(p+vec2(0,1)), d = hash(p+vec2(1,1));
  return vec3(a+(b-a)*u.x+(c-a)*u.y+(a-b-c+d)*u.x*u.y,
              du*(vec2(b-a,c-a)+(a-b-c+d)*u.yx));
}
float noise(vec2 x){ return noised(x).x; }

float fbm(vec2 p){ float a=0.0,b=0.5; for(int i=0;i<5;i++){ a+=b*noise(p); b*=0.5; p=m2*p*2.03; } return a; }

// Erosion-like fbm: derivatives damp detail on slopes
float terr(vec2 p, int oct){
  float a = 0.0, b = 1.0; vec2 d = vec2(0.0);
  for(int i=0;i<11;i++){
    if(i>=oct) break;
    vec3 n = noised(p);
    d += n.yz;
    a += b*n.x/(1.0+dot(d,d));
    b *= 0.5;
    p = m2*p*2.0;
  }
  return a;
}
float H(vec2 xz, int oct){ return 170.0*terr(xz*0.0032, oct) - 48.0; }

float march(vec3 ro, vec3 rd, float tmax){
  float t = 2.0;
  for(int i=0;i<170;i++){
    vec3 p = ro + rd*t;
    float h = p.y - H(p.xz, 6);
    if(abs(h) < 0.0018*t || t > tmax) break;
    t += 0.42*h;
  }
  return t;
}

vec3 calcNormal(vec3 p, float t){
  vec2 e = vec2(0.0012*t + 0.03, 0.0);
  return normalize(vec3(H(p.xz-e.xy,10)-H(p.xz+e.xy,10), 2.0*e.x, H(p.xz-e.yx,10)-H(p.xz+e.yx,10)));
}

float softShadow(vec3 ro, vec3 rd){
  float res = 1.0, t = 3.0;
  for(int i=0;i<36;i++){
    vec3 p = ro + rd*t;
    float h = p.y - H(p.xz, 5);
    res = min(res, 14.0*h/t);
    t += clamp(h, 3.0, 50.0);
    if(res < 0.01 || p.y > 320.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

vec3 sunColor(vec3 sun){
  float se = sun.y;
  return mix(vec3(1.0,0.38,0.12), vec3(1.0,0.93,0.82), smoothstep(0.02,0.45,se)) * smoothstep(-0.06,0.08,se) * 3.2;
}

vec3 skyBase(vec3 rd, vec3 sun){
  float se = sun.y;
  float day  = smoothstep(-0.18, 0.28, se);
  float gold = 1.0 - smoothstep(0.0, 0.32, abs(se+0.02));
  vec3 zen = mix(vec3(0.006,0.01,0.028), vec3(0.16,0.33,0.68), day);
  vec3 hor = mix(vec3(0.025,0.035,0.07), vec3(0.6,0.72,0.88), day);
  float facing = 0.5+0.5*dot(normalize(rd.xz+1e-4), normalize(sun.xz+1e-4));
  hor = mix(hor, vec3(1.05,0.46,0.2), gold*(0.35+0.65*facing));
  zen = mix(zen, vec3(0.22,0.2,0.36), gold*0.35);
  float y = max(rd.y, 0.0);
  vec3 col = mix(hor, zen, pow(y, 0.45));
  float sd = max(dot(rd, sun), 0.0);
  col += vec3(1.0,0.55,0.25)*pow(sd, 6.0)*0.45*(gold+0.25)*smoothstep(-0.2,0.05,se);
  return col;
}

vec3 sky(vec3 ro, vec3 rd, vec3 sun){
  vec3 col = skyBase(rd, sun);
  float se = sun.y;
  float sd = max(dot(rd, sun), 0.0);
  col += vec3(1.0,0.85,0.6)*pow(sd, 1200.0)*14.0*smoothstep(-0.04,0.02,se);
  float night = 1.0 - smoothstep(-0.22, 0.02, se);
  if(night > 0.0 && rd.y > 0.0){
    vec3 q = floor(rd*420.0);
    float s = hash3(q);
    col += vec3(0.9,0.95,1.0)*smoothstep(0.9985,1.0,s)*night*1.1*smoothstep(0.0,0.2,rd.y);
  }
  if(rd.y > 0.0){
    vec2 uv = ro.xz + rd.xz*(1400.0-ro.y)/rd.y;
    float c = fbm(uv*0.00045 + vec2(uTime*0.006, uTime*0.002));
    float dens = smoothstep(0.42, 0.78, c) * smoothstep(0.0, 0.18, rd.y);
    float day = smoothstep(-0.2, 0.3, se);
    vec3 lit = mix(vec3(0.05,0.06,0.09), vec3(1.0,0.97,0.94), day);
    lit = mix(lit, vec3(1.0,0.55,0.32)*1.2, (1.0-smoothstep(0.0,0.3,abs(se)))*0.85);
    vec3 shade = mix(vec3(0.02,0.025,0.04), vec3(0.45,0.5,0.6), day);
    vec3 cc = mix(lit, shade, smoothstep(0.55, 0.9, c));
    cc += sunColor(sun)*pow(sd, 10.0)*0.25;
    col = mix(col, cc, dens*0.9);
  }
  return col;
}

vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14), 0.0, 1.0); }

void main(){
  vec2 uv = (2.0*gl_FragCoord.xy - uRes) / uRes.y;
  vec3 sun = normalize(uSun);
  float se = sun.y;

  // Camera glides over the landscape, following the ground
  float ct = uTime*14.0;
  vec3 ro = vec3(90.0*sin(ct*0.0021), 0.0, -ct);
  float g1 = max(H(ro.xz, 4), 0.0);
  float g2 = max(H(ro.xz + vec2(0.0,-110.0), 4), 0.0);
  float g3 = max(H(ro.xz + vec2(-70.0,-40.0), 4), 0.0);
  float g4 = max(H(ro.xz + vec2(70.0,-40.0), 4), 0.0);
  ro.y = max(max(g1, g2*0.9), max(g3, g4)*0.8) + 70.0;
  vec3 ta = ro + vec3(sin(ct*0.0031)*0.35 + uMouse.x*0.45, -0.2 + uMouse.y*0.16, -1.0);
  vec3 cw = normalize(ta - ro);
  vec3 cu = normalize(cross(cw, vec3(sin(ct*0.0017)*0.04, 1.0, 0.0)));
  vec3 cv = cross(cu, cw);
  vec3 rd = normalize(uv.x*cu + uv.y*cv + 1.65*cw);

  float tmax = 3200.0;
  float t = march(ro, rd, tmax);
  float tw = rd.y < 0.0 ? -ro.y/rd.y : 1e9;

  vec3 sc = sunColor(sun);
  float day = smoothstep(-0.18, 0.28, se);
  vec3 ambSky = mix(vec3(0.006,0.01,0.025), vec3(0.26,0.36,0.52), day);
  vec3 moonDir = normalize(vec3(-sun.x, max(-sun.y,0.2), -sun.z));
  vec3 moonCol = vec3(0.035,0.05,0.09)*(1.0-day);

  vec3 col;
  float dist;

  if(min(t, tw) > tmax){
    col = sky(ro, rd, sun);
    dist = tmax;
  } else if(tw < t){
    // ---------- Water ----------
    dist = tw;
    vec3 pos = ro + rd*tw;
    vec2 w = pos.xz*0.08 + uTime*0.25;
    vec3 n = normalize(vec3((noise(w)-0.5)*0.25 + (noise(w*2.7+3.1)-0.5)*0.12, 1.0,
                            (noise(w+7.3)-0.5)*0.25 + (noise(w*2.3-1.7)-0.5)*0.12));
    vec3 rf = reflect(rd, n);
    float fre = 0.04 + 0.96*pow(1.0 - max(dot(-rd, n), 0.0), 5.0);
    float depth = clamp(-H(pos.xz, 5)/25.0, 0.0, 1.0);
    vec3 deep = mix(vec3(0.05,0.14,0.16), vec3(0.008,0.03,0.05), depth) * (ambSky*1.6 + sc*0.08);
    col = mix(deep, sky(pos, rf, sun), fre);
    col += sc*pow(max(dot(rf, sun), 0.0), 220.0)*2.0;
  } else {
    // ---------- Terrain ----------
    dist = t;
    vec3 pos = ro + rd*t;
    vec3 nor = calcNormal(pos, t);
    float n1 = noise(pos.xz*0.045);
    float n2 = noise(pos.xz*0.6);

    vec3 rock  = mix(vec3(0.16,0.13,0.11), vec3(0.3,0.26,0.21), n1);
    vec3 grass = mix(vec3(0.07,0.11,0.035), vec3(0.16,0.17,0.06), n1);
    vec3 sand  = vec3(0.46,0.4,0.3);
    vec3 snow  = vec3(0.86,0.9,0.96);

    float slope = nor.y;
    vec3 alb = mix(rock, grass, smoothstep(0.66, 0.8, slope + (n1-0.5)*0.12) * (1.0-smoothstep(70.0, 110.0, pos.y)));
    alb = mix(alb, sand, (1.0-smoothstep(0.5, 4.5, pos.y))*smoothstep(0.55, 0.8, slope));
    float snowAmt = smoothstep(118.0, 140.0, pos.y + (n1-0.5)*40.0) * smoothstep(0.62, 0.8, slope);
    alb = mix(alb, snow, snowAmt);
    alb *= 0.75 + 0.5*n2;

    float dif = clamp(dot(nor, sun), 0.0, 1.0);
    float sh = (dif > 0.001 && se > -0.05) ? softShadow(pos + nor*0.6, sun) : 0.0;
    float amb = 0.5 + 0.5*nor.y;
    float bac = clamp(dot(nor, normalize(vec3(-sun.x, 0.0, -sun.z))), 0.0, 1.0);
    float mdif = clamp(dot(nor, moonDir), 0.0, 1.0);

    vec3 lin = sc*dif*sh*1.1
             + ambSky*amb*0.9
             + sc*bac*0.06
             + moonCol*mdif*2.0;
    col = alb*lin;
    // snow sparkle / spec
    vec3 hv = normalize(sun - rd);
    col += snowAmt*sc*pow(max(dot(nor, hv), 0.0), 40.0)*0.25*sh;
  }

  // ---------- Atmosphere / fog ----------
  if(dist < tmax){
    float fogAmt = 1.0 - exp(-dist*0.00048);
    vec3 fogCol = skyBase(normalize(vec3(rd.x, 0.04, rd.z)), sun);
    float sd = max(dot(rd, sun), 0.0);
    fogCol += sc*pow(sd, 8.0)*0.18;
    col = mix(col, fogCol, fogAmt);
  }
  // low valley haze
  float hz = exp(-max(ro.y + rd.y*min(dist, 900.0), 0.0)*0.02) * (1.0 - exp(-min(dist,900.0)*0.002));
  col = mix(col, skyBase(vec3(rd.x, 0.02, rd.z), sun)*0.9, clamp(hz*0.18, 0.0, 1.0));

  // Sun glare
  float sd = max(dot(rd, sun), 0.0);
  col += sc*pow(sd, 32.0)*0.12;

  // Exposure + tone map + grade
  col *= mix(1.5, 1.05, day);
  col = aces(col);
  col = pow(col, vec3(0.4545));
  col = mix(col, col*col*(3.0-2.0*col), 0.35);
  vec2 q = gl_FragCoord.xy/uRes;
  col *= 0.55 + 0.45*pow(16.0*q.x*q.y*(1.0-q.x)*(1.0-q.y), 0.18);
  gl_FragColor = vec4(col, 1.0);
}`;

  const World = (() => {
    const canvas = $("#world");
    const gl = canvas && (canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "high-performance" }) ||
                          canvas.getContext("experimental-webgl"));
    if (!gl) return { ok: false, setMinutes() {} };

    const compile = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
      return s;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT), fs = compile(gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return { ok: false, setMinutes() {} };
    const prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) { console.warn(gl.getProgramInfoLog(prog)); return { ok: false, setMinutes() {} }; }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const U = {
      res: gl.getUniformLocation(prog, "uRes"),
      time: gl.getUniformLocation(prog, "uTime"),
      sun: gl.getUniformLocation(prog, "uSun"),
      mouse: gl.getUniformLocation(prog, "uMouse"),
    };

    let scale = 0.5, minutes = 1095, targetMinutes = 1095;
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    let visible = true, last = performance.now(), simTime = 40, frames = 0, fpsT = 0;
    const fpsEl = $("#hudFps");

    const resize = () => {
      const w = Math.max(1, Math.floor(canvas.clientWidth * scale));
      const h = Math.max(1, Math.floor(canvas.clientHeight * scale));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);
    };
    addEventListener("resize", resize);

    addEventListener("pointermove", (e) => {
      mouse.tx = (e.clientX / innerWidth) * 2 - 1;
      mouse.ty = -((e.clientY / innerHeight) * 2 - 1);
    }, { passive: true });

    new IntersectionObserver(([en]) => { visible = en.isIntersecting; if (visible) { last = performance.now(); requestAnimationFrame(loop); } })
      .observe(canvas);

    const sunDir = (m) => {
      const a = (m / 1440 - 0.25) * Math.PI * 2; // 06:00 → horizon east, 12:00 → zenith
      return [-Math.cos(a) * 0.85, Math.sin(a), -0.55];
    };

    function draw(dt) {
      mouse.x = lerp(mouse.x, mouse.tx, 0.04);
      mouse.y = lerp(mouse.y, mouse.ty, 0.04);
      minutes = lerp(minutes, targetMinutes, 0.08);
      resize();
      gl.uniform2f(U.res, canvas.width, canvas.height);
      gl.uniform1f(U.time, simTime);
      gl.uniform3fv(U.sun, sunDir(minutes));
      gl.uniform2f(U.mouse, mouse.x, mouse.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function loop(now) {
      if (!visible) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!reduceMotion) simTime += dt;
      draw(dt);

      // Adaptive resolution
      frames++; fpsT += dt;
      if (fpsT > 1) {
        const fps = frames / fpsT;
        if (fpsEl) fpsEl.textContent = Math.round(fps);
        if (fps < 34 && scale > 0.28) scale = Math.max(0.28, scale - 0.08);
        else if (fps > 57 && scale < 0.8) scale = Math.min(0.8, scale + 0.05);
        frames = 0; fpsT = 0;
      }
      if (!reduceMotion || Math.abs(minutes - targetMinutes) > 0.5) requestAnimationFrame(loop);
    }

    return {
      ok: true,
      start() { requestAnimationFrame(loop); },
      setMinutes(m) { targetMinutes = m; if (reduceMotion) requestAnimationFrame(loop); },
    };
  })();

  /* ---------------------------------------------------------
     2. Time-of-day control
     --------------------------------------------------------- */
  const range = $("#timeRange"), out = $("#timeOut"), syncBtn = $("#syncTime");
  const fmt = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(Math.floor(m % 60)).padStart(2, "0")}`;
  let synced = false, syncTimer = null;
  const setTime = (m) => { range.value = m; out.textContent = fmt(m); World.setMinutes(+m); };
  range.addEventListener("input", () => {
    synced = false; syncBtn.classList.remove("is-on"); clearInterval(syncTimer);
    setTime(+range.value);
  });
  syncBtn.addEventListener("click", () => {
    synced = !synced;
    syncBtn.classList.toggle("is-on", synced);
    clearInterval(syncTimer);
    if (synced) {
      const tick = () => { const d = new Date(); setTime(d.getHours() * 60 + d.getMinutes()); };
      tick(); syncTimer = setInterval(tick, 30000);
    }
  });
  setTime(+range.value);

  /* ---------------------------------------------------------
     3. HUD telemetry
     --------------------------------------------------------- */
  const hudAlt = $("#hudAlt"), hudLat = $("#hudLat"), hudLon = $("#hudLon"), hudWind = $("#hudWind");
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  setInterval(() => {
    const t = performance.now() / 1000;
    hudAlt.textContent = `${String(Math.round(412 + Math.sin(t * 0.3) * 60 + Math.sin(t * 1.1) * 8)).padStart(4, "0")} m`;
    hudLat.textContent = `${(51.4769 + t * 0.00011).toFixed(4)}° N`;
    hudLon.textContent = `${(0.0005 + Math.sin(t * 0.05) * 0.002).toFixed(4)}° W`;
    hudWind.textContent = `${Math.round(12 + Math.sin(t * 0.4) * 5)} km/h ${dirs[Math.floor((Math.sin(t * 0.02) + 1) * 3.99) % 8]}`;
  }, 250);

  /* ---------------------------------------------------------
     4. Loader
     --------------------------------------------------------- */
  const statuses = ["Generating terrain…", "Eroding mountains…", "Filling oceans…", "Seeding forests…", "Forming weather…", "Populating world…", "Welcome."];
  const loadCount = $("#loadCount"), loadBar = $("#loadBar"), loadStatus = $("#loadStatus");
  const loadStart = performance.now();
  let loaded = false;
  const loadTick = () => {
    if (loaded) return;
    const p = clamp((performance.now() - loadStart) / 1800, 0, 1);
    const lp = 1 - Math.pow(1 - p, 3);
    loadCount.textContent = String(Math.round(lp * 100)).padStart(3, "0");
    loadBar.style.transform = `scaleX(${lp})`;
    loadStatus.textContent = statuses[Math.min(statuses.length - 1, Math.floor(lp * (statuses.length - 1)))];
    if (p >= 1) { loaded = true; setTimeout(finishLoad, 250); }
  };
  const loadTimer = setInterval(() => { loadTick(); if (loaded) clearInterval(loadTimer); }, 30);
  const finishLoad = () => {
    $(".loader").classList.add("is-done");
    document.body.classList.remove("is-loading");
    document.body.classList.add("is-ready");
    setTimeout(() => $$(".hero .reveal-up").forEach((el, i) => setTimeout(() => el.classList.add("is-in"), i * 120)), 400);
  };
  if (World.ok) World.start();

  /* ---------------------------------------------------------
     5. Cursor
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
      const t = e.target.closest("[data-hover], a, button, input");
      cursor.classList.toggle("is-hover", !!t);
      label.textContent = t && t.dataset.hover ? t.dataset.hover : "";
    });
  }

  /* ---------------------------------------------------------
     6. Nav: scrolled state, hide on scroll down, mobile menu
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
  $$(".mobile-menu a").forEach((a) => a.addEventListener("click", () => burger.click()));

  /* ---------------------------------------------------------
     7. Reveal on scroll + counters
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
    const end = +el.dataset.count, start = performance.now(), dur = 1600;
    const step = (now) => {
      const p = clamp((now - start) / dur, 0, 1);
      el.textContent = Math.round(end * (1 - Math.pow(1 - p, 4)));
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  /* ---------------------------------------------------------
     8. Manifesto word-by-word reveal
     --------------------------------------------------------- */
  const manifesto = $("#manifesto");
  const accentWords = new Set(["ours.", "once."]);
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
     9. Horizontal systems scroller
     --------------------------------------------------------- */
  const sys = $("#systems"), track = $("#sysTrack"), sysProg = $("#sysProgress");
  const onScrollSystems = () => {
    if (innerWidth <= 640) { track.style.transform = ""; return; }
    const r = sys.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - innerHeight), 0, 1);
    const max = track.scrollWidth - innerWidth;
    track.style.transform = `translate3d(${-max * p}px,0,0)`;
    sysProg.style.transform = `scaleX(${p})`;
  };

  /* ---------------------------------------------------------
     10. Heart rate readout
     --------------------------------------------------------- */
  const bpm = $("#bpm");
  setInterval(() => { bpm.textContent = `${Math.round(70 + Math.sin(performance.now() / 3000) * 6 + Math.random() * 3)} BPM`; }, 1200);

  /* ---------------------------------------------------------
     11. Scroll dispatcher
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
     12. System card visualisations (2D canvas)
     --------------------------------------------------------- */
  const ACC = "255,90,31", INK = "236,232,223";
  const vnoise = (() => {
    const p = new Uint8Array(512);
    for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [p[i], p[j]] = [p[j], p[i]]; }
    for (let i = 0; i < 256; i++) p[i + 256] = p[i];
    const f = (t) => t * t * (3 - 2 * t);
    const g = (h) => (h / 255) * 2 - 1;
    return (x, y) => {
      const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, xf = x - Math.floor(x), yf = y - Math.floor(y);
      const a = g(p[p[X] + Y]), b = g(p[p[X + 1] + Y]), c = g(p[p[X] + Y + 1]), d = g(p[p[X + 1] + Y + 1]);
      const u = f(xf), v = f(yf);
      return lerp(lerp(a, b, u), lerp(c, d, u), v);
    };
  })();

  const vizzes = {
    wind(ctx, w, h) {
      const pts = Array.from({ length: 420 }, () => ({ x: Math.random() * w, y: Math.random() * h, l: Math.random() * 100 }));
      ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, w, h);
      return (t) => {
        ctx.fillStyle = "rgba(11,11,12,0.08)"; ctx.fillRect(0, 0, w, h);
        ctx.lineWidth = 1;
        for (const p of pts) {
          const a = vnoise(p.x * 0.006, p.y * 0.006 + t * 0.08) * Math.PI * 2 + 0.6;
          const nx = p.x + Math.cos(a) * 1.8, ny = p.y + Math.sin(a) * 1.8;
          const hot = vnoise(p.x * 0.004 + 9, p.y * 0.004) > 0.2;
          ctx.strokeStyle = hot ? `rgba(${ACC},0.7)` : `rgba(${INK},0.35)`;
          ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(nx, ny); ctx.stroke();
          p.x = nx; p.y = ny; p.l--;
          if (p.l < 0 || p.x < 0 || p.x > w || p.y < 0 || p.y > h) { p.x = Math.random() * w; p.y = Math.random() * h; p.l = 60 + Math.random() * 80; }
        }
      };
    },
    terrain(ctx, w, h) {
      return (t) => {
        ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, w, h);
        const rows = 28, step = h / (rows + 6);
        for (let r = 0; r < rows; r++) {
          const y0 = step * (r + 5);
          ctx.beginPath();
          for (let x = 0; x <= w; x += 4) {
            const cx = Math.abs(x - w / 2) / (w / 2);
            const amp = Math.pow(1 - cx, 2) * 70;
            const n = vnoise(x * 0.012, r * 0.35 - t * 0.35) * 0.6 + vnoise(x * 0.03, r * 0.5 - t * 0.35) * 0.4;
            const y = y0 - Math.max(0, n + 0.3) * amp;
            x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
          }
          ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
          ctx.fillStyle = "#0b0b0c"; ctx.fill();
          ctx.strokeStyle = r === rows - 8 ? `rgba(${ACC},0.95)` : `rgba(${INK},${0.2 + (r / rows) * 0.5})`;
          ctx.lineWidth = 1; ctx.stroke();
        }
      };
    },
    flock(ctx, w, h) {
      const boids = Array.from({ length: 70 }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: Math.random() - 0.5, vy: Math.random() - 0.5 }));
      const pred = { x: w / 2, y: h / 2 };
      return (t) => {
        ctx.fillStyle = "rgba(11,11,12,0.35)"; ctx.fillRect(0, 0, w, h);
        pred.x = w / 2 + Math.cos(t * 0.6) * w * 0.32; pred.y = h / 2 + Math.sin(t * 0.9) * h * 0.3;
        for (const b of boids) {
          let cx = 0, cy = 0, ax = 0, ay = 0, sx = 0, sy = 0, n = 0;
          for (const o of boids) {
            if (o === b) continue;
            const dx = o.x - b.x, dy = o.y - b.y, d2 = dx * dx + dy * dy;
            if (d2 < 2500) { cx += o.x; cy += o.y; ax += o.vx; ay += o.vy; n++; if (d2 < 220) { sx -= dx; sy -= dy; } }
          }
          if (n) { b.vx += ((cx / n - b.x) * 0.0008 + (ax / n - b.vx) * 0.04); b.vy += ((cy / n - b.y) * 0.0008 + (ay / n - b.vy) * 0.04); }
          b.vx += sx * 0.012; b.vy += sy * 0.012;
          const px = b.x - pred.x, py = b.y - pred.y, pd = Math.hypot(px, py);
          if (pd < 90) { b.vx += (px / pd) * 0.35; b.vy += (py / pd) * 0.35; }
          b.vx += (w / 2 - b.x) * 0.00012; b.vy += (h / 2 - b.y) * 0.00012;
          const sp = Math.hypot(b.vx, b.vy), max = 2.4;
          if (sp > max) { b.vx = (b.vx / sp) * max; b.vy = (b.vy / sp) * max; }
          b.x += b.vx; b.y += b.vy;
          const a = Math.atan2(b.vy, b.vx);
          ctx.fillStyle = `rgba(${INK},0.9)`;
          ctx.beginPath();
          ctx.moveTo(b.x + Math.cos(a) * 6, b.y + Math.sin(a) * 6);
          ctx.lineTo(b.x + Math.cos(a + 2.5) * 3.5, b.y + Math.sin(a + 2.5) * 3.5);
          ctx.lineTo(b.x + Math.cos(a - 2.5) * 3.5, b.y + Math.sin(a - 2.5) * 3.5);
          ctx.fill();
        }
        ctx.fillStyle = `rgb(${ACC})`;
        ctx.beginPath(); ctx.arc(pred.x, pred.y, 5, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = `rgba(${ACC},0.35)`;
        ctx.beginPath(); ctx.arc(pred.x, pred.y, 90, 0, Math.PI * 2); ctx.stroke();
      };
    },
    market(ctx, w, h) {
      const n = 48; let v = 0.5;
      const data = Array.from({ length: n }, () => (v = clamp(v + (Math.random() - 0.48) * 0.08, 0.1, 0.9)));
      let acc = 0;
      return (t, dt) => {
        acc += dt;
        if (acc > 0.35) { acc = 0; data.shift(); v = clamp(v + (Math.random() - 0.49) * 0.09, 0.1, 0.9); data.push(v); }
        ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, w, h);
        ctx.strokeStyle = `rgba(${INK},0.06)`; ctx.lineWidth = 1;
        for (let i = 1; i < 6; i++) { ctx.beginPath(); ctx.moveTo(0, (h / 6) * i); ctx.lineTo(w, (h / 6) * i); ctx.stroke(); }
        const bw = w / n;
        data.forEach((d, i) => {
          const prev = data[i - 1] ?? d;
          const up = d >= prev;
          const y1 = h - prev * h * 0.8 - h * 0.1, y2 = h - d * h * 0.8 - h * 0.1;
          ctx.fillStyle = up ? `rgba(${INK},0.75)` : `rgba(${ACC},0.9)`;
          ctx.fillRect(i * bw + bw * 0.25, Math.min(y1, y2), bw * 0.5, Math.max(2, Math.abs(y2 - y1)));
          ctx.fillRect(i * bw + bw * 0.5 - 0.5, Math.min(y1, y2) - 6, 1, Math.abs(y2 - y1) + 12);
        });
        const ly = h - data[n - 1] * h * 0.8 - h * 0.1;
        ctx.setLineDash([3, 4]); ctx.strokeStyle = `rgba(${ACC},0.8)`;
        ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(w, ly); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = `rgb(${ACC})`; ctx.font = "10px JetBrains Mono, monospace";
        ctx.fillText(`GRAIN ${(data[n - 1] * 100).toFixed(2)}`, 12, 20);
      };
    },
    physics(ctx, w, h) {
      const balls = Array.from({ length: 26 }, () => ({ x: Math.random() * w, y: Math.random() * h * 0.5, vx: (Math.random() - 0.5) * 3, vy: 0, r: 6 + Math.random() * 14 }));
      let kick = 0;
      return (t, dt) => {
        ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, w, h);
        kick += dt;
        if (kick > 3.2) { kick = 0; balls.forEach((b) => { b.vy -= 6 + Math.random() * 6; b.vx += (Math.random() - 0.5) * 6; }); }
        for (const b of balls) {
          b.vy += 0.25; b.x += b.vx; b.y += b.vy; b.vx *= 0.995;
          if (b.y + b.r > h - 10) { b.y = h - 10 - b.r; b.vy *= -0.55; b.vx *= 0.9; }
          if (b.x - b.r < 0) { b.x = b.r; b.vx *= -0.7; }
          if (b.x + b.r > w) { b.x = w - b.r; b.vx *= -0.7; }
        }
        for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
          const a = balls[i], b = balls[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), m = a.r + b.r;
          if (d > 0 && d < m) {
            const nx = dx / d, ny = dy / d, o = (m - d) / 2;
            a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
            const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (rv < 0) { const imp = -rv * 0.8; a.vx -= nx * imp * 0.5; a.vy -= ny * imp * 0.5; b.vx += nx * imp * 0.5; b.vy += ny * imp * 0.5; }
          }
        }
        ctx.strokeStyle = `rgba(${INK},0.25)`; ctx.beginPath(); ctx.moveTo(0, h - 10); ctx.lineTo(w, h - 10); ctx.stroke();
        balls.forEach((b, i) => {
          ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
          if (i % 5 === 0) { ctx.fillStyle = `rgb(${ACC})`; ctx.fill(); }
          else { ctx.strokeStyle = `rgba(${INK},0.8)`; ctx.lineWidth = 1; ctx.stroke(); }
          const sp = Math.hypot(b.vx, b.vy);
          if (sp > 1.5) { ctx.strokeStyle = `rgba(${INK},0.2)`; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - b.vx * 5, b.y - b.vy * 5); ctx.stroke(); }
        });
      };
    },
    society(ctx, w, h) {
      const nodes = Array.from({ length: 46 }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, r: 1.5 + Math.random() * 3 }));
      const pulses = [];
      let acc = 0;
      return (t, dt) => {
        ctx.fillStyle = "#0b0b0c"; ctx.fillRect(0, 0, w, h);
        acc += dt;
        for (const n of nodes) { n.x += n.vx; n.y += n.vy; if (n.x < 0 || n.x > w) n.vx *= -1; if (n.y < 0 || n.y > h) n.vy *= -1; }
        const links = [];
        for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i], b = nodes[j], d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d < 90) { links.push([a, b]); ctx.strokeStyle = `rgba(${INK},${(1 - d / 90) * 0.3})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
        }
        if (acc > 0.25 && links.length) { acc = 0; const l = links[(Math.random() * links.length) | 0]; pulses.push({ a: l[0], b: l[1], p: 0 }); }
        for (let i = pulses.length - 1; i >= 0; i--) {
          const p = pulses[i]; p.p += dt * 1.4;
          if (p.p >= 1) { pulses.splice(i, 1); continue; }
          const x = lerp(p.a.x, p.b.x, p.p), y = lerp(p.a.y, p.b.y, p.p);
          ctx.fillStyle = `rgb(${ACC})`; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = `rgba(${ACC},0.6)`; ctx.beginPath(); ctx.moveTo(p.a.x, p.a.y); ctx.lineTo(x, y); ctx.stroke();
        }
        nodes.forEach((n) => { ctx.fillStyle = `rgba(${INK},0.9)`; ctx.beginPath(); ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2); ctx.fill(); });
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

  /* ---------------------------------------------------------
     13. Join form
     --------------------------------------------------------- */
  const form = $("#joinForm"), msg = $("#joinMsg");
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = "That address doesn't look right. Try again."; form.email.focus(); return; }
    // TODO: connect to your mailing list / backend endpoint here.
    msg.textContent = "You're on the list. Watch your inbox — your life begins soon.";
    form.reset();
  });

  $("#year").textContent = new Date().getFullYear();
})();
