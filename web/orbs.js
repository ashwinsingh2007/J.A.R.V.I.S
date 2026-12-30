/* Jarvis Live HUD styles (three.js). Every style is drawn in the theme's accent colour only:
   JARVIS's state changes how it moves, never its colour, and there are no lightning bolts.

   const orb = LiveOrb(canvas)
   orb.setStyle('original' | 'cloud'), orb.setAccent('#d97757'), orb.setLight(bool),
   orb.setState('idle' | 'listening' | 'thinking' | 'speaking' | 'muted' | 'booting' | 'error'),
   orb.mic(level), orb.voice(level), orb.handoff(bool), orb.dispose() */
(function () {
  'use strict';
  const STYLES = ['original', 'cloud', 'fluid', 'glow', 'core'];

  // Motion per state (no colour). Smoothed toward every frame.
  const MOTION = {
    booting:   { spin: 0.15, ringSpin: 0.2,  ringScale: 1.0,  jitter: 0,    core: 0.6, opacity: 0.55, breathe: 0.02,  ripple: 0, fold: 0 },
    idle:      { spin: 0.18, ringSpin: 0.35, ringScale: 1.0,  jitter: 0,    core: 1.0, opacity: 0.9,  breathe: 0.035, ripple: 0, fold: 0 },
    listening: { spin: 0.25, ringSpin: 0.6,  ringScale: 1.08, jitter: 0.02, core: 1.1, opacity: 1.0,  breathe: 0.02,  ripple: 1, fold: 0 },
    thinking:  { spin: 0.9,  ringSpin: -1.8, ringScale: 1.03, jitter: 0.01, core: 1.3, opacity: 1.0,  breathe: 0.05,  ripple: 0, fold: 1 },
    speaking:  { spin: 0.3,  ringSpin: 0.8,  ringScale: 1.0,  jitter: 0,    core: 1.2, opacity: 1.0,  breathe: 0.0,   ripple: 0, fold: 0 },
    error:     { spin: 0.4,  ringSpin: 0.5,  ringScale: 1.0,  jitter: 0.03, core: 1.2, opacity: 1.0,  breathe: 0.12,  ripple: 0, fold: 0 },
    muted:     { spin: 0.04, ringSpin: 0.05, ringScale: 0.96, jitter: 0,    core: 0.4, opacity: 0.3,  breathe: 0.0,   ripple: 0, fold: 0 },
  };
  const lerp = (a, b, t) => a + (b - a) * t;

  function dotTexture() {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.25, 'rgba(255,255,255,0.8)');
    grd.addColorStop(0.6, 'rgba(255,255,255,0.15)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }
  function ringTexture(inner, width) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const g = c.getContext('2d'), grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grd.addColorStop(0, 'rgba(255,255,255,0)'); grd.addColorStop(Math.max(0, inner - width), 'rgba(255,255,255,0)');
    grd.addColorStop(inner, 'rgba(255,255,255,1)'); grd.addColorStop(Math.min(1, inner + width), 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
    return new THREE.CanvasTexture(c);
  }
  function arcGeometry(r, a0, a1, segs) {
    const pts = [];
    for (let i = 0; i <= segs; i++) { const a = a0 + (a1 - a0) * (i / segs); pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0)); }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }
  function ticksGeometry(r0, r1, count, skipEvery) {
    const pts = [];
    for (let i = 0; i < count; i++) {
      if (skipEvery && i % skipEvery === 0) continue;
      const a = (i / count) * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * r0, Math.sin(a) * r0, 0), new THREE.Vector3(Math.cos(a) * r1, Math.sin(a) * r1, 0));
    }
    return new THREE.BufferGeometry().setFromPoints(pts);
  }

  // An event's colour: a short flash over the state's colour (both styles that colour by state use it).
  const EVENT_COL = { task: 0x2ee6c8, done: 0x7dff8a, message: 0xb98cff, notify: 0xff6ad5, error: 0xff4d4d };

  // ---------- Original: today's JARVIS reactor, one colour, no bolts ----------
  function buildOriginal(scene, tex) {
    const R = 0.72, mats = [], ringMats = [], white = new THREE.Color(0xffffff);
    const add = (o) => { scene.add(o); return o; };
    const lineMat = (op) => { const m = new THREE.LineBasicMaterial({ transparent: true, opacity: op }); m.userData.base = op; mats.push(m); return m; };
    const ringMat = (op) => { const m = lineMat(op); ringMats.push(m); return m; };
    const sprite = (map, op, s) => { const m = new THREE.SpriteMaterial({ map, transparent: true, opacity: op, depthWrite: false }); mats.push(m); const sp = add(new THREE.Sprite(m)); sp.scale.set(s, s, 1); return sp; };

    const N = 2600, target = new Float32Array(N * 3), pos = new Float32Array(N * 3), start = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = i * 2.399963;
      target[i * 3] = Math.cos(th) * r * R; target[i * 3 + 1] = y * R; target[i * 3 + 2] = Math.sin(th) * r * R;
      const far = 3 + Math.random() * 5, a = Math.random() * Math.PI * 2, b = (Math.random() - 0.5) * Math.PI;
      start[i * 3] = Math.cos(a) * Math.cos(b) * far; start[i * 3 + 1] = Math.sin(b) * far; start[i * 3 + 2] = Math.sin(a) * Math.cos(b) * far;
    }
    pos.set(start);
    const pgeo = new THREE.BufferGeometry(); pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const pmat = new THREE.PointsMaterial({ size: 0.026, map: tex.dot, transparent: true, opacity: 0.9, depthWrite: false, sizeAttenuation: true }); mats.push(pmat);
    const particles = add(new THREE.Points(pgeo, pmat));
    const globeMat = lineMat(0.16);
    const globe = add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(R * 0.98, 18, 12)), globeMat));
    const halo = sprite(tex.halo, 0.5, R * 2.56), halo2 = sprite(tex.halo2, 0.35, 2.36), glow = sprite(tex.dot, 0.55, 1.6), core = sprite(tex.dot, 0.9, 0.35);
    const icoMat = lineMat(0.4);
    const ico = add(new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(0.34, 1)), icoMat));

    const arcs = [];
    [
      { r: 0.80, spans: [[0, 1.9], [2.4, 3.9], [4.4, 5.6]], speed: 0.35, op: 0.9 },
      { r: 0.86, spans: [[0.3, 0.9], [1.6, 3.3], [3.9, 5.9]], speed: -0.22, op: 0.7 },
      { r: 0.93, spans: [[0, 2.6], [3.2, 5.2]], speed: 0.16, op: 0.8 },
      { r: 1.00, spans: [[0.2, 1.1], [1.5, 2.1], [2.6, 4.9], [5.3, 6.0]], speed: -0.5, op: 0.6 },
      { r: 1.06, spans: [[0, 0.5], [1.2, 2.9], [3.6, 4.1], [4.7, 6.1]], speed: 0.27, op: 0.65 },
    ].forEach((s) => {
      const g = new THREE.Group();
      s.spans.forEach(([a0, a1]) => g.add(new THREE.Line(arcGeometry(s.r, a0, a1, 48), ringMat(s.op))));
      if (s.ticks) g.add(new THREE.LineSegments(ticksGeometry(s.r - 0.012, s.r + 0.012, 36, 0), ringMat(s.op * 0.8)));
      g.userData.speed = s.speed; g.userData.startScale = 2.6 + Math.random() * 1.5; g.scale.setScalar(g.userData.startScale);
      arcs.push(add(g));
    });
    const dial = new THREE.Group();
    // No tick marks or sweep (it read as a radar): a smooth, faint outer ring.
    dial.add(new THREE.Line(arcGeometry(1.12, 0, Math.PI * 2, 160), ringMat(0.22)));
    const sweepMat = lineMat(0);
    const sweep = new THREE.Line(arcGeometry(1.12, 0, 0.55, 24), sweepMat);
    dial.userData.startScale = 3.5; dial.scale.setScalar(3.5); add(dial);
    const tilted = [];
    [[0.95, 1.1, 0.0], [1.02, 0.4, 1.0], [0.88, -0.9, 0.6]].forEach(([r, rx, ry], i) => {
      const g = new THREE.Group(); g.add(new THREE.LineLoop(arcGeometry(r, 0, Math.PI * 2, 160), ringMat(0.22)));
      g.rotation.set(rx, ry, 0); g.userData.speed = i % 2 ? -0.18 : 0.25; g.userData.startScale = 3; g.scale.setScalar(3);
      tilted.push(add(g));
    });
    const SAT = 14, satPos = new Float32Array(SAT * 3), satGeo = new THREE.BufferGeometry();
    satGeo.setAttribute('position', new THREE.BufferAttribute(satPos, 3));
    const satMat = new THREE.PointsMaterial({ size: 0.07, map: tex.dot, transparent: true, opacity: 0.9, depthWrite: false }); mats.push(satMat);
    add(new THREE.Points(satGeo, satMat));
    const satOrb = Array.from({ length: SAT }, (_, i) => ({ r: 0.95 + (i % 4) * 0.07, a: Math.random() * Math.PI * 2, s: (0.15 + Math.random() * 0.25) * (i % 2 ? 1 : -1), tilt: (i % 3) * 0.5 - 0.5 }));
    const dotted = new THREE.Group();
    {
      // Smooth rings only (no dotted scale or markers).
      dotted.add(new THREE.Line(arcGeometry(1.0, 0, Math.PI * 2, 160), ringMat(0.5)));
      dotted.add(new THREE.Line(arcGeometry(1.2, 0, Math.PI * 2, 200), ringMat(0.3)));
    }
    dotted.userData.startScale = 3; dotted.scale.setScalar(3); add(dotted);

    // The two rings that spin while a task runs in another session.
    const hand = new THREE.Group(), handMats = [];
    [[1.32, 1.25, 0.3], [1.4, -1.0, -0.5]].forEach(([r, rx, ry]) => {
      const m = lineMat(0); handMats.push(m);
      const g = new THREE.Group(); g.add(new THREE.LineLoop(arcGeometry(r, 0, Math.PI * 2, 160), m));
      g.add(new THREE.Line(arcGeometry(r + 0.025, 0, 1.2, 40), m)); g.rotation.set(rx, ry, 0); hand.add(g);
    });
    // Not added: the two extra rings for tasks elsewhere are gone (the HUD's readouts show sessions).

    // Two soft energy rings that glow and breathe with the voice.
    // Small lightning bolts from the core, as in the old HUD: rarely when idle, often while thinking.
    const bolts = [];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(30), 3));
      const m = new THREE.LineBasicMaterial({ transparent: true, opacity: 0 }); mats.push(m);
      const line = add(new THREE.Line(geo, m)); line.userData.life = 0; bolts.push(line);
    }
    let nextBolt = 1.5;
    function fireBolt(scale) {
      const b = bolts.find((x) => x.userData.life <= 0); if (!b) return;
      const a = Math.random() * Math.PI * 2, ph = (Math.random() - 0.5) * 2.4;
      const ex = Math.cos(a) * Math.cos(ph) * R * scale, ey = Math.sin(ph) * R * scale, ez = Math.sin(a) * Math.cos(ph) * R * scale;
      const arr = b.geometry.attributes.position.array;
      for (let i = 0; i < 10; i++) { const k = i / 9, j = i === 0 || i === 9 ? 0 : 0.09; arr[i * 3] = ex * k + (Math.random() - 0.5) * j; arr[i * 3 + 1] = ey * k + (Math.random() - 0.5) * j; arr[i * 3 + 2] = ez * k + (Math.random() - 0.5) * j; }
      b.geometry.attributes.position.needsUpdate = true; b.userData.life = 1;
    }
    const flash = { col: new THREE.Color(), life: 0 };
    const ringTex = ringTexture(0.86, 0.06);
    const energy = [sprite(ringTex, 0.45, 2.15), sprite(ringTex, 0.3, 2.6)];
    // The state's colour, blended smoothly: cyan idle, green listening, amber thinking, red error.
    // The theme's accent, tinted by state (never a fixed cyan): listening leans green, thinking amber,
    // speaking brighter, error red.
    const STATE_TINT = { idle: [0xffffff, 0], booting: [0x888888, 0.3], listening: [0x2ed573, 0.35], thinking: [0xffb020, 0.35], speaking: [0xffffff, 0.22], error: [0xff3b3b, 0.8], muted: [0x8a8f98, 0.55] };
    const accentCol = new THREE.Color(), tintCol = new THREE.Color();
    const stateTarget = new THREE.Color();
    let stateTint = false;
    const boot = { t: 0, done: false };
    let spinA = 0, colour = new THREE.Color(), ringCol = new THREE.Color(), coreCol = new THREE.Color();
    return {
      camZ: 3.9,     // as large as the old HUD's reactor: about 0.8 of the box
      tint(on) { stateTint = !!on; },
      event(kind) { const c = EVENT_COL[kind]; if (c) { flash.col.setHex(c); flash.life = 1; if (kind !== 'message') for (let i = 0; i < 3; i++) fireBolt(1); } },
      colour(accent, light) {
        accentCol.copy(accent);
        colour.copy(accent); ringCol.copy(accent); if (!light) ringCol.lerp(white, 0.25);
        coreCol.copy(light ? accent : white);
        const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
        mats.forEach((m) => { m.blending = blending; m.needsUpdate = true; });
        halo.visible = halo2.visible = glow.visible = !light;
        energy.forEach((e) => { e.visible = !light; });   // a soft glow reads as grey haze on a light page
      },
      update(dt, t, s) {
        if (!boot.done) {
          boot.t += dt;
          const p = Math.min(1, boot.t / 2.2), e = 1 - Math.pow(1 - p, 3);
          for (let i = 0; i < N * 3; i++) pos[i] = lerp(start[i], target[i], e);
          pgeo.attributes.position.needsUpdate = true;
          [...arcs, ...tilted, dial, dotted].forEach((g) => g.scale.setScalar(lerp(g.userData.startScale, 1, e)));
          if (p >= 1) boot.done = true;
        } else if (s.jitter > 0.001) {
          for (let i = 0; i < N * 3; i++) pos[i] = target[i] + (Math.random() - 0.5) * s.jitter;
          pgeo.attributes.position.needsUpdate = true; pgeo.userData.dirty = true;
        } else if (pgeo.userData.dirty !== false) { pos.set(target); pgeo.attributes.position.needsUpdate = true; pgeo.userData.dirty = false; }
        spinA += dt * s.spin;
        particles.rotation.y = spinA; particles.rotation.x = Math.sin(t * 0.3) * 0.25;
        globe.rotation.y = spinA * 0.6; globe.rotation.x = 0.35 + Math.sin(t * 0.2) * 0.1;
        ico.rotation.y = -spinA * 1.4; ico.rotation.x = t * 0.5;
        const amp = s.voice * 0.22, sc = 1 + Math.sin(t * 1.6) * s.breathe + amp;
        particles.scale.setScalar(sc); globe.scale.setScalar(sc);
        glow.scale.setScalar((1.5 + amp * 2.2) * s.core); core.scale.setScalar((0.3 + amp * 0.5) * s.core); ico.scale.setScalar(0.95 + amp * 0.6);
        if (boot.done) {
          arcs.forEach((g) => { g.rotation.z += dt * s.ringSpin * g.userData.speed * 3; g.scale.setScalar(s.ringScale); });
          tilted.forEach((g) => { g.rotation.z += dt * g.userData.speed * (0.6 + Math.abs(s.ringSpin)); g.scale.setScalar(s.ringScale); });
          dial.rotation.z -= dt * 0.08; dial.scale.setScalar(s.ringScale); dotted.rotation.z += dt * 0.05; dotted.scale.setScalar(s.ringScale);
        }
        sweep.rotation.z += dt * (0.9 + Math.abs(s.ringSpin) * 0.4);
        for (let i = 0; i < SAT; i++) {
          const o = satOrb[i]; o.a += dt * o.s * (0.6 + Math.abs(s.ringSpin) * 0.4);
          const rr = o.r * s.ringScale * (boot.done ? 1 : 2.5);
          satPos[i * 3] = Math.cos(o.a) * rr; satPos[i * 3 + 1] = Math.sin(o.a) * rr * Math.cos(o.tilt); satPos[i * 3 + 2] = Math.sin(o.a) * rr * Math.sin(o.tilt);
        }
        satGeo.attributes.position.needsUpdate = true;
        hand.children[0].rotation.z += dt * 1.4 * s.hand; hand.children[1].rotation.z -= dt * 1.1 * s.hand;
        hand.scale.setScalar(s.ringScale);

        if (stateTint) {
          const [tc, amt] = STATE_TINT[s.stateName] || STATE_TINT.idle;
          stateTarget.copy(accentCol).lerp(tintCol.setHex(tc), amt);
          const kc = 1 - Math.pow(0.02, dt);
          colour.lerp(stateTarget, kc); ringCol.copy(colour).lerp(white, 0.25); coreCol.copy(white);
        }
        if (flash.life > 0) { flash.life = Math.max(0, flash.life - dt * 0.9); const f = flash.life * flash.life; colour.lerp(flash.col, f * 0.8); ringCol.lerp(flash.col, f * 0.6); }
        if (boot.done && s.stateName !== 'muted') {
          nextBolt -= dt;
          if (nextBolt <= 0) { fireBolt(s.ringScale); const r2 = { thinking: 0.25, speaking: 0.5 + (1 - s.voice), listening: 1.2 }[s.stateName] || 2.5; nextBolt = r2 * (0.5 + Math.random()); }
        }
        bolts.forEach((b) => { if (b.userData.life > 0) { b.userData.life -= dt * 7; b.material.opacity = Math.max(0, b.userData.life) * 0.8; b.material.color.copy(colour).lerp(white, 0.6); } });
        energy.forEach((e, i) => { e.material.color.copy(colour); e.material.opacity = (i ? 0.22 : 0.38) * s.opacity * (1 + amp * 1.6 + (s.stateName === 'listening' ? s.mic * 0.8 : 0)); e.scale.setScalar((i ? 2.6 : 2.15) * s.ringScale * (1 + amp * 0.12 + Math.sin(t * (i ? 0.9 : 1.3)) * 0.012)); });
        pmat.color.copy(colour); pmat.opacity = s.opacity;
        globeMat.color.copy(colour); globeMat.opacity = 0.16 * s.opacity;
        icoMat.color.copy(colour); icoMat.opacity = 0.4 * s.opacity;
        glow.material.color.copy(colour); glow.material.opacity = 0.45 * s.opacity;
        halo.material.color.copy(colour); halo.material.opacity = (0.26 + amp * 0.5) * s.opacity; halo.scale.setScalar(R * 2.56 * s.ringScale * (1 + amp * 0.15));
        halo2.material.color.copy(colour); halo2.material.opacity = 0.32 * s.opacity; halo2.scale.setScalar(2.36 * s.ringScale);
        core.material.color.copy(coreCol);
        satMat.color.copy(ringCol); satMat.opacity = 0.9 * s.opacity;
        ringMats.forEach((m) => { m.color.copy(ringCol); m.opacity = Math.min(1, m.userData.base * s.opacity); });
        sweepMat.color.copy(coreCol);
        handMats.forEach((m) => { m.color.copy(ringCol); m.opacity = 0.7 * s.hand * s.opacity; });
      },
    };
  }

  // ---------- Particle cloud: a living dust cloud ----------
  // Listening: ripples travel through it with the mic. Thinking: it folds in tighter and swirls.
  // Speaking: it pulses with the voice. A task handed to a session: two rings of dust spin round it.
  const CLOUD_VS = `
    attribute float aSeed;
    uniform float uTime, uRipple, uMic, uFold, uVoice, uSize, uPixel, uBreathe;
    varying float vAlpha;
    void main() {
      vec3 p = position;
      float r = length(p); vec3 n = p / max(r, 1e-4);
      float t = uTime;
      // Thinking: pull in and swirl, faster near the middle.
      float ang = uFold * (t * (1.6 - r) * 0.9 + sin(t * 0.7 + r * 5.0) * 0.5);
      float c = cos(ang), s = sin(ang);
      n = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
      r *= mix(1.0, 0.58 + 0.18 * aSeed, uFold);
      // Listening: a wave running outward through the cloud, stronger with the mic.
      float wave = sin(r * 16.0 - t * 5.5 + aSeed * 0.8) * (0.018 + uMic * 0.11) * uRipple;
      // Speaking: breathe out with the voice, each grain a little differently.
      float pulse = uVoice * 0.24 * (0.55 + 0.45 * sin(aSeed * 40.0 + t * 7.0));
      float breathe = 1.0 + sin(t * 1.4) * uBreathe;
      vec3 drift = vec3(sin(t * 0.55 + aSeed * 31.0 + p.y * 3.0), sin(t * 0.47 + aSeed * 17.0 + p.z * 3.0), sin(t * 0.61 + aSeed * 11.0 + p.x * 3.0)) * 0.03;
      vec3 q = n * (r * breathe * (1.0 + pulse) + wave) + drift;
      vec4 mv = modelViewMatrix * vec4(q, 1.0);
      gl_Position = projectionMatrix * mv;
      gl_PointSize = uSize * (0.5 + aSeed) * uPixel / -mv.z;
      vAlpha = (0.3 + 0.7 * aSeed) * (0.6 + 0.4 * sin(t * 1.3 + aSeed * 60.0));
    }`;
  const CLOUD_FS = `
    uniform vec3 uColor; uniform float uOpacity;
    varying float vAlpha;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      float a = smoothstep(0.5, 0.0, d);
      gl_FragColor = vec4(uColor, a * vAlpha * uOpacity);
    }`;
  function buildCloud(scene, tex, pixel) {
    const N = 9000, pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      // Denser toward a soft shell at ~0.72, thinning inward and out.
      const u = Math.random(), v = Math.random(), th = u * Math.PI * 2, ph = Math.acos(2 * v - 1);
      const g = (Math.random() + Math.random() + Math.random()) / 3;
      const r = 0.18 + g * 1.0;
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th); pos[i * 3 + 1] = r * Math.cos(ph); pos[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th);
      seed[i] = Math.random();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const uni = { uTime: { value: 0 }, uRipple: { value: 0 }, uMic: { value: 0 }, uFold: { value: 0 }, uVoice: { value: 0 }, uBreathe: { value: 0 },
      uSize: { value: 0.03 }, uPixel: { value: pixel }, uColor: { value: new THREE.Color() }, uOpacity: { value: 1 } };
    const mat = new THREE.ShaderMaterial({ uniforms: uni, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false });
    const cloud = new THREE.Points(geo, mat); scene.add(cloud);
    const glowMat = new THREE.SpriteMaterial({ map: tex.dot, transparent: true, opacity: 0.25, depthWrite: false });
    const glow = new THREE.Sprite(glowMat); glow.scale.set(2.2, 2.2, 1); scene.add(glow);

    // Two rings of dust for a handed-off task.
    const rings = [], ringMats = [];
    [[1.18, 1.2, 0.2, 0.9], [1.32, -0.9, -0.6, -0.7]].forEach(([r, rx, ry, sp]) => {
      const n = 900, p = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2, j = (Math.random() - 0.5) * 0.05; p[i * 3] = Math.cos(a) * (r + j); p[i * 3 + 1] = Math.sin(a) * (r + j); p[i * 3 + 2] = (Math.random() - 0.5) * 0.04; }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      const m = new THREE.PointsMaterial({ size: 0.02, map: tex.dot, transparent: true, opacity: 0, depthWrite: false }); ringMats.push(m);
      const pts = new THREE.Points(g, m); pts.rotation.set(rx, ry, 0); pts.userData.speed = sp; scene.add(pts); rings.push(pts);
    });
    const white = new THREE.Color(0xffffff), ringCol = new THREE.Color();
    let spinA = 0, booted = 0;
    return {
      colour(accent, light) {
        uni.uColor.value.copy(accent); ringCol.copy(accent); if (!light) ringCol.lerp(white, 0.2);
        const blending = light ? THREE.NormalBlending : THREE.AdditiveBlending;
        [mat, glowMat, ...ringMats].forEach((m) => { m.blending = blending; m.needsUpdate = true; });
        glow.visible = !light; uni.uSize.value = light ? 0.024 : 0.03;
      },
      resize(px) { uni.uPixel.value = px; },
      update(dt, t, s) {
        booted = Math.min(1, booted + dt / 1.6);
        const e = 1 - Math.pow(1 - booted, 3);
        spinA += dt * (0.12 + s.spin * 0.25);
        cloud.rotation.y = spinA; cloud.rotation.x = Math.sin(t * 0.21) * 0.2;
        cloud.scale.setScalar(lerp(2.4, 1, e));
        uni.uTime.value = t; uni.uRipple.value = s.ripple; uni.uMic.value = s.mic; uni.uFold.value = s.fold;
        uni.uVoice.value = s.voice; uni.uBreathe.value = s.breathe; uni.uOpacity.value = s.opacity * e;
        glowMat.color.copy(uni.uColor.value); glowMat.opacity = (0.18 + s.voice * 0.25 + s.fold * 0.1) * s.opacity;
        glow.scale.setScalar(2.0 * (1 - s.fold * 0.25) + s.voice * 0.6);
        rings.forEach((r, i) => { r.rotation.z += dt * r.userData.speed * (0.6 + s.hand * 1.6); ringMats[i].color.copy(ringCol); ringMats[i].opacity = 0.85 * s.hand * s.opacity; r.scale.setScalar(1 + (1 - s.hand) * 0.15); });
      },
    };
  }

  // ---------- Fluid orb: a dark glass sphere with soft ribbons of light swirling inside ----------
  // Four luminous ribbons, blended additively (bright where they cross), drift on smooth noise inside a
  // dark, slightly see-through sphere with a soft outer glow and a thin specular rim. The colours are the
  // accent and three hues near it. Idle: slow drift. Listening: the ribbons swell with the mic. Thinking:
  // faster, drawn in tighter. Speaking: pulses with the voice. A handed-off task: a thin turning ring.
  const FLUID_FS = `
    precision highp float;
    varying vec2 vUv;
    uniform float uTime, uAmp, uTight, uPulse, uHand, uLight, uOpacity;
    uniform vec3 c1, c2, c3, c4;
    // One broad band of light: a sine wave across the orb that pinches to nothing at its sides, with a
    // crisp edge and a glossy brighter rim. Returns its light at q.
    float band(vec2 q, float tilt, float freq, float ph, float amp, float thick) {
      float c = cos(tilt), s = sin(tilt);
      vec2 r = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
      float env = max(0.0, 1.0 - r.x * r.x);                 // pinched at the sides, like a voice wave
      float centre = amp * env * sin(r.x * freq + ph);
      float h = thick * env * env + 0.002;                   // half-thickness
      float d = abs(r.y - centre);
      float aa = fwidth(d) * 1.2;
      float fill = 1.0 - smoothstep(h - aa, h + aa, d);     // a crisp edge
      float gloss = pow(clamp(d / h, 0.0, 1.0), 4.0);        // brighter toward its edge
      float sheen = 0.55 + 0.45 * sin(r.x * 3.0 - ph * 0.5); // light moving along it
      return fill * (0.45 + 0.75 * gloss) * sheen;
    }
    void main() {
      vec2 p = (vUv - 0.5) * 3.2;
      float R = 0.98 * (1.0 + uPulse * 0.06), r = length(p);
      float t = uTime;
      float aaR = fwidth(r) * 1.5;
      vec3 col = vec3(0.0); float a = 0.0;
      // Outer glow: fades to nothing well inside the square it is drawn on.
      float glow = exp(-max(r - R, 0.0) * 5.0) * smoothstep(R * 0.95, R * 1.02, r) * smoothstep(1.58, 1.28, r);
      vec3 glowCol = mix(c1, c2, 0.5 + 0.5 * sin(atan(p.y, p.x) + t * 0.3));
      col = uLight > 0.5 ? mix(glowCol, vec3(1.0), 0.35) : glowCol;
      // No halo on a light page: there it reads as a grey shadow.
      a = uLight > 0.5 ? 0.0 : glow * 0.5 * (0.8 + uPulse * 0.6);
      if (r < R + aaR) {
        vec2 q = p / R;
        float rr = length(q);
        float amp = (0.34 + uAmp * 0.3) * (1.0 - uTight * 0.35) + uPulse * 0.08;
        float thick = (0.26 + uAmp * 0.1 + uPulse * 0.06) * (1.0 - uTight * 0.3);
        vec3 light = vec3(0.0);
        light += c1 * band(q, 0.12 * sin(t * 0.3), 3.2, t * 1.3, amp, thick);
        light += c2 * band(q, -0.25 + 0.1 * sin(t * 0.23 + 1.0), 2.6, -t * 1.05 + 2.1, amp * 1.1, thick * 0.85);
        light += c3 * band(q, 0.3 + 0.1 * sin(t * 0.19 + 2.0), 3.8, t * 0.85 + 4.2, amp * 0.9, thick * 0.75);
        light += c4 * band(q, -0.05, 4.4, -t * 1.4 + 0.7, amp * 0.7, thick * 0.45) * 0.7;
        // Additive: where the bands cross the light turns toward white.
        float sum = light.r + light.g + light.b;
        vec3 lit = 1.0 - exp(-light * 1.8);
        lit = mix(lit, vec3(1.0), smoothstep(1.6, 3.2, sum) * 0.8);
        // Deep black glass, with a faint glow of the accent toward the middle.
        // Never black: a colourful glass, light in the middle, deeper toward the edge, in the theme's hues.
        vec3 glass = mix(c1 * 0.62 + c2 * 0.22, c3 * 0.42 + c1 * 0.12, smoothstep(0.0, 1.0, rr));
        vec3 inside = glass + lit;
        // A thin bright inner edge glow in the colours (no grey stroke) and a small highlight.
        inside += mix(c1, c2, 0.5 + 0.5 * q.y) * smoothstep(0.82, 1.0, rr) * 0.35;
        inside += vec3(1.0) * smoothstep(0.32, 0.0, length(q - vec2(-0.42, 0.52))) * 0.1;
        float edge = 1.0 - smoothstep(R - aaR, R + aaR, r);
        col = mix(col, inside, edge);
        a = mix(a, 0.96, edge);
      }
      gl_FragColor = vec4(col, a * uOpacity);
    }`;
  /** The accent and three hues near it: two either side, and one further off (toward rose or violet). */
  function palette(accent) {
    const hsl = {}; accent.getHSL(hsl);
    const s = Math.max(hsl.s, 0.35), l = Math.min(Math.max(hsl.l, 0.5), 0.62);
    const at = (dh, ds = 0, dl = 0) => new THREE.Color().setHSL(((hsl.h + dh / 360) % 1 + 1) % 1, Math.min(1, s + ds), Math.min(0.75, l + dl));
    const warm = hsl.h < 70 / 360 || hsl.h > 300 / 360;
    return [at(0), at(28, 0, 0.04), at(-28), at(warm ? -60 : 60, -0.05, 0.03)];
  }
  /** Vivid on every theme: the accent's hue, saturated, and its neighbours. */
  function vivid(accent) {
    const hsl = {}; accent.getHSL(hsl);
    const c = new THREE.Color().setHSL(hsl.h, Math.max(0.78, hsl.s), Math.min(0.62, Math.max(0.52, hsl.l)));
    return palette(c);
  }
  // Each state its own colours (hue offsets from the theme's palette) and motion; events flash on top.
  const FLUID_STATE = { idle: { h: 0, s: 0 }, booting: { h: 0, s: -0.2 }, listening: { h: 22, s: 0.1 }, thinking: { h: -18, s: 0.06 }, speaking: { h: 10, s: 0.14 }, error: { h: 0, s: 0, fixed: 0xff3b3b }, muted: { h: 0, s: -0.5 } };
  function buildFluid(scene) {
    const uni = { uTime: { value: 0 }, uAmp: { value: 0 }, uTight: { value: 0 }, uPulse: { value: 0 }, uHand: { value: 0 }, uLight: { value: 0 }, uOpacity: { value: 1 },
      c1: { value: new THREE.Color() }, c2: { value: new THREE.Color() }, c3: { value: new THREE.Color() }, c4: { value: new THREE.Color() } };
    const mat = new THREE.ShaderMaterial({ uniforms: uni, transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: FLUID_FS });
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), mat));
    let t = 0, booted = 0, base = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()];
    const cur = [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()], want = new THREE.Color(), hsl = {};
    const flash = { col: new THREE.Color(), life: 0 };
    let first = true;
    return {
      fps: 60,
      dpr: 2,
      camZ: 4.3,     // bigger in its box
      colour(accent, light) {
        base = vivid(accent);
        if (first) { base.forEach((c, i) => cur[i].copy(c)); first = false; }
        uni.uLight.value = light ? 1 : 0;
      },
      event(kind) { const c = EVENT_COL[kind]; if (c) { flash.col.setHex(c); flash.life = 1; } },
      update(dt, time, s) {
        // The state's palette, flowing a little within it, blended toward smoothly; an event flashes on top.
        const st = FLUID_STATE[s.stateName] || FLUID_STATE.idle, k = 1 - Math.pow(0.03, dt);
        const flow = Math.sin(time * 0.21) * 14 + Math.sin(time * 0.083 + 1.3) * 10;
        if (flash.life > 0) flash.life = Math.max(0, flash.life - dt * 0.8);
        base.forEach((c, i) => {
          if (st.fixed) want.setHex(st.fixed).offsetHSL(i * 0.03 - 0.03, 0, i === 3 ? 0.08 : 0);
          else { c.getHSL(hsl); want.setHSL((((hsl.h + (st.h + flow + (s.stateName === 'listening' ? s.mic * 25 : 0)) / 360) % 1) + 1) % 1, Math.min(1, Math.max(0.1, hsl.s + st.s + s.voice * 0.1)), Math.min(0.7, hsl.l + s.voice * 0.06)); }
          if (flash.life > 0) want.lerp(flash.col, flash.life * flash.life * (i === 1 || i === 3 ? 0.9 : 0.6));
          cur[i].lerp(want, k);
        });
        uni.c1.value.copy(cur[0]); uni.c2.value.copy(cur[1]); uni.c3.value.copy(cur[2]); uni.c4.value.copy(cur[3]);
        booted = Math.min(1, booted + dt / 1.2);
        // Idle drifts slowly; thinking swirls fast.
        t += dt * (0.35 + s.fold * 1.3 + s.mic * 0.6 + s.voice * 0.4) * s.motion;
        uni.uTime.value = t;
        uni.uAmp.value = s.mic * 0.9 * s.motion;
        uni.uTight.value = s.fold;
        uni.uPulse.value = s.voice * s.motion + Math.sin(time * 1.6) * s.breathe * s.motion;
        uni.uHand.value = s.hand;
        uni.uOpacity.value = Math.min(1, s.opacity + 0.15) * (1 - Math.pow(1 - booted, 3));
      },
    };
  }

  // ---------- Ring styles drawn in 2D (Glowing core, Jarvis core) ----------
  // Drawn with Canvas 2D at the canvas's own pixel size (so crisp on Retina), shown on a full-view quad.
  // Units follow the design's 400 x 400 box, centred.
  function build2d(scene, draw) {
    const c2 = document.createElement('canvas'); c2.width = c2.height = 2;
    const g = c2.getContext('2d');
    const tex = new THREE.CanvasTexture(c2);
    tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false });
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
    let col = '#d97757', light = false, t = 0, booted = 0;
    const st = { spin1: 0, spin2: 0 };
    return {
      camera: cam, fps: 60, dpr: 2,
      colour(accent, isLight) { col = '#' + accent.getHexString(); light = isLight; },
      size(w, h) { if (c2.width !== w || c2.height !== h) { c2.width = w; c2.height = h; tex.dispose(); } },
      update(dt, time, s) {
        booted = Math.min(1, booted + dt / 1.2); t += dt;
        const speed = (0.25 + s.spin * 0.8 + s.mic * 0.8) * s.motion;
        st.spin1 += dt * speed * (s.fold > 0.5 ? 2.2 : 1);
        st.spin2 -= dt * speed * 0.7 * (s.fold > 0.5 ? 2.6 : 1);
        const W = c2.width, H = c2.height, S = Math.min(W, H) / 400 * 0.92;
        g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H);
        g.setTransform(S, 0, 0, S, W / 2, H / 2);
        g.globalAlpha = (1 - Math.pow(1 - booted, 3)) * Math.min(1, s.opacity + 0.1);
        draw(g, { col, light, t, time, s, st });
        tex.needsUpdate = true;
      },
    };
  }
  function ring(g, r, width, colour, alpha = 1, dash = null, rot = 0, glow = 0) {
    g.save(); g.rotate(rot); g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2);
    g.lineWidth = width; g.strokeStyle = colour; g.globalAlpha *= alpha;
    if (dash) g.setLineDash(dash);
    if (glow) { g.shadowColor = colour; g.shadowBlur = glow; }
    g.stroke(); g.restore();
  }
  const mixHex = (hex, to, k) => { const c = new THREE.Color(hex).lerp(new THREE.Color(to), k); return '#' + c.getHexString(); };
  // Glowing core: a thick glowing ring, a segmented inner ring of small blocks, a wire globe in the middle,
  // dashed rings turning, and a pulse that leaves the ring as Jarvis hears or speaks.
  function drawGlow(g, { col, light, t, s, st }) {
    const warm = mixHex(col, light ? '#000000' : '#ffffff', 0.35), glow = light ? 8 : 26 + s.voice * 30;
    ring(g, 190, 6, col, 0.55, [2, 5], st.spin2 * 0.3);
    const level = Math.max(s.mic, s.voice);
    if (level > 0.05 || s.fold > 0.5) {   // pulse out from the ring
      const k = (t * (0.8 + level)) % 1;
      ring(g, 150 * (1 + k * 0.6), 3, col, (1 - k) * 0.8 * Math.max(level * 1.4, s.fold * 0.5));
    }
    ring(g, 150 * (1 + s.voice * 0.05), 26, col, 0.9, null, 0, glow);
    ring(g, 150, 3, light ? '#ffffff' : mixHex(col, '#ffffff', 0.6), 0.6);
    ring(g, 128, 1.5, col, 0.8);
    ring(g, 172, 4, col, 0.8, [60, 24, 14, 24, 120, 40], st.spin1);
    ring(g, 108, 5, warm, 0.75, [18, 8], st.spin1 * 1.3);
    if (s.hand > 0.05) ring(g, 210, 2, col, s.hand * 0.8, [40, 30], st.spin1 * 2.5);
    // The wire globe, turning the other way.
    g.save(); g.rotate(st.spin2); g.strokeStyle = col; g.lineWidth = 1.2; g.globalAlpha *= 0.85;
    g.beginPath(); g.arc(0, 0, 66, 0, Math.PI * 2); g.stroke();
    const pts = [[0, -66], [38, -25], [24, 36], [-24, 36], [-38, -25]];
    g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath();
    pts.forEach(([x, y]) => { g.moveTo(0, 0); g.lineTo(x, y); });
    g.stroke(); g.restore();
    g.save(); g.fillStyle = col; g.shadowColor = col; g.shadowBlur = light ? 6 : 18; g.globalAlpha *= 0.85 + s.voice * 0.15;
    g.beginPath(); g.arc(0, 0, 6 + s.voice * 8, 0, Math.PI * 2); g.fill(); g.restore();
  }
  // Jarvis core: concentric segmented rings turning opposite ways at different speeds, tick rings, a bright
  // core with the name, thin data labels at the corners.
  function drawCore(g, { col, light, t, time, s, st }) {
    const ink = light ? '#ffffff' : '#05070a';
    ring(g, 196, 1, col, 0.6);
    ring(g, 186, 8, col, 0.7, [1.5, 6], st.spin2 * 0.2);
    ring(g, 150, 1, col, 0.6);
    ring(g, 98, 1, col, 0.6);
    ring(g, 168, 10, col, 0.85, [70, 18, 22, 18, 140, 30, 40, 18, 160, 40], st.spin1);
    ring(g, 124, 3, col, 0.55, [4, 4], st.spin1);
    ring(g, 138, 2, col, 0.7, [120, 50, 60, 80, 200, 30], st.spin2 * 1.4);
    ring(g, 110, 14, col, 0.35, [26, 10], st.spin2 * 1.4);
    ring(g, 86, 2, col, 0.9, [40, 14, 8, 14], st.spin1 * 1.8);
    if (s.hand > 0.05) ring(g, 208, 3, col, s.hand * 0.9, [30, 50], st.spin1 * 3);
    // The core: bright, swelling with the voice and the mic.
    const r = 74 * (1 + s.voice * 0.08 + s.mic * 0.05) * (1 - s.fold * 0.04);
    g.save(); g.fillStyle = col; g.shadowColor = col; g.shadowBlur = light ? 10 : 40 + s.voice * 40;
    g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill(); g.restore();
    g.save(); g.fillStyle = ink; g.globalAlpha *= 0.9; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.font = '600 17px ui-monospace, "SF Mono", Menlo, monospace'; g.fillText('J A R V I S', 0, 0); g.restore();
    // Thin data labels at the corners.
    const word = s.fold > 0.5 ? 'PROCESSING' : s.voice > 0.05 ? 'RESPONDING' : s.mic > 0.02 || s.ripple > 0.5 ? 'LISTENING' : 'STANDBY';
    g.save(); g.fillStyle = col; g.globalAlpha *= 0.75; g.font = '500 9px ui-monospace, "SF Mono", Menlo, monospace';
    g.textAlign = 'left'; g.fillText(`CORE ${word}`, -196, -186); g.fillText(`SYNC ${(97 + Math.sin(time * 0.7) * 2).toFixed(1)}%`, -196, 194);
    g.textAlign = 'right'; g.fillText(new Date().toTimeString().slice(0, 8), 196, -186); g.fillText(`LINK ${s.hand > 0.5 ? 'ACTIVE' : 'IDLE'}`, 196, 194);
    g.restore();
  }

  const BUILDERS = { original: buildOriginal, cloud: buildCloud, fluid: buildFluid, glow: (sc) => build2d(sc, drawGlow), core: (sc) => build2d(sc, drawCore) };

  window.LiveOrb = function LiveOrb(canvas, { fps = 30 } = {}) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: false });
    const pixel = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(pixel); renderer.setClearColor(0x000000, 0);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100); camera.position.set(0, 0, 6);
    const tex = { dot: dotTexture(), halo: ringTexture(0.80, 0.05), halo2: ringTexture(0.95, 0.025) };
    const accent = new THREE.Color('#d97757');
    let scene = null, style = null, styleId = '', light = false, state = 'booting', mic = 0, voice = 0, handoff = false, stopped = false;
    const cur = { ...MOTION.booting, mic: 0, voice: 0, hand: 0, motion: 1 };
    const still = matchMedia('(prefers-reduced-motion: reduce)');

    function setDpr(max) { renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, max)); }
    function build(id) {
      if (!BUILDERS[id]) id = 'original';
      if (scene) scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      scene = new THREE.Scene(); styleId = id;
      style = BUILDERS[id](scene, tex, pointScale());
      style.colour(accent, light);
      if (style.tint) style.tint(stateTintWanted);
      camera.position.z = style.camZ || 6;
      // Crisp on Retina where it shows (the fluid orb); 1.5x is plenty for the glow of the others.
      setDpr(style.dpr || 1.5); resize();
    }
    // Pixels per world unit at distance 1, for shader point sizes.
    const pointScale = () => (canvas.clientHeight || 400) * pixel * Math.min(1, camera.aspect) / 2 / Math.tan((camera.fov * Math.PI) / 360);
    function resize() {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false); camera.aspect = w / h;
      // Keep the whole orb in view in a narrow box.
      camera.zoom = Math.min(1, camera.aspect); camera.updateProjectionMatrix();
      if (style && style.resize) style.resize(pointScale());
      if (style && style.size) { const v = renderer.getDrawingBufferSize(new THREE.Vector2()); style.size(v.x, v.y); }
    }
    const ro = new ResizeObserver(resize); ro.observe(canvas);

    let last = performance.now(), t = 0, stateTintWanted = false;
    function frame(now) {
      if (stopped) return;
      requestAnimationFrame(frame);
      if (document.hidden) { last = now; return; }
      const calm = state === 'idle' || state === 'muted';
      const rate = style.fps || fps;
      if (now - last < 1000 / (calm ? Math.min(rate, still.matches ? 10 : 30) : rate) - 2) return;
      cur.motion = still.matches ? 0.15 : 1;
      const dt = Math.min(0.05, (now - last) / 1000); last = now; t += dt;
      const tg = MOTION[state] || MOTION.idle, k = 1 - Math.pow(0.001, dt);
      for (const key of Object.keys(tg)) cur[key] = lerp(cur[key], tg[key], k);
      if (state === 'listening') { cur.ringScale += mic * 0.12 * k; cur.jitter += mic * 0.05 * k; }
      cur.mic = lerp(cur.mic, state === 'listening' ? mic : 0, k);
      cur.voice = lerp(cur.voice, state === 'speaking' ? voice : 0, Math.min(1, k * 2));
      cur.hand = lerp(cur.hand, handoff ? 1 : 0, k * 0.6);
      mic *= 0.92; voice *= 0.9;
      cur.stateName = state;
      style.update(dt, t, cur);
      renderer.render(scene, style.camera || camera);
    }
    build('original'); resize(); requestAnimationFrame(frame);

    return {
      styles: STYLES,
      setStyle(id) { if (id !== styleId) build(id); },
      setAccent(hex) { accent.set(hex); style.colour(accent, light); },
      setLight(on) { light = !!on; style.colour(accent, light); },
      setState(s) { state = MOTION[s] ? s : 'idle'; },
      /** The original reactor takes its state's colour (cyan, green, amber, red) instead of the accent. */
      setStateTint(on) { stateTintWanted = !!on; if (style.tint) style.tint(stateTintWanted); },
      /** Something happened: 'task' (started), 'done', 'message', 'notify', 'error'. A short colour flash. */
      event(kind) { if (style.event) style.event(kind); },
      mic(l) { mic = Math.max(mic, Math.min(1, +l || 0)); },
      voice(l) { voice = Math.max(voice * 0.5, Math.min(1, +l || 0)); },
      handoff(on) { handoff = !!on; },
      dispose() { stopped = true; ro.disconnect(); renderer.dispose(); },
    };
  };
})();
