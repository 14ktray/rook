// "Can you run it?": compares this PC with a Steam game's minimum and recommended specs.
// CPU and graphics scores are rough relative estimates (a GTX 1060 is about 80, an RTX 5070 about 360); they're
// good for "will it run" but not exact benchmarks.
window.CanRun = (() => {
  // ---------------------------------------------------------------- graphics cards
  const NV_GEN = { 6: 0.25, 7: 0.35, 9: 0.55, 10: 0.8, 16: 0.95, 20: 1.25, 30: 1.7, 40: 2.2, 50: 2.6 };
  const NV_TIER = { 30: 0.35, 40: 0.45, 50: 0.6, 60: 1.0, 70: 1.4, 80: 1.9, 90: 2.6 };
  const AMD = { 460: 30, 470: 65, 480: 78, 550: 25, 560: 45, 570: 70, 580: 80, 590: 85, 5300: 55, 5500: 70, 5600: 105, 5700: 125,
    6400: 55, 6500: 60, 6600: 120, 6650: 130, 6700: 160, 6750: 170, 6800: 210, 6900: 240, 6950: 250,
    7600: 135, 7650: 145, 7700: 190, 7800: 215, 7900: 290, 9060: 220, 9070: 300 };
  const ARC = { A310: 30, A380: 45, A580: 95, A750: 110, A770: 120, B570: 120, B580: 135 };

  function gpuScore(text) {
    const t = String(text || "").replace(/®|™/g, "");
    let m = t.match(/\b(RTX|GTX|GT)\s*-?\s*(\d{3,4})\s*(Ti|SUPER)?\s*(Ti|SUPER)?/i);
    if (m) {
      const n = +m[2];
      let gen, tier;
      if (n >= 1000) { gen = Math.floor(n / 100); tier = n % 100; } else { gen = Math.floor(n / 100); tier = n % 100; }
      if (gen === 16) tier = tier || 50;
      const base = NV_GEN[gen], mult = NV_TIER[tier] ?? (tier >= 90 ? 2.6 : tier >= 80 ? 1.9 : tier >= 70 ? 1.4 : tier >= 60 ? 1.0 : 0.5);
      if (!base) return null;
      const bump = (m[3] || m[4]) ? 1.12 : 1;
      return Math.round(base * mult * bump * 100);
    }
    m = t.match(/\bRX\s*-?\s*(\d{3,4})\s*(XTX|XT|GRE)?/i);
    if (m) {
      const n = +m[1], s = AMD[n] ?? AMD[Math.floor(n / 10) * 10] ?? null;
      if (s == null) return null;
      return Math.round(s * (m[2] ? (m[2].toUpperCase() === "XTX" ? 1.18 : 1.1) : 1));
    }
    m = t.match(/\bArc\s*(A|B)\s*(\d{3})/i);
    if (m) return ARC[(m[1] + m[2]).toUpperCase()] ?? 60;
    if (/Iris\s*Xe/i.test(t)) return 22;
    if (/Intel.*(UHD|HD Graphics|Iris)/i.test(t)) return 14;
    if (/Radeon(\s*\(TM\))?\s*(Vega|Graphics|\d{3}M)/i.test(t) && !/RX/i.test(t)) return 25;
    m = t.match(/\bR9\s*(\d{3})/i);
    if (m) return +m[1] >= 390 ? 60 : +m[1] >= 380 ? 45 : 35;
    m = t.match(/\bHD\s*(\d{4})/i);
    if (m && /Radeon|AMD|ATI/i.test(t)) return Math.max(8, Math.round((+m[1] % 1000) / 25));
    return null;
  }

  // ---------------------------------------------------------------- processors
  const INTEL_TIER = { 3: 0.55, 5: 0.8, 7: 1.0, 9: 1.2 };
  const INTEL_GEN = { 1: 0.3, 2: 0.35, 3: 0.4, 4: 0.45, 5: 0.5, 6: 0.55, 7: 0.6, 8: 0.75, 9: 0.8, 10: 0.9, 11: 1.0, 12: 1.3, 13: 1.45, 14: 1.5, 15: 1.55 };
  const RYZEN_GEN = { 1: 0.6, 2: 0.7, 3: 0.85, 4: 0.95, 5: 1.05, 7: 1.25, 8: 1.2, 9: 1.4 };

  function cpuScore(text) {
    const t = String(text || "").replace(/®|™|\(R\)|\(TM\)/g, "");
    let m = t.match(/\bCore\s*Ultra\s*(\d)\s*(\d{3})/i);
    if (m) return Math.round((INTEL_TIER[+m[1]] || 0.8) * 1.55 * 100);
    m = t.match(/\bi([3579])\s*-?\s*(\d{4,5})/i);
    if (m) {
      const num = m[2], gen = num.length === 5 ? +num.slice(0, 2) : +num[0];
      const g = INTEL_GEN[gen];
      return g ? Math.round(INTEL_TIER[+m[1]] * g * 100) : null;
    }
    m = t.match(/\bRyzen\s*(?:AI\s*)?([3579])\s*(?:PRO\s*)?(\d{4})(X3D|X|G|U|H|HS)?/i);
    if (m) {
      const g = RYZEN_GEN[+m[2][0]];
      if (!g) return null;
      return Math.round(INTEL_TIER[+m[1]] * g * (m[3] && m[3].toUpperCase() === "X3D" ? 1.1 : 1) * 100);
    }
    if (/\bCore\s*2\s*(Duo|Quad)/i.test(t)) return 12;
    if (/\bFX\s*-?\s*\d{4}/i.test(t)) return 25;
    if (/\bPentium|Celeron|Athlon/i.test(t)) return 15;
    return null;
  }

  // ---------------------------------------------------------------- reading Steam's requirements
  function fields(html) {
    const div = document.createElement("div");
    div.innerHTML = String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/li>/gi, "\n");
    const out = {};
    for (const line of div.textContent.split("\n")) {
      const i = line.indexOf(":");
      if (i < 1) continue;
      const k = line.slice(0, i).trim().toLowerCase(), v = line.slice(i + 1).trim();
      if (/processor|cpu/.test(k)) out.cpu = v;
      else if (/^memory|^ram/.test(k)) out.ram = v;
      else if (/graphics|video|gpu/.test(k)) out.gpu = v;
      else if (/storage|hard drive|hard disk|disk space/.test(k)) out.disk = v;
      else if (/^os/.test(k)) out.os = v;
    }
    return out;
  }
  const gb = text => {
    const m = String(text || "").match(/(\d+(?:[.,]\d+)?)\s*(TB|GB|MB)/i);
    if (!m) return null;
    const n = parseFloat(m[1].replace(",", "."));
    return m[2].toUpperCase() === "TB" ? n * 1024 : m[2].toUpperCase() === "MB" ? n / 1024 : n;
  };
  // Of the alternatives ("GTX 1060 or RX 580"), the lowest is what you need.
  const needed = (text, score) => {
    const parts = String(text || "").split(/\s+or\s+|\/|,|\|/i).map(score).filter(x => x != null);
    return parts.length ? Math.min(...parts) : null;
  };

  /** Each part's result: "rec" (meets recommended), "min" (meets minimum), "low" (below minimum) or "?" (couldn't tell). */
  function check(pc, minHtml, recHtml) {
    const min = fields(minHtml), rec = fields(recHtml);
    const mine = { cpu: cpuScore(pc.cpu), gpu: gpuScore(pc.gpu), ram: pc.ram, disk: pc.freeBest };
    const rows = [];
    const judge = (have, needMin, needRec, slack) => {
      if (have == null || (needMin == null && needRec == null)) return "?";
      if (needRec != null && have >= needRec * slack) return "rec";
      if (needMin == null || have >= needMin * slack) return needRec == null ? "rec" : "min";
      return "low";
    };
    rows.push({ part: "Graphics", yours: pc.gpu + (pc.vram ? ` (${pc.vram} GB)` : ""), min: min.gpu, rec: rec.gpu, result: judge(mine.gpu, needed(min.gpu, gpuScore), needed(rec.gpu, gpuScore), 0.9) });
    rows.push({ part: "Processor", yours: pc.cpu, min: min.cpu, rec: rec.cpu, result: judge(mine.cpu, needed(min.cpu, cpuScore), needed(rec.cpu, cpuScore), 0.88) });
    rows.push({ part: "Memory", yours: `${pc.ram} GB RAM`, min: min.ram, rec: rec.ram, result: judge(mine.ram, gb(min.ram), gb(rec.ram), 0.95) });
    rows.push({ part: "Storage", yours: `${pc.freeBest} GB free`, min: min.disk, rec: rec.disk, result: judge(mine.disk, gb(min.disk), gb(rec.disk), 1) });
    const known = rows.filter(r => r.result !== "?");
    const low = known.filter(r => r.result === "low");
    let verdict, tone;
    if (!known.length) { verdict = "Couldn't check this one"; tone = "unknown"; }
    else if (low.some(r => r.part === "Graphics" || r.part === "Memory")) { verdict = "Probably can't run it"; tone = "bad"; }
    else if (low.length) { verdict = low.every(r => r.part === "Storage") ? "Runs, but free up space" : "Might struggle"; tone = "mid"; }
    else if (known.every(r => r.result === "rec")) { verdict = "Runs great"; tone = "good"; }
    else { verdict = "Can run it"; tone = "ok"; }
    return { verdict, tone, rows, hasRec: !!(rec.gpu || rec.cpu || rec.ram) };
  }

  return { check, gpuScore, cpuScore, fields };
})();
