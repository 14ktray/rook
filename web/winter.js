// Christmas: snow with depth, drifts that build up in the empty space beside the page, and Santa flying past.
const Winter = (() => {
  const SANTA_EVERY = 5 * 60000, SANTA_FIRST = 20000, STEP = 4;
  const rnd = (a, b) => a + Math.random() * (b - a), T = Math.PI * 2;
  let raf = 0, back = null, front = null, off = [], pile = null, santaAt = performance.now() + SANTA_FIRST, santa = null, cost = 0;

  // ------------------------------ pictures drawn once, then reused
  const canvas = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d")); return c; };
  const soft = core => canvas(64, 64, g => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(core, "rgba(246,250,255,.82)"); r.addColorStop(core + (1 - core) * .45, "rgba(222,234,255,.22)"); r.addColorStop(1, "rgba(215,230,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
  // Six identical arms, like a real crystal; four different growths.
  const ARMS = [[[-20, 12], [-31, 14], [-41, 8]], [[-24, 18], [-38, 10]], [[-14, 9], [-25, 9], [-36, 12]], [[-17, 12], [-29, 20]]];
  const crystal = arms => canvas(128, 128, g => {
    g.translate(64, 64); g.strokeStyle = "#f4f9ff"; g.lineCap = g.lineJoin = "round"; g.shadowColor = "rgba(190,218,255,.9)"; g.shadowBlur = 8;
    for (let k = 0; k < 6; k++) {
      g.save(); g.rotate(k * T / 6);
      g.lineWidth = 4.4; g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -50); g.stroke();
      g.lineWidth = 3.4; g.beginPath();
      for (const [y, l] of arms) { g.moveTo(-l * .82, y - l * .6); g.lineTo(0, y); g.lineTo(l * .82, y - l * .6); }
      g.stroke(); g.restore();
    }
  });
  let art = null;
  const sprites = () => art ||= { mist: soft(.05), flake: soft(.3), blur: soft(.12), crystals: ARMS.map(crystal) };

  // ------------------------------ Santa, his sleigh and the reindeer (drawn facing right)
  function line(g, pts, w, col) { g.strokeStyle = col; g.lineWidth = w; g.lineCap = g.lineJoin = "round"; g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.stroke(); }
  function blob(g, fill, d) { g.fillStyle = fill; g.fill(new Path2D(d)); }
  function oval(g, fill, x, y, rx, ry, a = 0) { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, a, 0, T); g.fill(); }
  const grad = (g, y0, y1, a, b) => { const r = g.createLinearGradient(0, y0, 0, y1); r.addColorStop(0, a); r.addColorStop(1, b); return r; };

  function deer(g, phase, nose) {
    const leg = (x, p, hind, dark) => {
      const s = Math.sin(p), lift = Math.max(0, Math.cos(p)), kx = x + s * 9 + (hind ? -2 : 3), ky = 17 - lift * 4;
      line(g, [[x, 4], [kx, ky]], 5.4, dark ? "#5b3620" : "#80502e");
      const hx = kx + s * 7 - (hind ? -1 : 1) * lift * 8, hy = ky + 13 - lift * 5;
      line(g, [[kx, ky], [hx, hy]], 3.3, dark ? "#53301c" : "#744626");
      oval(g, "#2a1a12", hx + 1, hy + 1, 3, 2);
    };
    const antler = (dx, col) => {
      line(g, [[23 + dx, -38], [19 + dx, -48], [22 + dx, -58]], 2.3, col);
      line(g, [[19 + dx, -48], [11 + dx, -53], [10 + dx, -58]], 2, col);
      line(g, [[20 + dx, -51], [28 + dx, -56]], 2, col);
    };
    leg(-15, phase + .5, true, true); leg(13, phase + 3.2, false, true);
    blob(g, "#7a4b2b", "M-22 -5 q-9 -5 -8 -10 q8 1 11 7z"); oval(g, "#f1e3cd", -27, -11, 3.4, 2.4, .6);
    blob(g, grad(g, -14, 14, "#a66e42", "#75472a"), "M-25 -3 C-24 -14 -8 -12 4 -12 C10 -12 14 -22 21 -32 L32 -27 C29 -17 28 -6 22 3 C18 11 4 9 -6 9 C-18 13 -26 8 -25 -3Z");
    blob(g, "rgba(241,227,205,.7)", "M25 -19 C27 -12 24 -2 18 4 C20 -5 21 -13 25 -19Z");
    leg(-18, phase, true, false); leg(16, phase + 2.6, false, false);
    antler(5, "#b48a52");
    blob(g, grad(g, -42, -24, "#b27849", "#85532f"), "M19 -33 C18 -42 28 -42 33 -38 L44 -32 C48 -29 46 -24 41 -24 L31 -24 C24 -22 20 -26 19 -33Z");
    blob(g, "#8f5a34", "M21 -37 L11 -41 C11 -35 16 -32 21 -33Z");
    antler(0, "#dcb67c");
    oval(g, "#1a0f0a", 32, -34, 1.7, 2); oval(g, "#fff", 32.6, -34.7, .6, .6);
    if (nose) {
      g.save(); g.globalCompositeOperation = "lighter";
      const r = g.createRadialGradient(46, -29, 0, 46, -29, 17); r.addColorStop(0, "rgba(255,70,60,.75)"); r.addColorStop(1, "rgba(255,40,40,0)");
      g.fillStyle = r; g.globalAlpha = .65 + Math.sin(phase * .7) * .2; g.fillRect(18, -58, 58, 58); g.restore();
      oval(g, "#ff3b30", 45.5, -29, 4, 3.7); oval(g, "#ffd0cb", 46.5, -30.4, 1.2, 1);
    } else oval(g, "#24140d", 45, -29, 2.9, 2.5);
    line(g, [[18, -25], [29, -15]], 4.4, "#d2232f"); oval(g, "#ffd25a", 27, -14, 3, 3);
    line(g, [[0, -11], [2, 8]], 4, "#c81f2b"); line(g, [[0, -10], [2, 7]], 1, "#ffd25a");
  }

  function sleigh(g, t) {
    // the sack and presents
    g.save(); g.translate(-62, -58); g.rotate(-.25); g.fillStyle = "#2f9e57"; g.fillRect(-9, -22, 19, 22); g.fillStyle = "#ffd76a"; g.fillRect(-2, -22, 4.5, 22); g.restore();
    g.save(); g.translate(-32, -64); g.rotate(.2); g.fillStyle = "#3478d8"; g.fillRect(-8, -20, 17, 20); g.fillStyle = "#fff"; g.fillRect(-1, -20, 4, 20); g.restore();
    blob(g, grad(g, -78, -25, "#a87545", "#5f3c20"), "M-66 -28 C-80 -54 -66 -76 -47 -72 C-30 -82 -14 -60 -18 -28Z");
    line(g, [[-58, -71], [-38, -73]], 4, "#e2b64f");
    // Santa, waving
    g.save(); g.translate(-3, -52); g.rotate(2.5 + Math.sin(t * 5) * .22); line(g, [[0, 0], [0, 23]], 11, "#c01a26"); line(g, [[-4, 25], [4, 25]], 6, "#fff"); oval(g, "#22382e", 0, 33, 6.2, 6.8); g.restore();
    blob(g, grad(g, -66, -18, "#ee3a3f", "#a5101d"), "M-12 -18 C-18 -50 -6 -66 9 -64 C25 -62 31 -42 29 -18Z");
    line(g, [[-11, -29], [29, -29]], 5.5, "#24160f"); g.fillStyle = "#ffcf4d"; g.fillRect(7, -33, 8, 8);
    oval(g, "#f3bd98", 14, -73, 12, 12);
    blob(g, "#fff", "M1 -75 C-2 -55 10 -45 20 -47 C31 -50 31 -63 27 -69 C20 -64 12 -64 8 -70 L6 -80 L0 -80Z");
    blob(g, "#dfe8f4", "M6 -62 C9 -52 17 -48 24 -51 C17 -53 11 -57 10 -64Z");
    blob(g, "#fff", "M13 -69 C18 -73 22 -71 24 -69 C29 -72 31 -67 28 -65 C22 -63 16 -64 13 -69Z");
    oval(g, "#eaa07e", 26, -72.5, 3.6, 3); oval(g, "#1c120e", 20, -76, 1.5, 1.9);
    const flop = Math.sin(t * 4) * 3;
    blob(g, grad(g, -108, -80, "#f2444a", "#b81522"), `M0 -81 C0 -92 -8 -92 -15 -88 C-18 -86 -22 -84 -25 ${-84 + flop} C-24 -98 -8 -108 4 -106 C18 -104 26 -94 27 -81Z`);
    line(g, [[0, -81], [26, -81]], 7.5, "#fff"); oval(g, "#fff", -25, -83 + flop, 5.4, 5.4);
    line(g, [[20, -50], [36, -41]], 10.5, "#d8212c"); line(g, [[37, -44], [35, -37]], 5.5, "#fff"); oval(g, "#22382e", 43, -38, 6, 5.4);
    // the sleigh
    const body = new Path2D("M-88 -48 C-95 -58 -84 -65 -77 -56 C-68 -40 -50 -32 -28 -31 L34 -30 C48 -30 54 -40 56 -52 C58 -64 74 -64 75 -52 C76 -44 66 -44 65 -51 C64 -24 50 4 22 6 L-46 6 C-72 5 -82 -22 -88 -48Z");
    g.fillStyle = grad(g, -60, 8, "#e0313b", "#780914"); g.fill(body);
    blob(g, "rgba(255,255,255,.13)", "M-78 -44 C-66 -30 -44 -26 -20 -26 L36 -25 C30 -18 -40 -14 -62 -22 C-72 -28 -76 -36 -78 -44Z");
    g.strokeStyle = "#f5c85b"; g.lineWidth = 2.6; g.stroke(body);
    g.strokeStyle = "rgba(255,214,120,.85)"; g.lineWidth = 1.8; g.stroke(new Path2D("M-66 -20 C-52 -8 -30 -20 -18 -10 C-4 0 8 -20 24 -12 C34 -8 44 -14 50 -24 M-40 -4 C-20 -10 4 2 26 -3"));
    line(g, [[-44, 6], [-48, 18]], 3, "#e5b64a"); line(g, [[20, 6], [24, 18]], 3, "#e5b64a");
    g.strokeStyle = "#f5c85b"; g.lineWidth = 4; g.stroke(new Path2D("M-80 13 C-74 19 -66 19 -58 19 L44 19 C66 19 82 8 80 -6 C78 -16 66 -13 69 -5"));
  }

  const LEN = 620, XS = [165, 260, 355, 450];
  /** The whole team, with the sleigh at 0,0. */
  function team(g, t) {
    const hop = i => Math.sin(t * 5 - i * 1.1) * 4 - i * 1.5;
    for (const far of [1, 0]) XS.forEach((x, i) => { g.save(); g.translate(x + far * 13, hop(i + far * .4) - far * 11); deer(g, t * 8 - i * 1.3 + far * 1.5, i === 3 && !far); g.restore(); });
    sleigh(g, t);
    g.strokeStyle = "#e0ad4b"; g.lineWidth = 1.7; g.beginPath(); g.moveTo(47, -38);
    XS.forEach((x, i) => g.quadraticCurveTo(x - 48, hop(i) + 3, x + 22, hop(i) - 18)); g.stroke();
    line(g, [[72, -8], ...XS.map((x, i) => [x - 1, hop(i) + 3])], 2, "rgba(120,60,28,.9)");
  }
  const fly = (W, H) => { santa = { p: 0, dir: Math.random() < .5 ? 1 : -1, scale: Math.max(.42, Math.min(.85, W / 2100)), y: H * rnd(.26, .38), t: rnd(0, 6), dust: [], next: 0 }; };
  function flySanta(f, dt, W, H) {
    const v = santa, len = LEN * v.scale, span = W + len * 1.8;
    v.p += dt * Math.max(70, span / 17); v.t += dt;
    const along = v.p / span, x = v.dir > 0 ? v.p - len * 1.1 : W + len * 1.1 - v.p;
    const y = v.y + Math.sin(along * 5.2) * 34 - along * H * .08 + Math.sin(v.t * 1.4) * 5;
    // a trail of gold dust
    for (v.next -= dt; v.next <= 0; v.next += .022) v.dust.push({ x: x - v.dir * rnd(20, 80) * v.scale, y: y + rnd(-18, 24) * v.scale, vx: -v.dir * rnd(4, 26), vy: rnd(-6, 20), life: 1, d: rnd(.35, .75), r: rnd(1.6, 4.4), gold: Math.random() < .7 });
    f.globalCompositeOperation = "lighter";
    for (let k = v.dust.length - 1; k >= 0; k--) {
      const q = v.dust[k]; q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt * q.d;
      if (q.life <= 0) { v.dust.splice(k, 1); continue; }
      const r = q.r * q.life * 1.9;
      f.globalAlpha = q.life * (.45 + .4 * Math.sin(q.life * 34 + q.r * 9)); f.fillStyle = q.gold ? "#ffd27a" : "#dcebff";
      f.beginPath(); f.moveTo(q.x, q.y - r); f.quadraticCurveTo(q.x, q.y, q.x + r, q.y); f.quadraticCurveTo(q.x, q.y, q.x, q.y + r); f.quadraticCurveTo(q.x, q.y, q.x - r, q.y); f.quadraticCurveTo(q.x, q.y, q.x, q.y - r); f.fill();
    }
    f.globalCompositeOperation = "source-over"; f.globalAlpha = 1;
    f.save(); f.translate(x, y); f.scale(v.dir * v.scale, v.scale); f.rotate(Math.cos(along * 5.2) * .05 - .035);
    // a warm halo, so the team reads on any page
    f.save(); f.translate(200, -20); f.scale(1, .3);
    const h = f.createRadialGradient(0, 0, 0, 0, 0, 400); h.addColorStop(0, "rgba(255,205,130,.2)"); h.addColorStop(1, "rgba(255,205,130,0)");
    f.fillStyle = h; f.fillRect(-400, -400, 800, 800); f.restore();
    team(f, v.t); f.restore();
    if (v.p > span && !v.dust.some(q => q.x > -10 && q.x < W + 10)) santa = null;
  }

  // ------------------------------ everything together
  function stop() {
    cancelAnimationFrame(raf); off.forEach(f => f()); off = [];
    back?.remove(); front?.remove(); back = front = santa = null;
    document.body.classList.remove("snow-hover");
  }
  function start() {
    stop();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const A = sprites(), mk = id => { const c = document.createElement("canvas"); c.id = id; document.body.append(c); return c; };
    back = mk("snowBack"); front = mk("seasonFx");
    const b = back.getContext("2d"), f = front.getContext("2d");
    let W = 0, H = 0, R = 1;
    const size = () => {
      W = innerWidth; H = innerHeight; R = Math.min(devicePixelRatio || 1, 1.5);
      for (const c of [back, front]) { c.width = W * R; c.height = H * R; c.getContext("2d").setTransform(R, 0, 0, R, 0, 0); }
      const n = Math.ceil(W / STEP) + 2; if (pile?.length !== n) pile = new Float32Array(n);
    };
    size(); addEventListener("resize", size); off.push(() => removeEventListener("resize", size));

    // z: 0 is far away (small, dim, slow), 1 is right by the glass (large, out of focus, quick).
    const spawn = (kind, first) => {
      const p = { kind, x: rnd(-80, W + 80), y: first ? rnd(-20, H) : rnd(-90, -20), a: rnd(0, T), w: rnd(.3, .8), spin: rnd(-.5, .5), tw: rnd(.5, 1.3) };
      return Object.assign(p, kind === 0 ? { z: rnd(.08, .3), r: rnd(2, 4), o: rnd(.14, .36), img: A.mist }
        : kind === 1 ? { z: rnd(.3, .6), r: rnd(3.5, 7), o: rnd(.3, .58), img: A.flake }
        : kind === 2 ? { z: rnd(.4, .7), r: rnd(9, 16), o: rnd(.4, .72), img: A.crystals[Math.floor(rnd(0, 4))], flip: rnd(.4, .9) }
        : { z: rnd(.8, 1.1), r: rnd(16, 40), o: rnd(.05, .13), img: A.blur });
    };
    const many = Math.min(1.35, W * H / (1440 * 880)), parts = [];
    [150, 64, 10, 8].forEach((n, k) => { for (let i = 0; i < Math.round(n * many); i++) parts.push(spawn(k, true)); });

    // Drifts only form in the empty space beside the page; click or drag through one to sweep it away.
    let gut = [], gutAt = -1e9;
    const puffs = [];
    const gutters = () => {
      let l = Infinity, r = -Infinity;
      for (const el of [...(document.querySelector("#page")?.children || [])].slice(0, 30)) { const q = el.getBoundingClientRect(); if (q.width > 40 && q.height > 0) { l = Math.min(l, q.left); r = Math.max(r, q.right); } }
      const out = [];
      if (!isFinite(l)) return out;
      if (l > 50) out.push([0, l - 12]);
      if (W - r > 50) out.push([r + 12, W - 12]);
      return out;
    };
    // A narrow gap holds a low mound, a wide one a proper drift.
    const room = x => { const z = gut.find(([p, q]) => x >= p && x <= q); return z ? Math.min(H * .16, (z[1] - z[0]) * .55) : 0; };
    const inGut = x => gut.some(([p, q]) => x >= p && x <= q);
    const mouse = e => {
      const col = Math.floor(e.clientX / STEP), h = pile[col] || 0, over = inGut(e.clientX) && h > 6 && e.clientY >= H - h - 10;
      document.body.classList.toggle("snow-hover", over);
      if (!over || !(e.type === "mousedown" || e.buttons & 1)) return;
      for (let k = col - 14; k <= col + 14; k++) if (k >= 0 && k < pile.length) pile[k] = Math.max(0, pile[k] - 30 * (1 - Math.abs(k - col) / 15));
      for (let n = 0; n < 9; n++) puffs.push({ x: e.clientX + rnd(-24, 24), y: e.clientY + rnd(-4, 8), vx: rnd(-150, 150), vy: rnd(-270, -90), life: 1, r: rnd(4, 11) });
    };
    for (const n of ["mousemove", "mousedown"]) { addEventListener(n, mouse, { passive: true }); off.push(() => removeEventListener(n, mouse)); }

    let last = 0;
    const frame = t => {
      raf = requestAnimationFrame(frame);
      if (document.hidden || t - last < 21) return;
      const began = performance.now(), dt = Math.min(.05, (t - last) / 1000), s = t / 1000; last = t;
      b.clearRect(0, 0, W, H); f.clearRect(0, 0, W, H);
      if (t - gutAt > 800) { gut = gutters(); gutAt = t; }
      // A slow breeze that swells and dies away, with the odd gust.
      const gust = Math.max(0, Math.sin(s * .13) * Math.sin(s * .041 + 1)), wind = 16 * Math.sin(s * .11) + 9 * Math.sin(s * .37 + 2) + 46 * gust * gust;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.a += dt * p.tw;
        p.y += dt * (14 + p.z * 62) * (1 + .12 * Math.sin(p.a * 1.7));
        p.x += dt * (wind * (.25 + p.z) + Math.sin(p.a) * 20 * p.w);
        if (p.kind === 1 && inGut(p.x)) {
          const c = Math.floor(p.x / STEP);
          if (c > 0 && c < pile.length - 1 && p.y >= H - pile[c]) {
            if (pile[c] < room(p.x)) { pile[c] += 2.6; pile[c - 1] += 1.4; pile[c + 1] += 1.4; }
            parts[i] = spawn(1, false);
            continue;
          }
        }
        if (p.y > H + p.r * 2 || p.x < -140 || p.x > W + 140) { parts[i] = spawn(p.kind, false); continue; }
        // Only the few nearest fall in front of the page; the rest fall behind it.
        const g = p.kind >= 2 ? f : b;
        g.globalAlpha = p.o * (p.kind === 2 ? .75 + .25 * Math.sin(p.a * 2.3) : 1);
        if (p.kind !== 2) { g.drawImage(p.img, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); continue; }
        // Crystals turn and tip as they fall.
        const tilt = p.flip + (1 - p.flip) * Math.abs(Math.cos(p.a * .9)), c = Math.cos(p.a * p.spin), n = Math.sin(p.a * p.spin);
        g.setTransform(c * R, n * R, -n * tilt * R, c * tilt * R, p.x * R, p.y * R);
        g.drawImage(p.img, -p.r, -p.r, p.r * 2, p.r * 2);
        g.setTransform(R, 0, 0, R, 0, 0);
      }
      for (let k = 1; k < pile.length - 1; k++) { pile[k] += ((pile[k - 1] + pile[k + 1]) / 2 - pile[k]) * .09; const top = room(k * STEP); if (pile[k] > top) pile[k] += (top - pile[k]) * .1; }
      f.globalAlpha = 1;
      for (const [p, q] of gut) {
        const c0 = Math.floor(p / STEP), c1 = Math.min(pile.length - 1, Math.ceil(q / STEP)), top = [], tw = Math.max(8, Math.min(40, (q - p) / 4));
        let hi = 0;
        for (let k = c0; k <= c1; k++) {
          const x = k * STEP, h = pile[k] * Math.max(0, Math.min(1, p > 0 ? (x - p) / tw : 1, q < W - 20 ? (q - x) / tw : 1)) ** .6;
          hi = Math.max(hi, h); top.push([x, H - h]);
        }
        if (hi < 1) continue;
        const gr = f.createLinearGradient(0, H - hi, 0, H); gr.addColorStop(0, "rgba(250,253,255,.97)"); gr.addColorStop(.45, "rgba(214,228,248,.95)"); gr.addColorStop(1, "rgba(150,178,218,.92)");
        f.beginPath(); f.moveTo(c0 * STEP, H); top.forEach(v => f.lineTo(v[0], v[1])); f.lineTo(c1 * STEP, H); f.closePath(); f.fillStyle = gr; f.fill();
        f.beginPath(); top.forEach((v, i) => i ? f.lineTo(v[0], v[1]) : f.moveTo(v[0], v[1]));
        f.strokeStyle = "rgba(205,226,255,.2)"; f.lineWidth = 8; f.stroke(); f.strokeStyle = "rgba(255,255,255,.8)"; f.lineWidth = 1.2; f.stroke();
      }
      for (let k = puffs.length - 1; k >= 0; k--) {
        const q = puffs[k]; q.x += q.vx * dt; q.y += q.vy * dt; q.vy += 480 * dt; q.life -= dt;
        if (q.life <= 0) { puffs.splice(k, 1); continue; }
        f.globalAlpha = q.life; f.drawImage(A.flake, q.x - q.r, q.y - q.r, q.r * 2, q.r * 2);
      }
      if (!santa && t >= santaAt) { santaAt = t + SANTA_EVERY; fly(W, H); }
      if (santa) flySanta(f, dt, W, H);
      f.globalAlpha = 1;
      cost = cost * .95 + (performance.now() - began) * .05;
    };
    raf = requestAnimationFrame(frame);
  }
  return {
    start, stop, seed: () => pile?.forEach((_, k) => { pile[k] = 60 + Math.sin(k / 9) * 18; }),
    // For tests: send Santa now, and see how things are going.
    santa: dir => { santa = null; fly(innerWidth, innerHeight); if (dir) santa.dir = dir; },
    get info() { return { flying: !!santa, at: santa ? santa.p : 0, next: Math.round((santaAt - performance.now()) / 1000), ms: +cost.toFixed(2) }; },
  };
})();
