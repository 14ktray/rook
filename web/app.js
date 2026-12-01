// Rook. Catalogue data comes from public sources (Steam's store, Microsoft's Xbox catalogue, Wikipedia,
// CheapShark), fetched and cached by the app. The library is what's installed on this PC. Nothing here downloads games.
window.__errors = [];
window.addEventListener("error", e => window.__errors.push(String(e.message)));
window.addEventListener("unhandledrejection", e => window.__errors.push("promise: " + (e.reason?.message || e.reason)));
// A picture that won't load turns into the name (or disappears).
// A picture choice that won't load is taken out of the picker.
window.dropChoice = el => el.closest("button")?.remove();
document.addEventListener("load", e => { if (e.target.tagName === "IMG") e.target.classList.add("ok"); }, true);
window.imgFail = el => {
  // Busy image servers sometimes turn a request away; try once more before showing the name instead.
  if (!el.dataset.retried && /\/img\?u=|upload\.wikimedia\.org/.test(el.src)) { el.dataset.retried = "1"; const src = el.src; setTimeout(() => { if (el.isConnected) el.src = src + (src.includes("?") ? "&" : "?") + "r=1"; }, 2500); return; }
  const text = el.dataset.fb;
  if (!text) { el.remove(); return; }
  const d = document.createElement(el.dataset.tag || "div");
  if (!el.dataset.tag) { d.className = "poster"; d.innerHTML = '<div class="pname"></div>'; d.firstChild.textContent = text; }
  else d.textContent = text;
  el.replaceWith(d);
};

const App = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const unescape = s => { const t = document.createElement("textarea"); t.innerHTML = s; return t.value; };
  const now = () => Date.now();
  /** Pictures go through the app's on-disk cache, so they appear instantly after the first time. */
  // Wikipedia's pictures load straight from Wikipedia, as in any browser (its servers turn away apps fetching many at once).
  const px = url => (url && /^https:\/\//.test(url) ? (/^https:\/\/upload\.wikimedia\.org\//.test(url) ? url : "/img?u=" + encodeURIComponent(url)) : url || "");
  const pxe = url => esc(px(url));

  // ------------------------------------------------------------------ talking to the app

  const host = window.chrome?.webview;
  const waiting = new Map();
  let nextId = 1;
  function rpc(cmd, args = {}) {
    if (!host) return Promise.reject(new Error("Not running inside Rook"));
    const id = String(nextId++);
    host.postMessage({ id, cmd, ...args });
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
  }
  host?.addEventListener("message", e => {
    const m = e.data;
    if (m.type === "reply") {
      const w = waiting.get(m.id);
      if (!w) return;
      waiting.delete(m.id);
      m.ok ? w.resolve(m.data) : w.reject(new Error(m.error));
    } else if (m.type === "fullscreen") {
      document.body.classList.toggle("fs", !!m.on);
      if (m.on) toast("Full screen", "Press F11 or Esc to leave", "", "desktop");
    } else if (m.type === "update") {
      showUpdate(m.data);
    } else if (m.type === "stats") {
      topStats = m.data;
      drawIsland();
    } else if (m.type === "session") {
      const g = state.manual.find(x => x.key === m.key);
      if (g) { g.minutes = (g.minutes || 0) + m.minutes; g.lastPlayed = now(); save(); if (page === "library") render(true); }
    }
  });
  const WIKI_URL = /^https:\/\/(en\.wikipedia\.org\/(w\/api\.php|api\/rest_v1\/)|www\.wikidata\.org\/w\/api\.php)/;
  const getJson = async (url, ttl = 3600) => JSON.parse(WIKI_URL.test(url) ? await wikiFetch(url, ttl) : await rpc("http", { url, ttl }));
  /** Wikipedia and Wikidata, fetched by the page itself like a normal browser visit, and kept in the browser's own cache.
   *  Falls back to the app's fetcher if the browser can't reach them. A missing article throws "404". */
  async function wikiFetch(url, ttl) {
    const u = new URL(url);
    if (u.pathname.endsWith("/api.php") && !u.searchParams.has("origin")) u.searchParams.set("origin", "*");
    const key = u.toString();
    let cache = null, hit = null;
    try { cache = await caches.open("arcade-wiki-v1"); hit = await cache.match(key); } catch { }
    if (hit && now() - (+hit.headers.get("x-at") || 0) < ttl * 1000) return hit.text();
    try {
      for (let attempt = 0; ; attempt++) {
        const r = await fetch(key, { credentials: "omit" });
        if (r.status === 404) throw Object.assign(new Error("404 Not Found"), { notFound: true });
        if (r.status === 429 && attempt < 2) { await new Promise(res => setTimeout(res, 1200 * (attempt + 1))); continue; }
        if (!r.ok) throw new Error("Wikipedia said " + r.status);
        const text = await r.text();
        cache?.put(key, new Response(text, { headers: { "x-at": String(now()), "content-type": r.headers.get("content-type") || "text/plain" } })).catch(() => { });
        return text;
      }
    } catch (e) {
      if (e.notFound) throw e;
      if (hit) return hit.text();
      return rpc("http", { url, ttl });
    }
  }

  // ------------------------------------------------------------------ saved state

  const KEY = "amethyst-arcade-v1";
  const ACCENTS = { Orange: ["#ff9f0a", "255, 159, 10"], Blue: ["#0a84ff", "10, 132, 255"], Purple: ["#bf5af2", "191, 90, 242"], Pink: ["#ff375f", "255, 55, 95"], Green: ["#30d158", "48, 209, 88"], Teal: ["#64d2ff", "100, 210, 255"], Red: ["#ff453a", "255, 69, 58"] };
  const state = (() => {
    const d = { manual: [], saved: [], hidden: [], art: {}, recent: {}, favs: [], viewed: [], notes: {}, saleSeen: "", settings: { accent: "Orange", start: "home", region: ({ GB: "gb", CA: "ca", AU: "au" })[(navigator.language.split("-")[1] || "").toUpperCase()] || (/^(de|fr|es|it|nl|pt-PT|fi|el|ga)/i.test(navigator.language) ? "eu" : "us"), stats: true, ambient: true, discordId: "", autoHideTop: true, volume: .7, muted: false, blurHero: false, wall: "ambient", sounds: false, libSort: "recent", libShow: "all" } };
    try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) return { ...d, ...s, settings: { ...d.settings, ...s.settings } }; } catch { }
    return d;
  })();
  if (!ACCENTS[state.settings.accent]) state.settings.accent = "Orange";
  // Stand-ins show on Discord through this application unless you set your own; a saved ID that can't be one is replaced.
  const DEFAULT_DISCORD_ID = "1562905735514423507";
  if (!/^\d{17,20}$/.test(state.settings.discordId || "")) state.settings.discordId = DEFAULT_DISCORD_ID;
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(state)), 150); };
  const cc = () => state.settings.region;

  // ------------------------------------------------------------------ Steam

  const items = new Map(), pendingItems = new Map();
  const CDN = "https://shared.akamai.steamstatic.com/store_item_assets/";
  /** Store data for many Steam games at once. onlyGames leaves out DLC, hardware, soundtracks and tools. */
  async function getItems(ids, onlyGames = false) {
    ids = [...new Set(ids.map(Number).filter(Boolean))];
    const missing = ids.filter(id => !items.has(id) && !pendingItems.has(id));
    const chunks = [];
    for (let i = 0; i < missing.length; i += 30) chunks.push(missing.slice(i, i + 30));
    const fetches = chunks.map(async chunk => {
      const input = { ids: chunk.map(appid => ({ appid })), context: { language: "english", country_code: cc().toUpperCase() }, data_request: { include_assets: true, include_release: true, include_basic_info: true, include_reviews: true } };
      try {
        const r = await getJson("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(JSON.stringify(input)), 6 * 3600);
        for (const it of r.response?.store_items || []) if (it.appid) items.set(it.appid, it);
      } catch (e) { console.warn(e); }
      chunk.forEach(id => { if (!items.has(id)) items.set(id, { appid: id, missing: true }); pendingItems.delete(id); });
    });
    missing.forEach((id, i) => pendingItems.set(id, fetches[Math.floor(i / 30)]));
    // Also wait for any of these that another part of the page is already fetching.
    await Promise.all([...fetches, ...ids.map(id => pendingItems.get(id)).filter(Boolean)]);
    const seen = new Set();
    return ids.map(id => items.get(id)).filter(it => it && !it.missing && it.visible !== false && (!onlyGames || (it.type ?? 0) === 0) && !seen.has(it.name) && seen.add(it.name));
  }
  function asset(it, key) {
    const a = it?.assets;
    if (!a || !a[key]) return "";
    return CDN + a.asset_url_format.replace("${FILENAME}", a[key]);
  }
  const coverUrl = it => asset(it, "library_capsule") || asset(it, "library_capsule_2x");
  const heroUrl = it => asset(it, "library_hero") || asset(it, "page_background") || asset(it, "header");
  const wideUrl = it => asset(it, "hero_capsule") || asset(it, "main_capsule") || asset(it, "header");
  const headerUrl = it => asset(it, "header") || asset(it, "main_capsule");
  const logoUrl = id => `https://cdn.akamai.steamstatic.com/steam/apps/${id}/logo.png`;
  const blurb = it => it?.basic_info?.short_description || "";

  async function searchList(params, count = 24, ttl = 3 * 3600) {
    const q = new URLSearchParams({ query: "", start: 0, count, infinite: 1, cc: cc(), l: "english", ...params });
    const r = await getJson("https://store.steampowered.com/search/results/?" + q, ttl);
    return [...new Set([...String(r.results_html || "").matchAll(/data-ds-appid="(\d+)"/g)].map(m => +m[1]))];
  }
  let featuredCache = null;
  const featured = () => (featuredCache ||= getJson(`https://store.steampowered.com/api/featuredcategories?cc=${cc()}&l=english`, 2 * 3600));

  // ------------------------------------------------------------------ consoles: Xbox catalogue and Wikipedia

  const PLATFORMS = [
    { id: "ps5", name: "PS5", full: "PlayStation 5", wiki: "List_of_best-selling_PlayStation_5_video_games", store: "ps" },
    { id: "ps4", name: "PS4", full: "PlayStation 4", wiki: "List_of_best-selling_PlayStation_4_video_games", store: "ps" },
    { id: "ps3", name: "PS3", full: "PlayStation 3", wiki: "List_of_best-selling_PlayStation_3_video_games" },
    { id: "ps2", name: "PS2", full: "PlayStation 2", wiki: "List_of_best-selling_PlayStation_2_video_games" },
    { id: "ps1", name: "PS1", full: "PlayStation", wiki: "List_of_best-selling_PlayStation_video_games" },
    { id: "gamepass", name: "Game Pass", full: "Xbox Game Pass", gamepass: true },
    { id: "xone", name: "Xbox One / Series", full: "Xbox One and Series X|S", wiki: "List_of_best-selling_Xbox_One_video_games", store: "xbox" },
    { id: "x360", name: "Xbox 360", full: "Xbox 360", wiki: "List_of_best-selling_Xbox_360_video_games", store: "xbox" },
    { id: "xbox", name: "Xbox", full: "Original Xbox", wiki: "List_of_best-selling_Xbox_video_games" },
    { id: "switch2", name: "Switch 2", full: "Nintendo Switch 2", wiki: "List_of_best-selling_Nintendo_Switch_2_games", store: "nintendo" },
    { id: "switch", name: "Switch", full: "Nintendo Switch", wiki: "List_of_best-selling_Nintendo_Switch_video_games", store: "nintendo" },
  ];
  // Every game released on each console (Wikipedia's full lists, some split into several pages).
  const ALL_LISTS = { ps5: ["List_of_PlayStation_5_games"], ps4: ["List_of_PlayStation_4_games"], ps3: ["List_of_PlayStation_3_games"], ps2: ["List_of_PlayStation_2_games"], ps1: ["List_of_PlayStation_games"],
    xone: ["List_of_Xbox_Series_X_and_Series_S_games", "List_of_Xbox_One_games"], x360: ["List_of_Xbox_360_games"], xbox: ["List_of_Xbox_games"], switch2: ["List_of_Nintendo_Switch_2_games"], switch: ["List_of_Nintendo_Switch_games"] };
  const WIKI = "https://en.wikipedia.org/w/api.php?";
  const wikiGames = new Map();
  /** The best-selling games on a console, from Wikipedia's list, with box art and a short summary. */
  async function consoleList(p) {
    if (wikiGames.has(p.id)) return wikiGames.get(p.id);
    const page = await getJson(WIKI + new URLSearchParams({ action: "parse", page: p.wiki, prop: "text", format: "json", formatversion: 2, redirects: 1 }), 7 * 86400);
    const html = page.parse?.text || "";
    const titles = [];
    for (const row of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
      const m = row[1].match(/<(?:th|td)[^>]*>\s*(?:<span[^>]*>[^<]*<\/span>\s*)?<i>\s*<a href="\/wiki\/[^"#]+" title="([^"]+)"/);
      if (m) titles.push(unescape(m[1]));
    }
    // GTA VI (out 19 Nov 2026) tops the PS5 and Xbox charts; Wikipedia's lists lag behind new releases.
    if (p.id === "ps5" || p.id === "xone") titles.unshift("Grand Theft Auto VI");
    const unique = [...new Set(titles)].slice(0, 150);
    const chunks = [];
    for (let i = 0; i < unique.length; i += 20) chunks.push(unique.slice(i, i + 20));
    const results = await Promise.all(chunks.map(async chunk => {
      const r = await getJson(WIKI + new URLSearchParams({ action: "query", titles: chunk.join("|"), prop: "pageimages|extracts", pithumbsize: 400, pilicense: "any", exintro: 1, explaintext: 1, exsentences: 3, exlimit: 20, redirects: 1, format: "json", formatversion: 2 }), 7 * 86400);
      const pages = r.query?.pages || [];
      const redirect = Object.fromEntries((r.query?.redirects || []).map(x => [x.from, x.to]));
      const normal = Object.fromEntries((r.query?.normalized || []).map(x => [x.from, x.to]));
      return chunk.map(t => {
        const n = normal[t] || t, pg = pages.find(x => x.title === (redirect[n] || n));
        return pg && !pg.missing ? { id: "wiki:" + pg.title, title: pg.title.replace(/ \((?:\d{4} )?video game\)$/, ""), wiki: pg.title, cover: pg.thumbnail?.source || "", about: pg.extract || "", platform: p.id } : null;
      });
    }));
    const games = results.flat().filter(Boolean);
    wikiGames.set(p.id, games);
    return games;
  }
  /** Video games on Wikipedia matching a search, with box art and the consoles they're on. */
  const PLATFORM_NAMES = [["PlayStation 5", "PS5"], ["PlayStation 4", "PS4"], ["PlayStation 3", "PS3"], ["PlayStation 2", "PS2"], ["Xbox Series X", "Xbox Series X|S"], ["Xbox One", "Xbox One"], ["Xbox 360", "Xbox 360"], ["Nintendo Switch 2", "Switch 2"], ["Nintendo Switch", "Switch"], ["Windows", "PC"]];
  const platformsIn = text => PLATFORM_NAMES.filter(([full]) => text.includes(full)).map(([, short]) => short).filter((v, i, a) => !(v === "Switch" && a.includes("Switch 2")) || true).join(" · ");
  async function wikiSearch(q) {
    const r = await getJson(WIKI + new URLSearchParams({ action: "query", generator: "search", gsrsearch: q + " video game", gsrlimit: 12, prop: "pageimages|extracts", pithumbsize: 400, pilicense: "any", exintro: 1, explaintext: 1, exsentences: 4, exlimit: 12, format: "json", formatversion: 2 }), 86400);
    return (r.query?.pages || [])
      // Only articles that say what they are is a game ("... is a 2026 action-adventure game ..."), not albums, people or films.
      .filter(p => { const first = (p.extract || "").split(/\.\s/)[0]; return /\b(is|was) an? [^.]{0,90}\bgame\b/i.test(first) && !/\b(album|soundtrack|film|television series|youtuber|personality|company|studio)\b/i.test(first); })
      .sort((a, b) => a.index - b.index)
      .map(p => ({ id: "wiki:" + p.title, title: p.title.replace(/ \((?:\d{4} )?video game\)$/, ""), wiki: p.title, cover: p.thumbnail?.source || "", platforms: platformsIn(p.extract || ""), about: p.extract || "" }));
  }
  const xboxCache = new Map();
  const msImg = u => (u?.startsWith("//") ? "https:" + u : u || "");
  /** Xbox Game Pass games with Microsoft's own artwork. */
  async function gamePass() {
    const list = await getJson("https://catalog.gamepass.com/sigls/v2?id=29a81209-df6f-41fd-a528-2ae6b91f719c&language=en-gb&market=GB", 12 * 3600);
    return xboxProducts(list.filter(x => x.id).map(x => x.id).slice(0, 72));
  }
  async function xboxProducts(ids) {
    const todo = ids.filter(id => !xboxCache.has(id));
    const batches = [];
    for (let i = 0; i < todo.length; i += 20) batches.push(todo.slice(i, i + 20));
    const replies = await Promise.all(batches.map(b => getJson(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${b.join(",")}&market=GB&languages=en-gb`, 12 * 3600).catch(() => ({}))));
    for (const r of replies) {
      for (const p of r.Products || []) {
        const lp = p.LocalizedProperties?.[0] || {};
        const img = purpose => msImg(lp.Images?.find(x => x.ImagePurpose === purpose)?.Uri);
        const price = p.DisplaySkuAvailabilities?.[0]?.Availabilities?.[0]?.OrderManagementData?.Price;
        xboxCache.set(p.ProductId, {
          id: "xbox:" + p.ProductId, productId: p.ProductId, title: lp.ProductTitle, dev: lp.DeveloperName || lp.PublisherName || "", about: lp.ShortDescription || lp.ProductDescription || "",
          cover: img("Poster") || img("BoxArt"), hero: img("SuperHeroArt") || img("TitledHeroArt") || img("BrandedKeyArt"),
          price: price ? (price.ListPrice ? "£" + price.ListPrice.toFixed(2) : "Free") : "", platform: "gamepass",
          shots: (lp.Images || []).filter(x => x.ImagePurpose === "Screenshot").map(x => msImg(x.Uri)).slice(0, 8),
        });
      }
    }
    return ids.map(id => xboxCache.get(id)).filter(Boolean);
  }

  // ------------------------------------------------------------------ icons

  const IC = {
    heart: '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.5 8 3.6 4.5 7.1 4.5c2 0 3.4 1.1 4.9 2.9 1.5-1.8 2.9-2.9 4.9-2.9 3.5 0 5.6 3.5 4.4 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/>',
    dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="4"/><circle cx="8.5" cy="8.5" r="1.2"/><circle cx="15.5" cy="15.5" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="15.5" cy="8.5" r="1.2"/><circle cx="8.5" cy="15.5" r="1.2"/>',
    news: '<rect x="3" y="4" width="14" height="16" rx="2"/><path d="M17 8h3v10a2 2 0 01-4 0M7 8h6M7 12h6M7 16h4"/>',
    gift: '<rect x="3" y="8" width="18" height="5" rx="1"/><path d="M5 13v7h14v-7M12 8v12M12 8S10.5 3.5 8 4s-1.5 4 4 4zM12 8s1.5-4.5 4-4 1.5 4-4 4z"/>',
    keys: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M7 14h10"/>',
    sound: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
    wall: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.5"/>',
    note: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5M8 12h8M8 16h6"/>',
    code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/>', brush: '<path d="M14 4l6 6-8.5 8.5a3 3 0 01-4.2 0l-1.8-1.8a3 3 0 010-4.2z"/><path d="M4 20c1.5 0 3-.5 3.5-2"/>',
    film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>', chat: '<path d="M4 5h16v11H9l-5 4z"/>',
    wrench: '<path d="M14.5 6.5a4 4 0 015 5L12 19a2.1 2.1 0 01-3-3l7.5-7.5"/><path d="M14.5 6.5L17 4"/>', brief: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5h6v2M3 12h18"/>',
    music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>', cloud: '<path d="M7 18a4.5 4.5 0 01-.5-9A6 6 0 0118 9.5 4.3 4.3 0 0117.5 18z"/>',
    shield: '<path d="M12 3l8 3v6c0 4.5-3.4 7.8-8 9-4.6-1.2-8-4.5-8-9V6z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
    cpu: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>', trophy: '<path d="M7 4h10v5a5 5 0 01-10 0zM7 6H4v1a3 3 0 003 3M17 6h3v1a3 3 0 01-3 3M12 14v4M8 21h8"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c1-3.5 3.5-5 6.5-5s5.5 1.5 6.5 5"/><path d="M16 4.5a3.5 3.5 0 010 7M18 15c2 .7 3.2 2.3 3.8 5"/>',
    cube: '<path d="M12 2l9 5v10l-9 5-9-5V7z"/><path d="M3 7l9 5 9-5M12 12v10"/>',
    home: '<path d="M3 10.5L12 3l9 7.5V20a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z"/>', store: '<path d="M4 7h16l-1.5 12a2 2 0 01-2 1.8h-9a2 2 0 01-2-1.8z"/><path d="M8 7a4 4 0 018 0"/>',
    consoles: '<path d="M6 9h4M8 7v4M15 10h.01M17.5 8h.01"/><path d="M6.5 5h11A4.5 4.5 0 0122 9.5v1.2l-.9 6.3a2.5 2.5 0 01-4.3 1.3L14 15h-4l-2.8 3.3a2.5 2.5 0 01-4.3-1.3L2 10.7V9.5A4.5 4.5 0 016.5 5z"/>',
    apps: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    library: '<path d="M4 4h4v16H4zM10 4h4v16h-4zM16.5 4.5l3.8 1-4 15-3.8-1z"/>', wallpaper: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 16l5-5 4 4 3-3 6 6"/><circle cx="15.5" cy="8.5" r="1.5"/>', deals: '<path d="M3 12V3h9l9 9-9 9z"/><circle cx="7.5" cy="7.5" r="1.5"/>', setups: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/><rect x="6" y="7" width="3" height="3" rx=".8"/><rect x="6" y="11.5" width="3" height="3" rx=".8"/><rect x="15" y="7" width="3" height="3" rx=".8"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M16.5 16.5L21 21"/>', play: '<path d="M7 4.5v15l12-7.5z"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
    bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>', grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>', folder: '<path d="M3 6.5A1.5 1.5 0 014.5 5H9l2 2h8.5A1.5 1.5 0 0121 8.5v9A1.5 1.5 0 0119.5 19h-15A1.5 1.5 0 013 17.5z"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>', ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>', plus: '<path d="M12 5v14M5 12h14"/>', check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18"/>',
    action: '<path d="M6 12h4M8 10v4M15 11h.01M18 13h.01"/><rect x="2" y="6" width="20" height="12" rx="6"/>', rpg: '<path d="M14.5 17.5L3 6V3h3l11.5 11.5M13 19l6-6M16 16l4 4M19 21l2-2"/>',
    shooter: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1v4M12 19v4M1 12h4M19 12h4"/>', adventure: '<path d="M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z"/><path d="M9 3v15M15 6v15"/>',
    strategy: '<path d="M8 21h8M10 21V11l-3-3V4h10v4l-3 3v10"/>', indie: '<path d="M9 18h6M10 22h4M12 2a7 7 0 00-4 12.7V17h8v-2.3A7 7 0 0012 2z"/>', sports: '<circle cx="12" cy="12" r="9"/><path d="M12 3a15 15 0 000 18M3 12h18"/>',
    racing: '<path d="M5 17h14l-1.5-6.5A2 2 0 0015.6 9H8.4a2 2 0 00-1.9 1.5zM3 17h18v3H3z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>', sim: '<path d="M2 12l9-3 4-7 2 1-2 8 7 3-1 2-7-1-3 7-2-1 1-6-7-2z"/>', horror: '<path d="M12 2a8 8 0 00-8 8v11l3-2 3 2 2-2 2 2 3-2 3 2V10a8 8 0 00-8-8z"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/>',
    discord: '<path d="M8 8.5c2.6-1 5.4-1 8 0M7.5 16c3 1.3 6 1.3 9 0"/><path d="M7 7c-1.6 2.3-2.4 5-2.3 8.2 1.3 1.4 2.8 2.3 4.4 2.8l1-1.8M17 7c1.6 2.3 2.4 5 2.3 8.2-1.3 1.4-2.8 2.3-4.4 2.8l-1-1.8"/><circle cx="9.5" cy="12.5" r="1"/><circle cx="14.5" cy="12.5" r="1"/>',
    region: '<circle cx="12" cy="10" r="3"/><path d="M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z"/>', stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>', eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', palette: '<circle cx="12" cy="12" r="9"/><circle cx="8" cy="10" r="1.3"/><circle cx="12" cy="7.5" r="1.3"/><circle cx="16" cy="10" r="1.3"/>', refresh: '<path d="M20 11a8 8 0 10-2.3 5.7M20 4v7h-7"/>',
  };
  const DISCORD_SVG = '<svg viewBox="0 0 24 24" style="width:18px;height:18px;fill:none;stroke:#fff;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round"><path d="M8 8.5c2.6-1 5.4-1 8 0M7.5 16c3 1.3 6 1.3 9 0"/><path d="M7 7c-1.6 2.3-2.4 5-2.3 8.2 1.3 1.4 2.8 2.3 4.4 2.8l1-1.8M17 7c1.6 2.3 2.4 5 2.3 8.2-1.3 1.4-2.8 2.3-4.4 2.8l-1-1.8"/><circle cx="9.5" cy="12.5" r="1"/><circle cx="14.5" cy="12.5" r="1"/></svg>';
  const ic = (n, cls = "") => `<svg class="${cls}" viewBox="0 0 24 24">${IC[n]}</svg>`;
  const lineIc = n => `<svg class="line" viewBox="0 0 24 24">${IC[n]}</svg>`;
  const GENRES = [["Action", 19, "action"], ["RPG", 122, "rpg"], ["Shooter", 1774, "shooter"], ["Adventure", 21, "adventure"], ["Strategy", 9, "strategy"], ["Indie", 492, "indie"], ["Sports", 701, "sports"], ["Racing", 699, "racing"], ["Simulation", 599, "sim"], ["Horror", 1667, "horror"]];

  // ------------------------------------------------------------------ builders

  /** Portrait art, or, for games without it, their wide art on a blurred copy of itself with the name. */
  function art(cover, wide, name) {
    if (cover) return `<img src="${pxe(cover)}" decoding="async" data-fb="${esc(name)}" onerror="imgFail(this)">`;
    if (wide) return `<div class="poster"><img class="blur" src="${pxe(wide)}" decoding="async"><img class="wide-art" src="${pxe(wide)}" decoding="async"><div class="pname">${esc(name)}</div></div>`;
    return `<div class="poster"><div class="pname">${esc(name)}</div></div>`;
  }
  function card({ act, attrs, cover, wide, name, sub = "", badge = "", sel = false }) {
    return `<button class="cover ${sel ? "sel" : ""}" data-nav data-act="${act}" ${attrs}><div class="art">${art(cover, wide, name)}<div class="shine"></div>${badge}</div><div class="title">${esc(name)}</div>${sub ? `<div class="sub">${sub}</div>` : ""}</button>`;
  }
  const steamCard = (it, badge = "", sub = "") => card({ act: "app", attrs: `data-id="${it.appid}"`, cover: coverUrl(it), wide: headerUrl(it), name: it.name, badge, sub });
  function strip(id, inner) {
    return `<div class="strip"><button class="arrow l" data-act="scroll" data-v="-1" data-t="${id}">${ic("left")}</button><div class="scroller" id="${id}">${inner}</div><button class="arrow r" data-act="scroll" data-v="1" data-t="${id}">${ic("right")}</button></div>`;
  }
  const skCovers = n => Array.from({ length: n }, () => '<div class="sk-cover skeleton"></div>').join("");
  const skWides = n => Array.from({ length: n }, () => '<div class="sk-wide skeleton"></div>').join("");
  function hours(min) { if (!min) return "0h"; if (min < 60) return Math.round(min) + "m"; return (min / 60 >= 10 ? Math.round(min / 60) : (min / 60).toFixed(1)) + "h"; }
  function ago(t) {
    if (!t) return "Never";
    const s = (now() - t) / 1000;
    if (s < 3600) return "Just now";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    const d = Math.round(s / 86400);
    return d === 1 ? "Yesterday" : d < 30 ? d + " days ago" : new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  }
  const reviewClass = s => s >= 7 ? "good" : s >= 5 ? "mid" : "bad";
  const sectionHead = (icon, title, extra = "") => `<div class="sec-head">${ic(icon, "ico")}<h2>${title}</h2>${extra}</div>`;

  // Notifications appear as a Dynamic Island at the top.
  let islandTimer = 0;
  function toast(title, text = "", image = "", icon = "check") {
    const el = $("#island");
    $("#islandIcon").innerHTML = image ? `<img src="${pxe(image)}">` : ic(icon);
    $("#islandTitle").textContent = title;
    $("#islandText").textContent = text;
    el.classList.remove("gone", "open");
    void el.offsetWidth;
    requestAnimationFrame(() => el.classList.add("open"));
    clearTimeout(islandTimer);
    islandTimer = setTimeout(() => { el.classList.remove("open"); setTimeout(() => el.classList.add("gone"), 350); }, 3200);
  }
  /** Starts downloading pictures before they're needed (they land in the cache). */
  function warm(urls) {
    for (const u of urls.filter(Boolean).slice(0, 120)) { const i = new Image(); i.decoding = "async"; i.src = px(u); }
  }
  function setGlow(url) {
    const img = $("#glowImg");
    // With "Theme the whole app" on, pages without artwork of their own glow in the wallpaper's colours.
    if (!url && wallNow && (state.settings.wallTheme || page === "wallpaper")) url = wallNow.src;
    if (!state.settings.ambient || !url) { img.hidden = true; return; }
    const src = url.startsWith("/wallpaper") ? url : px(url);
    if (img.getAttribute("src") !== src) { img.style.opacity = 0; img.onload = () => (img.style.opacity = ""); img.src = src; }
    img.hidden = false;
  }

  // ------------------------------------------------------------------ your wallpaper

  let wallMax = 0, wallNow = null, wallBusy = null, wallList = [], wallFolders = [], wallFolder = "all", wallSearch = "", wallSwitching = "";
  const rgbHex = c => "#" + c.map(v => Math.round(v).toString(16).padStart(2, "0")).join("");
  /** The wallpaper's main colours, plus the one that makes the best accent. */
  function wallColors(img) {
    const c = document.createElement("canvas"); c.width = 96; c.height = 54;
    const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 96, 54);
    const d = g.getImageData(0, 0, 96, 54).data, all = new Map(), vivid = new Map();
    const add = (m, k, r, gg, b, w) => { const e = m.get(k) || { r: 0, g: 0, b: 0, w: 0 }; e.r += r * w; e.g += gg * w; e.b += b * w; e.w += w; m.set(k, e); };
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), sat = mx ? (mx - Math.min(r, gg, b)) / mx : 0;
      const k = (r >> 5) << 6 | (gg >> 5) << 3 | (b >> 5);
      add(all, k, r, gg, b, 1 + sat * 2);
      if (mx > 60 && sat > .25) add(vivid, k, r, gg, b, sat * sat * mx / 255);
    }
    const avg = e => [e.r / e.w, e.g / e.w, e.b / e.w];
    const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
    const rank = m => [...m.values()].sort((a, b) => b.w - a.w), palette = [], top = rank(vivid)[0];
    for (const min of [80, 40, 20]) for (const c of [...rank(vivid).slice(0, 4), ...rank(all)].map(avg)) if (palette.length < 6 && palette.every(p => far(p, c) > min)) palette.push(c);
    // A grey wallpaper gets a soft silver; anything else is lifted until it reads on black.
    let a = top && top.w > 1.5 ? avg(top) : [205, 208, 216];
    const mx = Math.max(...a); if (mx < 210) a = a.map(v => v * 210 / mx);
    for (let n = 0; n < 12 && a[0] * .299 + a[1] * .587 + a[2] * .114 < 125; n++) a = a.map(v => v + (255 - v) * .1);
    return { palette: palette.map(rgbHex), accent: rgbHex(a), rgb: a.map(Math.round).join(", ") };
  }
  /** Looks at the wallpaper again; resolves true when it changed. */
  function checkWall() {
    return wallBusy ||= (async () => {
      try {
        const w = await rpc("wallpaper");
        const keys = JSON.stringify([wallList, wallFolders]);
        wallList = w?.history || [];
        wallMax = w?.max || 0;
        wallFolders = w?.folders || [...new Set(wallList.map(x => x.folder || "Unsorted"))];
        if (wallFolder !== "all" && !wallFolders.includes(wallFolder)) wallFolder = "all";
        if (keys !== JSON.stringify([wallList, wallFolders])) drawWallList();
        if (!w?.id) { const had = !!wallNow; wallNow = null; return had; }
        if (wallNow?.id === w.id) { const named = wallNow.name !== w.name; wallNow.name = w.name; wallNow.source = w.source; return named; }
        const src = "/wallpaper?v=" + w.id, img = new Image();
        img.src = src;
        await img.decode();
        const c = wallColors(img);
        wallNow = { ...w, src, ...c, auto: c.accent };
        return true;
      } catch (e) { console.warn(e); return false; }
      finally { wallBusy = null; }
    })();
  }
  /** Colours the app from the wallpaper on its own tab, or everywhere if you turned that on. */
  function applyWall() {
    const on = wallNow && (state.settings.wallTheme || page === "wallpaper");
    const a = ACCENTS[state.settings.accent] || ACCENTS.Orange;
    let c = on ? [wallNow.accent, wallNow.rgb] : a;
    // A colour you picked yourself, lifted just enough to read on black.
    const pick = on && state.wallPick?.[wallNow.id];
    if (pick) {
      const n = parseInt(pick.slice(1), 16);
      let v = [n >> 16, (n >> 8) & 255, n & 255];
      for (let i = 0; i < 24 && v[0] * .299 + v[1] * .587 + v[2] * .114 < 125; i++) v = v.map(x => x + (255 - x) * .1);
      c = [rgbHex(v), v.map(Math.round).join(", ")];
    }
    document.documentElement.style.setProperty("--accent", c[0]);
    document.documentElement.style.setProperty("--accent-rgb", c[1]);
    wallGlow();
    if (page !== "wallpaper") wallLookClose();
  }
  function wallGlow() {
    const on = wallNow && (state.settings.wallTheme || page === "wallpaper");
    document.documentElement.style.setProperty("--glow-op", on ? ((state.settings.wallGlow ?? 55) / 130).toFixed(2) : ".32");
  }

  // Each picture's own colours, worked out once from its small version.
  const wallTones = new Map(), wallFail = new Set();
  let wallMood = "all", wallDrag = null, wallShow = null, wallArt = null, wallArtLoading = null, wallHeroBusy = 0;
  function toneOf(img, key) {
    if (wallTones.has(key)) return wallTones.get(key);
    try {
      const c = wallColors(img), n = document.createElement("canvas"); n.width = n.height = 16;
      const g = n.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 16, 16);
      const d = g.getImageData(0, 0, 16, 16).data;
      let l = 0, warm = 0;
      for (let i = 0; i < d.length; i += 4) { l += d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; warm += d[i] - d[i + 2]; }
      const t = { rgb: c.rgb, accent: c.accent, dark: l / 256 < 85, light: l / 256 > 140, warm: warm / 256 > 12, cool: warm / 256 < -12 };
      wallTones.set(key, t);
      return t;
    } catch { return null; }
  }
  const wallMoods = [["all", "All"], ["fav", "Favourites"], ["dark", "Dark"], ["light", "Light"], ["warm", "Warm"], ["cool", "Cool"]];
  const wallPass = x => wallMood === "all" || (wallMood === "fav" ? x.fav : wallTones.get(x.key)?.[wallMood]);
  const HEART = '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 2.8C19.500 15.400 12 20 12 20z"/></svg>';

  const wallInFolder = x => wallFolder === "all" || (x.folder || "Unsorted") === wallFolder;
  let wallFolderSig = "";
  /** Collections, each shown as a stack of its own pictures. */
  function drawWallFolders() {
    const box = $("#wallFolders"); if (!box) return;
    const inside = name => name === "all" ? wallList : wallList.filter(x => (x.folder || "Unsorted") === name);
    const shown = ["all", ...wallFolders.filter(n => n !== "Unsorted" || n === wallFolder || inside(n).length)];
    const html = shown.map(name => {
      const list = inside(name), step = Math.max(1, Math.floor(list.length / 3)), pics = [...new Set(name === "all" ? [list[0], list[step], list[step * 2]] : list.slice(0, 3))].filter(Boolean).reverse();
      return `<button class="wv-folder" data-act="wlfolder" data-v="${esc(name)}" ${name === "all" ? "" : `data-folder-drop="${esc(name)}"`}><span class="wv-stack">${pics.length ? pics.map((x, i) => `<span class="${i === pics.length - 1 ? "last" : ""}"><img src="/wallpaper?v=${esc(x.key)}&t=1" alt="" draggable="false"></span>`).join("") : `<span class="last none">${lineIc("wallpaper")}</span>`}</span><div><b>${esc(name === "all" ? "All" : name)}</b><small>${list.length}</small></div></button>`;
    }).join("") + `<button class="wv-folder wv-folder-add" data-act="wlfoldernew"><span class="wv-stack"><span class="last none">${lineIc("plus")}</span></span><div><b>New</b></div></button>`;
    // Only rebuilt when something in it changed, so the pictures don't flash.
    if (html !== wallFolderSig || !box.children.length) { box.innerHTML = html; wallFolderSig = html; }
    $$(".wv-folder", box).forEach(el => { const on = el.dataset.v === wallFolder; el.classList.toggle("on", on); el.classList.remove("over"); el.setAttribute("aria-pressed", on); });
    const manage = $("#wallFolderManage"); if (manage) manage.hidden = wallFolder === "all" || wallFolder === "Unsorted";
    const title = $("#wallFolderTitle"); if (title) title.textContent = wallFolder === "all" ? "Your wallpapers" : wallFolder;
    const n = inside(wallFolder).length, sub = $("#wallFolderSub"); if (sub) sub.textContent = `${n} ${n === 1 ? "wallpaper" : "wallpapers"}. ${wallMax && wallList.length >= wallMax ? `Your library is full (${wallList.length} of ${wallMax}). Remove one to add more` : "Click to use one, or drag it into a collection"}`;
  }
  function wallFolderDialog(create = false) {
    const name = create ? "" : wallFolder;
    modal(`<h2>${create ? "New collection" : "Edit collection"}</h2><p class="muted">${create ? "What should it be called?" : "Rename it, or remove it and keep its wallpapers."}</p><input class="pe-in" id="wvFolderName" maxlength="40" value="${esc(name)}" placeholder="Name"><div class="pick-foot">${create ? "" : `<button class="btn glass small" data-act="wlfolderdelete" data-v="${esc(name)}">Remove</button>`}<div class="grow"></div><button class="btn accent small" data-act="wlfoldersave" data-v="${esc(name)}">${create ? "Create" : "Save"}</button></div>`);
    const input = $("#wvFolderName"); input.focus(); input.select();
    input.addEventListener("keydown", e => { if (e.key === "Enter") $("[data-act=wlfoldersave]").click(); });
  }
  async function wallFolderSave(previous) {
    const name = $("#wvFolderName")?.value.trim(); if (!name) return;
    await wallDo(async () => { await rpc("wallpaperFolder", { action: previous ? "rename" : "create", name: previous || name, next: name }); wallFolder = name; closeModal(); });
  }
  async function wallFolderDelete(name) {
    await wallDo(async () => { await rpc("wallpaperFolder", { action: "delete", name }); wallFolder = "Unsorted"; closeModal(); });
  }
  function drawWallList() {
    const box = $("#wallList");
    // Not while a card is being dragged: replacing it would cut the drag short.
    if (!box || wallDrag) return;
    drawWallFolders();
    const base = wallList.filter(wallInFolder).filter(x => !wallSearch || x.name.toLowerCase().includes(wallSearch.toLowerCase()));
    const list = base.filter(wallPass), count = m => base.filter(x => m === "all" || (m === "fav" ? x.fav : wallTones.get(x.key)?.[m])).length;
    $("#wallMoods").innerHTML = wallMoods.filter(([m]) => m === "all" || m === wallMood || count(m)).map(([m, l]) => `<button class="${m === wallMood ? "on" : ""}" data-act="wlmood" data-v="${m}">${l}<i>${count(m)}</i></button>`).join("");
    box.classList.toggle("few", list.length < 4);
    box.innerHTML = list.map((x, i) => `<div class="wv-tile ${x.key === wallNow?.id ? "on" : ""} ${x.key === wallSwitching ? "busy" : ""} ${x.fav ? "fav" : ""}" data-key="${esc(x.key)}" draggable="true" style="--d:${Math.min(i, 14) * 35}ms${wallTones.has(x.key) ? ";--c:" + wallTones.get(x.key).rgb : ""}">
        <button class="wv-pic" data-act="wluse" data-v="${esc(x.key)}" data-nav title="${x.key === wallNow?.id ? "On your desktop" : "Put on my desktop"}"><img src="/wallpaper?v=${esc(x.key)}&t=1" alt="" draggable="false"></button>
        ${x.animated ? '<span class="wv-live"><svg viewBox="0 0 10 10"><path d="M2 1l7 4-7 4z"/></svg>Animated</span>' : ""}<div class="wv-cap"><div><b>${esc(wallTitle(x.name).split(" - ").pop())}</b><small>${x.key === wallNow?.id ? "On your desktop" : esc(x.name.includes(" - ") ? x.name.split(" - ").slice(0, -1).join(" - ") : x.folder && x.folder !== "Unsorted" ? x.folder : `${x.width} × ${x.height}`)}</small></div></div>
        <div class="wv-tools"><button class="${x.fav ? "on" : ""}" data-act="wlfav" data-v="${esc(x.key)}" title="${x.fav ? "Remove from favourites" : "Add to favourites"}">${HEART}</button><button data-act="wlname" data-v="${esc(x.key)}" title="Rename or move"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button>${x.key === wallNow?.id ? "" : `<button data-act="wlforget" data-v="${esc(x.key)}" title="Remove"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>`}</div></div>`).join("")
      + (!list.length && wallSearch ? `<p class="wv-empty">No wallpapers called "${esc(wallSearch)}"</p>` : "")
      + `<button class="wv-add" data-act="wladd" data-nav><span>${lineIc("plus")}</span><b>Drop pictures here</b><small>or click to choose from your PC</small></button>`;
    $$(".wv-tile img", box).forEach(img => {
      const key = img.closest(".wv-tile").dataset.key;
      const done = () => { if (wallTones.has(key)) return; const t = toneOf(img, key); if (t) { img.closest(".wv-tile")?.style.setProperty("--c", t.rgb); if (wallList.every(x => wallTones.has(x.key))) drawWallList(); } };
      img.complete && img.naturalWidth ? done() : img.addEventListener("load", done, { once: true });
    });
  }
  async function wallDo(run) {
    try { await run(); } catch (e) { toast("Couldn't do that", e.message, "", "bolt"); }
    wallSwitching = "";
    if (wallBusy) await wallBusy;
    await checkWall();
    applyWall();
    if (page === "wallpaper") { drawWall(); drawWallList(); setGlow(""); }
  }
  const wallPut = key => { if (!key || key === wallNow?.id || wallSwitching) return; wallSwitching = key; drawWallList(); return wallDo(() => rpc("wallpaperUse", { wall: key })); };
  const wallStep = dir => {
    const l = wallList.filter(wallInFolder); if (l.length < 2) return;
    const i = l.findIndex(x => x.key === wallNow?.id);
    wallPut(l[(i + dir + l.length) % l.length].key);
  };
  function wallRandom(quiet) {
    const favs = wallList.filter(x => wallInFolder(x) && x.fav && x.key !== wallNow?.id), all = wallList.filter(x => wallInFolder(x) && x.key !== wallNow?.id), from = quiet && favs.length ? favs : all;
    if (!from.length) return quiet || toast("Only one wallpaper so far", "Drop in a few more to shuffle", "", "dice");
    return wallPut(from[Math.floor(Math.random() * from.length)].key);
  }

  function wallClock() {
    const c = $("#wvClock");
    if (!c) return;
    const d = new Date();
    c.firstChild.textContent = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
    c.lastChild.textContent = d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" });
  }
  setInterval(() => { if (page === "wallpaper" && !document.hidden) wallClock(); }, 5000);

  /** The big picture: a new wallpaper fades in over the last one. */
  function wallHero() {
    const box = $("#wvLayers");
    if (!box) return;
    const src = wallNow?.src || "", cur = box.lastElementChild;
    if ((cur?.getAttribute("src") || "") === src) return;
    if (!src) { box.innerHTML = ""; return; }
    const img = new Image(), n = ++wallHeroBusy;
    img.alt = ""; img.draggable = false; img.src = src;
    img.decode().catch(() => { }).then(() => {
      if (n !== wallHeroBusy || !box.isConnected) return;
      box.append(img);
      setTimeout(() => { while (box.children.length > 1) box.firstElementChild.remove(); }, 1100);
    });
    const refl = $("#wvReflect"); if (refl) refl.src = src;
  }
  /** Download names ("some-game-4k-wallpaper-site.com-34@5@s") shown as plain words. */
  const wallTitle = n => {
    if (/\s/.test(n) || !/[-_]/.test(n)) return n;
    const t = n.replace(/[-_]?\w+\.(com|net|org|io)\b.*$/i, "").replace(/[-_]+/g, " ").replace(/\b(wallpapers?|[248]k|u?hd|\d{3,4}x\d{3,4})\b/gi, "").replace(/\s+/g, " ").trim();
    return t ? t[0].toUpperCase() + t.slice(1) : n;
  };
  /** The wallpaper's colours worth offering: lifted to read on black, with no two alike. */
  function wallSwatches(w) {
    const rgb = h => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }, out = [], used = [rgb(w.auto)];
    for (const h of w.palette) {
      let v = rgb(h);
      const mx = Math.max(...v, 1); if (mx < 190) v = v.map(x => x * 190 / mx);
      for (let i = 0; i < 24 && v[0] * .299 + v[1] * .587 + v[2] * .114 < 115; i++) v = v.map(x => x + (255 - x) * .1);
      if (used.every(u => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) > 42)) { used.push(v); out.push(rgbHex(v)); }
    }
    // A plain picture gets neighbouring shades of its main colour too, so there's always a choice.
    const [r, g, b] = used[0].map(x => x / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
    const hue = !d ? 260 : 60 * (mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d), sat = Math.max(.45, Math.min(.85, d ? d / (1 - Math.abs(2 * l - 1)) : 0));
    for (const deg of [35, -35, 80, 180, -80]) {
      if (out.length >= 5) break;
      const v = [0, 8, 4].map(n => { const k = (n + (hue + deg + 720) / 30) % 12; return 255 * (.64 - sat * .36 * Math.max(-1, Math.min(k - 3, 9 - k, 1))); });
      if (used.every(u => Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) > 42)) { used.push(v); out.push(rgbHex(v)); }
    }
    const pick = state.wallPick?.[w.id];
    if (pick && !out.includes(pick)) out.push(pick);
    return out;
  }
  function drawWall() {
    const hero = $("#wvHero");
    if (!hero) return;
    const s = state.settings, w = wallNow;
    wallHero();
    wallClock();
    wallGlow();
    hero.classList.toggle("none", !w);
    const fav = wallList.find(x => x.key === w?.id);
    $("#wvName").innerHTML = w ? `<small>On your desktop now</small><h1>${esc(wallTitle(w.name).split(" - ").pop())}</h1><p>${w.name.includes(" - ") ? esc(w.name.split(" - ").slice(0, -1).join(" - ")) + " · " : ""}${w.width} × ${w.height}</p>`
      : "<small>Your desktop</small><h1>No picture set</h1><p>Drop one in to get started</p>";
    $("#wvActs").innerHTML = `${fav ? `<button class="btn glass round ${fav.fav ? "on" : ""}" data-act="wlfav" data-v="${esc(fav.key)}" title="Favourite">${HEART}</button>` : ""}
      <button class="btn glass round" data-act="wlprev" title="Previous" ${wallList.length < 2 ? "disabled" : ""}><svg class="line" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
      <button class="btn glass round" data-act="wlnext" title="Next" ${wallList.length < 2 ? "disabled" : ""}><svg class="line" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
      <button class="btn glass" data-act="wlshuffle">${lineIc("dice")} Shuffle</button><button class="btn white" data-act="wladd">${lineIc("plus")} Add</button>`;
    const pick = state.wallPick?.[w?.id] || "";
    $("#wvPanels").innerHTML = `<section class="wv-panel"><h3>Colours</h3><p>Pick the one Rook should wear</p>
        <div class="wv-pal">${(w ? [w.auto, ...wallSwatches(w)] : []).map((c, i) => `<button class="${(i ? pick === c : !pick) ? "on" : ""}" style="--s:${c}" title="${i ? c : "Automatic"}" data-act="wlpick" data-v="${i ? c : ""}">${i ? "" : "<em>Auto</em>"}</button>`).join("")}</div></section>
      <section class="wv-panel"><h3>Light</h3><p>How strongly your wallpaper glows behind the app</p>
        <label class="wv-slide"><input type="range" id="wvGlow" min="0" max="100" value="${s.wallGlow ?? 55}" style="--v:${s.wallGlow ?? 55}%" ${s.ambient ? "" : "disabled"} aria-label="Glow strength"><b id="wvGlowNum">${s.ambient ? (s.wallGlow ?? 55) + "%" : "Off"}</b></label>
        <div class="wv-sw"><span>Theme the whole app</span><button class="switch ${s.wallTheme ? "on" : ""}" data-act="walltheme" aria-label="Theme the whole app"></button></div></section>
      <section class="wv-panel"><h3>Rotation</h3><p>${wallList.some(x => x.fav) ? "Picks from your favourites" : "Picks from everything. Favourite some to narrow it down"}, while Rook is open</p>
        <div class="seg wv-rot">${[[0, "Off"], [30, "30 min"], [60, "Hour"], [1440, "Day"]].map(([m, l]) => `<button class="${(s.wallRotate || 0) === m ? "on" : ""}" data-act="wlrotate" data-v="${m}">${l}</button>`).join("")}</div></section>`;
  }

  // ------------------------------ pictures from games
  async function loadWallArt() {
    const [f, chart] = await Promise.all([getJson(`https://store.steampowered.com/api/featuredcategories?cc=${cc()}&l=english`, 3600).catch(() => ({})), loadLibrary()]);
    const mine = libraryGames().filter(g => g.source === "steam" && g.appid).sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 8).map(g => g.appid);
    const top = [...new Set([...(f.top_sellers?.items || []), ...(f.specials?.items || [])].map(x => x.id))].filter(x => !mine.includes(x));
    const games = await getItems([...mine, ...top.slice(0, 24)]);
    const ok = new Set((await getItems(top.slice(0, 24), true)).map(x => x.appid));
    const shots = async (id, n) => {
      try {
        const d = (await getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=${cc()}&l=english`, 7 * 86400))[id]?.data;
        // Only ones big enough for a desktop; the first is often a poster, so it comes last.
        const big = (d?.screenshots || []).filter(s => /1920x1080/.test(s.path_full));
        return [...big.slice(1), ...big.slice(0, 1)].slice(0, n).map(s => ({ name: d.name, thumb: s.path_thumbnail, full: s.path_full }));
      } catch { return []; }
    };
    const a = (await Promise.all(mine.map(id => shots(id, mine.length < 4 ? 4 : 2)))).flat();
    const b = (await Promise.all(top.filter(id => ok.has(id)).slice(0, 14).map(id => shots(id, 1)))).flat();
    return { mine: a, top: b };
  }
  async function drawWallArt() {
    if (!wallArt) {
      wallArtLoading ||= loadWallArt().then(r => (wallArt = r)).catch(e => { console.warn(e); }).finally(() => (wallArtLoading = null));
      await wallArtLoading;
    }
    const box = $("#wvArt");
    if (!box || page !== "wallpaper") return;
    const row = (title, sub, list, kind) => list.length ? `<div class="sec">${sectionHead(kind === "mine" ? "library" : "sparkle", title, `<span class="sub">${sub}</span>`)}<div class="wv-row">${list.map((x, i) => `<button class="wv-art" draggable="true" data-nav data-act="wlshow" data-kind="${kind}" data-v="${i}"><img src="${pxe(x.thumb)}" alt="" loading="lazy" draggable="false"><b>${esc(x.name)}</b></button>`).join("")}</div></div>` : "";
    box.innerHTML = wallArt ? row("From your games", "Moments from what you play", wallArt.mine, "mine") + row("Popular right now", "Scenes from games everyone's playing", wallArt.top, "top") : "";
  }
  /** Full-screen look at a picture before you use it. */
  function wallLook(kind, i) {
    const list = wallArt?.[kind] || [], x = list[(i + list.length) % list.length];
    if (!x) return;
    wallShow = { kind, i: (i + list.length) % list.length };
    let v = $("#wvLook");
    if (!v) { v = document.createElement("div"); v.id = "wvLook"; v.className = "wv-look"; document.body.append(v); }
    const d = new Date();
    v.innerHTML = `<img class="soft" src="${pxe(x.thumb)}" alt=""><img class="full" src="${pxe(x.full)}" alt="">
      <div class="wv-clock"><b>${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false })}</b><span>${d.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</span></div>
      <button class="wv-look-x" data-act="wllookclose" title="Close"><svg class="line" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      <div class="wv-look-bar"><button class="btn glass round" data-act="wllook" data-v="-1" title="Previous"><svg class="line" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
        <div><small>${kind === "mine" ? "From your games" : "Popular right now"}</small><b>${esc(x.name)}</b></div>
        <button class="btn glass" data-act="wlsave">Save</button><button class="btn white" data-act="wlset">Set as wallpaper</button>
        <button class="btn glass round" data-act="wllook" data-v="1" title="Next"><svg class="line" viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button></div>`;
  }
  const wallLookClose = () => { $("#wvLook")?.remove(); wallShow = null; };
  const wallWeb = x => rpc("wallpaperWeb", { url: x.full, name: x.name });
  async function wallTake(x, use) {
    toast(use ? "Setting your wallpaper" : "Saving", x.name, x.thumb, "wall");
    wallLookClose();
    await wallDo(async () => { const k = await wallWeb(x); if (use) await rpc("wallpaperUse", { wall: k }); });
  }
  document.addEventListener("keydown", e => {
    if (!wallShow) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); wallLookClose(); }
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); e.stopImmediatePropagation(); wallLook(wallShow.kind, wallShow.i + (e.key === "ArrowLeft" ? -1 : 1)); }
  }, true);

  // ------------------------------ drag and drop
  const PIC = /\.(jpe?g|png|bmp|webp|jfif)$/i;
  const toB64 = f => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] || ""); r.onerror = () => rej(new Error("Couldn't read " + f.name)); r.readAsDataURL(f); });
  async function wallDropFiles(files) {
    const pics = files.filter(f => /^image\//.test(f.type) || PIC.test(f.name)).slice(0, 40), keys = [], failed = [];
    if (!pics.length) return toast("That isn't a picture", "Drop a JPG, PNG, BMP or WebP", "", "wall");
    if (wallMax && wallList.length >= wallMax && pics.length > 1) return toast("Your library is full", "Remove a wallpaper to add another. Nothing was removed", "", "wall");
    toast(pics.length > 1 ? `Adding ${pics.length} pictures` : "Adding your picture", "", "", "wall");
    await wallDo(async () => {
      // Files from your PC are opened by the app itself; a picture dragged out of a browser is read here.
      let got = [];
      if (host?.postMessageWithAdditionalObjects) {
        try {
          const id = String(nextId++), reply = new Promise((resolve, reject) => waiting.set(id, { resolve, reject }));
          host.postMessageWithAdditionalObjects({ id, cmd: "wallpaperFiles", count: pics.length }, pics);
          got = await reply || [];
        } catch (e) { console.warn(e); }
      }
      for (let i = 0; i < pics.length; i++) {
        const r = got[i];
        if (r?.key) { keys.push(r.key); continue; }
        if (r?.error) { failed.push(r.error); continue; }
        if (pics[i].size > 40e6) { failed.push("That picture is too big"); continue; }
        try { keys.push(await rpc("wallpaperBytes", { name: pics[i].name, data: await toB64(pics[i]) })); } catch (e) { failed.push(e.message); }
      }
      if (wallFolder !== "all") await Promise.all(keys.map(wall => rpc("wallpaperEdit", { wall, folder: wallFolder })));
      // One picture goes straight on the desktop; several are just added.
      if (keys.length === 1 && pics.length === 1) await rpc("wallpaperUse", { wall: keys[0] });
      wallMood = "all";
    });
    if (failed.length) toast(failed.length === 1 ? "Couldn't add a picture" : `Couldn't add ${failed.length} pictures`, failed[0], "", "bolt");
    else if (keys.length === 1) toast("On your desktop", pics[0].name, "", "check");
    else toast(`${keys.length} pictures added`, "They're in Your wallpapers", "", "check");
  }
  const dragLayer = document.createElement("div");
  dragLayer.className = "wv-drop"; dragLayer.hidden = true;
  document.body.append(dragLayer);
  let dragIdle = 0, pfpIdle = 0;
  const wallDragEnd = () => { clearTimeout(dragIdle); dragLayer.hidden = true; dragLayer.innerHTML = ""; delete dragLayer.dataset.mode; wallDrag = null; document.body.classList.remove("wv-dragging"); };
  function wallDragOpen(mode) {
    if (dragLayer.dataset.mode === mode) return;
    dragLayer.dataset.mode = mode;
    dragLayer.hidden = false;
    document.body.classList.add("wv-dragging");
    if (mode === "files") dragLayer.innerHTML = `<div class="wv-drop-card"><span>${lineIc("plus")}</span><b>Drop to add</b><small>One picture goes on your desktop. Drop several to save them all.</small></div>`;
    else {
      const x = wallList.find(i => i.key === wallDrag?.key), now = x && x.key === wallNow?.id;
      dragLayer.innerHTML = `<div class="wv-dock">${now ? "" : `<div data-zone="use">${lineIc("desktop")}<b>Put on my desktop</b></div>`}${wallDrag?.art ? `<div data-zone="save">${lineIc("plus")}<b>Save</b></div>` : `<div data-zone="fav">${HEART}<b>${x?.fav ? "Unfavourite" : "Favourite"}</b></div>${now ? "" : `<div data-zone="bin"><svg class="line" viewBox="0 0 24 24"><path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/></svg><b>Remove</b></div>`}`}</div>`;
    }
  }
  const isFiles = e => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  document.addEventListener("dragstart", e => {
    const tile = e.target.closest?.(".wv-tile"), art = e.target.closest?.(".wv-art");
    if (tile) wallDrag = { key: tile.dataset.key };
    else if (art) wallDrag = { art: wallArt?.[art.dataset.kind]?.[+art.dataset.v] };
    else return;
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData("text/plain", "");
    const pic = (tile || art).querySelector("img");
    if (pic) e.dataTransfer.setDragImage(pic, pic.clientWidth / 2, pic.clientHeight / 2);
    setTimeout(() => wallDrag && wallDragOpen("tile"), 0);
  });
  document.addEventListener("dragover", e => {
    if (!wallDrag && !isFiles(e)) return;
    // Without this, dropping a file would replace the whole app with that file.
    e.preventDefault();
    if (!wallDrag) {
      const pfp = pfpTarget(e); document.body.classList.toggle("pfp-drag", pfp);
      if (pfp) { e.dataTransfer.dropEffect = "copy"; clearTimeout(pfpIdle); pfpIdle = setTimeout(() => document.body.classList.remove("pfp-drag"), 300); return; }
      if (page !== "wallpaper") { e.dataTransfer.dropEffect = "none"; return; }
      e.dataTransfer.dropEffect = "copy";
      wallDragOpen("files");
      clearTimeout(dragIdle); dragIdle = setTimeout(wallDragEnd, 500);
    } else {
      const z = e.target.closest?.("[data-zone], [data-folder-drop]");
      [...$$("[data-zone]", dragLayer), ...$$(".wv-folder")].forEach(x => x.classList.toggle("over", x === z));
      $("#wvHero")?.classList.toggle("over", !!e.target.closest?.("#wvHero"));
      e.dataTransfer.dropEffect = z || e.target.closest?.("#wvHero") ? "copy" : "none";
    }
  });
  document.addEventListener("drop", e => {
    if (!wallDrag && !isFiles(e)) return;
    e.preventDefault();
    document.body.classList.remove("pfp-drag");
    if (!wallDrag && isFiles(e) && pfpTarget(e)) { const f = e.dataTransfer.files[0]; if (f) pfpOpen(f); return; }
    const folderDrop = e.target.closest?.("[data-folder-drop]")?.dataset.folderDrop;
    const drag = wallDrag, zone = e.target.closest?.("[data-zone]")?.dataset.zone || (e.target.closest?.("#wvHero") ? "use" : ""), files = drag ? [] : [...e.dataTransfer.files];
    $("#wvHero")?.classList.remove("over");
    wallDragEnd();
    if (!drag) { if (page === "wallpaper" && files.length) wallDropFiles(files); return; }
    if (folderDrop && !drag.art) { wallDo(() => rpc("wallpaperEdit", { wall: drag.key, folder: folderDrop })); return; }
    if (!zone) return;
    if (drag.art) return wallTake(drag.art, zone === "use");
    if (zone === "use") wallPut(drag.key);
    else if (zone === "fav") wallFav(drag.key);
    else if (zone === "bin") wallDo(() => rpc("wallpaperForget", { wall: drag.key }));
  });
  document.addEventListener("mousemove", e => { if (wallDrag && !e.buttons) wallDragEnd(); });
  document.addEventListener("dragend", () => { $("#wvHero")?.classList.remove("over"); wallDragEnd(); });
  const wallFav = key => wallDo(() => rpc("wallpaperEdit", { wall: key, fav: !wallList.find(x => x.key === key)?.fav }));
  function wallRename(key) {
    const x = wallList.find(i => i.key === key);
    if (!x) return;
    modal(`<h2>Edit wallpaper</h2><label class="wv-field">Name</label><input class="pe-in" id="wvRename" maxlength="80" value="${esc(x.name)}" spellcheck="false"><label class="wv-field">Collection</label><div class="wv-move" id="wvMoveFolder">${wallFolders.map(n => `<button class="${n === (x.folder || "Unsorted") ? "on" : ""}" data-act="wlmove" data-v="${esc(n)}">${esc(n)}</button>`).join("")}</div><div class="pick-foot"><div class="grow"></div><button class="btn accent small" data-act="wlnamego" data-v="${esc(key)}">Save</button></div>`);
    const i = $("#wvRename"); i.focus(); i.select();
    i.addEventListener("keydown", e => { if (e.key === "Enter") $("[data-act=wlnamego]").click(); });
  }
  document.addEventListener("input", e => {
    if (e.target.id === "wallSearch") { wallSearch = e.target.value; drawWallList(); return; }
    if (e.target.id !== "wvGlow") return;
    state.settings.wallGlow = +e.target.value;
    $("#wvGlowNum").textContent = e.target.value + "%"; e.target.style.setProperty("--v", e.target.value + "%");
    wallGlow();
    save();
  });
  // The picture leans a little towards the mouse.
  let leanAt = 0;
  document.addEventListener("mousemove", e => {
    if (page !== "wallpaper" || leanAt || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    leanAt = requestAnimationFrame(() => {
      leanAt = 0;
      const h = $("#wvHero");
      if (!h) return;
      const r = h.getBoundingClientRect(), x = Math.max(-.5, Math.min(.5, (e.clientX - r.left) / r.width - .5)), y = Math.max(-.5, Math.min(.5, (e.clientY - r.top) / r.height - .5));
      h.style.setProperty("--px", (-x * 26).toFixed(1) + "px");
      h.style.setProperty("--py", (-y * 18).toFixed(1) + "px");
    });
  });

  // Changing your wallpaper changes the app with it.
  // (Off this tab it still looks now and then, so every wallpaper you use is remembered.)
  let wallTick = 0;
  setInterval(async () => {
    const every = state.settings.wallRotate || 0;
    if (every && !wallSwitching && now() - (state.settings.wallRotAt || 0) > every * 60000) { state.settings.wallRotAt = now(); save(); if (!wallList.length) await checkWall(); await wallRandom(true); }
    const watching = !document.hidden && (page === "wallpaper" || state.settings.wallTheme);
    if (!watching && wallTick++ % 5) return;
    if (!await checkWall()) return;
    applyWall();
    if (page === "wallpaper") { drawWall(); drawWallList(); }
    const glow = $("#glowImg"), src = glow.getAttribute("src") || "";
    if (page === "wallpaper" || glow.hidden || src.startsWith("/wallpaper")) setGlow("");
  }, 3000);

  // ------------------------------------------------------------------ library (this PC)

  let installed = [], libraryLoaded = null, desktopNames = new Set(), installedApps = null;
  const loadLibrary = force => (!libraryLoaded || force ? (libraryLoaded = rpc("library").then(l => (installed = l || [])).catch(() => (installed = []))) : libraryLoaded);
  const refreshDesktop = () => rpc("desktopList").then(l => (desktopNames = new Set(l))).catch(() => { });
  function libraryGames() {
    const out = new Map();
    for (const g of installed) out.set(g.key, { ...g, lastPlayed: Math.max(g.lastPlayed || 0, state.recent[g.key] || 0) });
    for (const g of state.manual) out.set(g.key, { ...g, source: "exe", installed: true, lastPlayed: Math.max(g.lastPlayed || 0, state.recent[g.key] || 0) });
    for (const id of state.saved) {
      const key = "steam:" + id;
      if (!out.has(key)) out.set(key, { key, source: "steam", appid: id, name: items.get(id)?.name || "Steam game", installed: false, minutes: 0, lastPlayed: 0, saved: true });
    }
    return [...out.values()].filter(g => !state.hidden.includes(g.key)).map(g => ({ ...g, artId: g.appid || state.art[g.key] || 0 }));
  }
  async function matchArt(games) {
    const todo = games.filter(g => !g.appid && state.art[g.key] === undefined).slice(0, 12);
    for (const g of todo) {
      try {
        const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(g.name)}&cc=${cc()}&l=english`, 7 * 86400);
        state.art[g.key] = r.items?.[0]?.id || 0;
      } catch { state.art[g.key] = 0; }
    }
    if (todo.length) save();
  }
  async function launch(g) {
    try {
      await rpc("launch", { game: g });
      state.recent[g.key] = now();
      save();
      const it = items.get(g.artId);
      toast("Launching " + g.name, g.source === "steam" ? "Starting through Steam" : g.source === "epic" ? "Starting through Epic Games" : "Have fun", it ? coverUrl(it) : "", "play");
    } catch (e) { toast("Couldn't start " + g.name, e.message, "", "bolt"); }
  }
  /** Colours the Launch button with the most vivid colour in the game's cover. */
  function themeLaunch(btn, urls) {
    urls = [].concat(urls).filter(Boolean);
    const url = urls.shift();
    if (!btn || !url) return;
    const next = () => themeLaunch(btn, urls);
    const img = new Image();
    img.onerror = next;
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 36;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 36, 36);
        const d = g.getImageData(0, 0, 36, 36).data;
        const buckets = new Map();
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
          const sat = mx ? (mx - mn) / mx : 0, lum = mx / 255;
          if (lum < .22 || sat < .28) continue;
          const k = (r >> 5) << 6 | (gg >> 5) << 3 | (b >> 5), w = sat * sat * lum;
          const e = buckets.get(k) || { r: 0, g: 0, b: 0, w: 0 };
          e.r += r * w; e.g += gg * w; e.b += b * w; e.w += w; buckets.set(k, e);
        }
        const best = [...buckets.values()].sort((a, b) => b.w - a.w)[0];
        if (!best || best.w < 2) return next();
        let [r, gg, b] = [best.r / best.w, best.g / best.w, best.b / best.w];
        // Lift dark colours so the button still pops on the dark page.
        const mx = Math.max(r, gg, b); if (mx < 170) { const f = 170 / mx; r *= f; gg *= f; b *= f; }
        r = Math.min(255, r) | 0; gg = Math.min(255, gg) | 0; b = Math.min(255, b) | 0;
        const light = (r * .299 + gg * .587 + b * .114) > 160;
        btn.style.setProperty("--game", `${r},${gg},${b}`);
        btn.style.color = light ? "#000" : "#fff";
        btn.classList.add("themed");
      } catch { }
    };
    img.src = px(url);
  }
  /** Top sellers that share this game's main Steam tags. */
  async function similarGames(id, d) {
    try {
      const input = { ids: [{ appid: id }], context: { language: "english", country_code: cc().toUpperCase() }, data_request: { include_tag_count: 6 } };
      const r = await getJson("https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=" + encodeURIComponent(JSON.stringify(input)), 7 * 86400);
      const it = r.response?.store_items?.[0] || {};
      const tags = (it.tags || []).sort((a, b) => (b.weight || 0) - (a.weight || 0)).map(t => t.tagid).concat(it.tagids || []).filter((v, i, a) => v && a.indexOf(v) === i);
      let ids = [];
      if (tags.length >= 2) ids = await searchList({ tags: tags.slice(0, 2).join(","), filter: "topsellers", category1: 998 }, 16, 86400);
      if (ids.filter(x => x !== id).length < 4 && tags.length) ids = ids.concat(await searchList({ tags: tags[0], filter: "topsellers", category1: 998 }, 16, 86400));
      if (!ids.length && d?.genres?.length) ids = await searchList({ term: d.genres[0].description, filter: "topsellers", category1: 998 }, 16, 86400);
      const list = await getItems(ids.filter(x => x !== id), true);
      return list.filter(x => x.name !== d?.name).slice(0, 6);
    } catch (e) { console.warn(e); return []; }
  }
  const simPrice = it => it.is_free ? "Free to play" : it.best_purchase_option?.formatted_final_price || (it.release?.is_coming_soon ? "Coming soon" : (it.reviews?.summary_filtered?.review_score_label || ""));
  // The tab bar slides away while scrolling down and comes back on the way up.
  {
    let lastTop = 0;
    $("#page").addEventListener("scroll", e => {
      const el = e.currentTarget, y = el.scrollTop, dy = y - lastTop;
      lastTop = y;
      if (!state.settings.autoHideTop || el.scrollHeight - el.clientHeight < 200) { document.body.classList.remove("hide-top"); return; }
      if (y < 60 || dy < -6) document.body.classList.remove("hide-top");
      else if (dy > 6 && y > 120) document.body.classList.add("hide-top");
    }, { passive: true });
  }

  // ------------------------------------------------------------------ favourites, recently viewed, notes

  const isFav = k => state.favs.some(f => f.k === k);
  const favButton = (k, name, cover, pg, arg) => `<button class="btn glass round fav ${isFav(k) ? "on" : ""}" data-act="fav" data-k="${esc(k)}" data-name="${esc(name)}" data-cover="${esc(cover || "")}" data-pg="${pg}" data-arg="${esc(String(arg))}" title="Favourite">${lineIc("heart")}</button>`;
  function toggleFav(t) {
    const k = t.dataset.k, on = isFav(k);
    state.favs = on ? state.favs.filter(f => f.k !== k) : [{ k, name: t.dataset.name, cover: t.dataset.cover, page: t.dataset.pg, arg: t.dataset.arg }, ...state.favs];
    save();
    t.classList.toggle("on", !on);
    t.classList.remove("pop"); void t.offsetWidth; t.classList.add("pop");
    toast(on ? "Removed from favourites" : "Added to favourites", t.dataset.name, t.dataset.cover, "heart");
  }
  function remember(entry) {
    state.viewed = [entry, ...state.viewed.filter(v => v.k !== entry.k)].slice(0, 14);
    save();
  }
  function openRef(f) { if (f) go(f.page, f.page === "app" ? +f.arg : f.arg); }
  const noteBox = k => `<div class="box"><h3>${ic("note", "ico-s")} Your notes</h3><textarea class="notes" data-note="${esc(k)}" placeholder="Builds, codes, where you left off..." spellcheck="false">${esc(state.notes[k] || "")}</textarea></div>`;
  document.addEventListener("input", e => { const k = e.target.dataset?.note; if (k) { if (e.target.value.trim()) state.notes[k] = e.target.value; else delete state.notes[k]; save(); } });

  // ------------------------------------------------------------------ Steam news on game pages

  const cleanNews = x => String(x || "").replace(/<[^>]+>/g, " ").replace(/\[\/?[^\]]+\]/g, " ").replace(/\{STEAM_CLAN_IMAGE\}\S*/g, "").replace(/https?:\/\/\S+/g, "").replace(/\s+/g, " ").trim().slice(0, 220);
  async function steamNews(id, ok) {
    try {
      const r = await getJson(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=6&maxlength=400&format=json`, 3 * 3600);
      // Steam mixes in posts in other languages; keep the ones written in English (mostly Latin letters).
      const latin = x => { const letters = String(x || "").replace(/[^\p{L}]/gu, ""); return !letters || (letters.match(/[A-Za-z]/g) || []).length / letters.length > .8; };
      const box = $("#news"), list = (r.appnews?.newsitems || []).filter(n => /^https:/.test(n.url) && latin(n.title) && latin(cleanNews(n.contents))).slice(0, 4);
      if (!ok() || !box || !list.length) return;
      box.hidden = false;
      box.querySelector(".news-list").innerHTML = list.map(n => `<button class="news" data-act="open" data-url="${esc(n.url)}"><div><b>${esc(n.title)}</b><span>${esc(n.feedlabel || "News")} · ${new Date(n.date * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span><p>${esc(cleanNews(n.contents))}</p></div>${lineIc("ext")}</button>`).join("");
    } catch { }
  }

  // ------------------------------------------------------------------ console artwork

  /** Wide, sharp artwork for a console game's page: its trailer's frame, or (when blurring is on) the box art blurred. */
  function conHero(cover, trailers) {
    const yt = trailers.find(t => t.yt)?.yt;
    if (!state.settings.blurHero && yt) return `<div class="d-hero"><img class="bg" src="${pxe(`https://i.ytimg.com/vi/${yt}/maxresdefault.jpg`)}" onerror="if(this.src.indexOf('maxresdefault')>0)this.src=this.src.replace('maxresdefault','hqdefault')"></div>`;
    const amount = state.settings.blurHero ? 40 : 14;
    return `<div class="d-hero">${cover ? `<img class="bg" src="${pxe(cover)}" style="filter:blur(${amount}px) saturate(1.4);transform:scale(1.3);opacity:.7">` : ""}</div>`;
  }
  /** Box art for a game Wikipedia has no picture of: its Steam page, else the Microsoft Store. */
  async function coverFor(title) {
    const simple = x => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    try {
      const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(title)}&cc=${cc()}&l=english`, 7 * 86400);
      const hit = (r.items || []).find(x => simple(x.name) === simple(title));
      if (hit) { const [it] = await getItems([hit.id]); if (it && (coverUrl(it) || headerUrl(it))) return coverUrl(it) || headerUrl(it); }
    } catch { }
    try {
      const r = await getJson(`https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=GB&languages=en-GB&query=${encodeURIComponent(title)}&productFamilyNames=Games`, 7 * 86400);
      const ps = (r.Results || []).flatMap(x => x.Products || []);
      const safe = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const edition = new RegExp(`^${safe}(\\s*[:\\-–(]|\\s+for\\b|\\s+(standard|deluxe|ultimate|gold|complete|definitive|premium|game of the year|goty|remastered)\\b|$)`, "i");
      const hit = ps.find(p => simple(p.Title) === simple(title)) || ps.find(p => edition.test(p.Title || ""));
      if (hit) { const [x] = await xboxProducts([hit.ProductId]); return x?.cover || msImg(hit.Icon); }
    } catch { }
    return "";
  }

  // ------------------------------------------------------------------ deals: wishlist and free games

  const priceOf = it => it?.best_purchase_option || null;
  async function wishlistDeals(ok) {
    const ids = state.saved.filter(id => !libraryGames().some(g => g.appid === id && g.installed));
    if (!ids.length) return;
    const list = await getItems(ids);
    const el = $("#dealWish");
    if (!ok() || !el || !list.length) return;
    list.sort((a, b) => (priceOf(b)?.discount_pct || 0) - (priceOf(a)?.discount_pct || 0));
    el.innerHTML = `<div class="sec">${sectionHead("bookmark", "Your wishlist", `<span class="sub">Games you saved, at today's Steam price</span>`)}${strip("dw", list.map(it => {
      const p = priceOf(it);
      return steamCard(it, p?.discount_pct ? `<span class="badge">-${p.discount_pct}%</span>` : "", esc(it.is_free ? "Free" : p?.formatted_final_price || (it.release?.is_coming_soon ? "Coming soon" : "")));
    }).join(""))}</div>`;
  }
  async function freeGames(ok) {
    try {
      const list = await getJson("https://www.gamerpower.com/api/giveaways?platform=pc&type=game", 3 * 3600);
      const el = $("#dealFree");
      if (!ok() || !el || !Array.isArray(list) || !list.length) return;
      const name = g => g.title.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s*Giveaway\s*$/i, "").trim();
      const store = g => (g.platforms || "").split(",").map(x => x.trim()).find(x => x && x !== "PC") || "PC";
      const ends = g => /\d{4}-/.test(g.end_date || "") ? "until " + new Date(g.end_date.replace(" ", "T")).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "while it lasts";
      el.innerHTML = `<div class="sec">${sectionHead("gift", "Free to keep", `<span class="sub">PC games being given away right now, via GamerPower</span>`)}${strip("dfree", list.slice(0, 20).map(g => card({
        act: "open", attrs: `data-url="${esc(g.open_giveaway_url)}"`, cover: "", wide: g.image || g.thumbnail, name: name(g),
        badge: '<span class="badge free">FREE</span>', sub: `<span class="price-line">${g.worth && g.worth !== "N/A" ? `<s>${esc(g.worth)}</s> · ` : ""}${esc(store(g))} · ${esc(ends(g))}</span>` })).join(""))}</div>`;
    } catch (e) { console.warn(e); }
  }
  async function saleAlerts() {
    const today = new Date().toDateString();
    if (state.saleSeen === today || !state.saved.length) return;
    try {
      const list = (await getItems(state.saved)).filter(it => priceOf(it)?.discount_pct > 0);
      state.saleSeen = today; save();
      list.slice(0, 2).forEach((it, i) => setTimeout(() => toast(`${it.name} is on sale`, `-${priceOf(it).discount_pct}% · ${priceOf(it).formatted_final_price || ""}`, coverUrl(it) || headerUrl(it), "deals"), i * 4500));
    } catch { }
  }

  // ------------------------------------------------------------------ library extras

  function surprise() {
    const pool = libraryGames().filter(g => g.installed);
    if (!pool.length) { toast("Nothing installed yet", "Install a game first", "", "dice"); return; }
    const pick = pool[Math.floor(Math.random() * pool.length)];
    const art = g => { const it = items.get(g.artId); return (it && (coverUrl(it) || headerUrl(it))) || g.cover || ""; };
    modal(`<div class="roulette"><div class="r-art"><img id="rImg" alt=""></div><h2 id="rName"> </h2><p class="muted" id="rSub">Picking something to play...</p>
      <div class="row-btns" id="rBtns"><button class="btn accent" data-act="play" data-key="${esc(pick.key)}">${ic("play")} Play</button>${pick.artId ? `<button class="btn glass" data-act="app" data-id="${pick.artId}">Game page</button>` : ""}<button class="btn glass" data-act="surprise">${lineIc("dice")} Spin again</button></div></div>`);
    let i = 0, delay = 55;
    const spins = Math.min(16, 6 + pool.length * 2);
    const step = () => {
      if (!$("#rImg")) return;
      const g = i >= spins ? pick : pool[(i + Math.floor(Math.random() * pool.length)) % pool.length];
      $("#rImg").src = px(art(g));
      $("#rName").textContent = g.name;
      if (i >= spins) { $("#rSub").textContent = `${hours(g.minutes)} played` + (g.lastPlayed ? ` · last played ${ago(g.lastPlayed)}` : " · not played yet"); $(".roulette").classList.add("done"); tick(1500, .09, .06); return; }
      tick(700 + Math.random() * 300, .03, .03);
      i++; delay *= 1.17; setTimeout(step, delay);
    };
    step();
  }
  function statsSheet() {
    const lib = libraryGames(), inst = lib.filter(g => g.installed);
    const total = lib.reduce((n, g) => n + (g.minutes || 0), 0), size = inst.reduce((n, g) => n + (g.size || 0), 0);
    const top = [...lib].filter(g => g.minutes).sort((a, b) => b.minutes - a.minutes).slice(0, 6), max = top[0]?.minutes || 1;
    const week = lib.filter(g => g.lastPlayed && now() - g.lastPlayed < 7 * 864e5).length;
    modal(`<h2>Your stats</h2><p class="muted" style="margin:0 0 16px">Across every game Rook can see on this PC</p>
      <div class="stat-tiles"><div><b>${hours(total)}</b><span>played in total</span></div><div><b>${inst.length}</b><span>games installed</span></div><div><b>${(size / 1073741824).toFixed(0)} GB</b><span>on disk</span></div><div><b>${week}</b><span>played this week</span></div></div>
      ${top.length ? `<h3 class="stat-h">Most played</h3><div class="stat-bars">${top.map((g, i) => { const it = items.get(g.artId); return `<div class="sb"><img src="${pxe((it && headerUrl(it)) || g.cover || "")}" onerror="this.style.visibility='hidden'"><div class="sb-main"><div class="sb-top"><b>${esc(g.name)}</b><span>${hours(g.minutes)}</span></div><div class="sb-bar"><i style="width:${(g.minutes / max * 100).toFixed(1)}%;animation-delay:${i * 60}ms"></i></div></div></div>`; }).join("")}</div>` : '<p class="muted">Play something and it shows up here.</p>'}
      <div class="actions"><button data-act="close" style="text-align:center;font-weight:700">Done</button></div>`);
  }

  // ------------------------------------------------------------------ jump to anything (Ctrl+K) and shortcuts

  function palette() {
    modal(`<div class="palette"><label class="pal-in">${ic("search")}<input id="palQ" placeholder="Jump to a game, app or page" autocomplete="off" spellcheck="false"><kbd>Esc</kbd></label><div class="pal-list" id="palList"></div></div>`);
    $("#modal").classList.add("top");
    const input = $("#palQ");
    let sel = 0, rows = [];
    const run = () => {
      const q = input.value.trim().toLowerCase();
      const starts = r => (q && r.t.toLowerCase().startsWith(q) ? 0 : 1);
      rows = [
        ...TABS.map(([id, l]) => ({ ico: ic(id), t: l, s: "Page", go: () => go(id) })),
        ...libraryGames().map(g => { const it = items.get(g.artId); return { img: (it && headerUrl(it)) || g.cover, t: g.name, s: g.installed ? "In your library · Enter to launch" : "In your library", go: () => (g.installed ? launch(g) : g.artId && go("app", g.artId)) }; }),
        ...state.favs.map(f => ({ img: f.cover, t: f.name, s: "Favourite", go: () => openRef(f) })),
        ...APPS.map(a => ({ img: needsTile(a) ? "" : appIcon(a), ico: needsTile(a) ? appTile(a) : "", t: a.name, s: "App · " + a.cat, go: () => go("appinfo", a.name) })),
      ].filter(r => !q || r.t.toLowerCase().includes(q)).sort((a, b) => starts(a) - starts(b)).slice(0, 8);
      if (q.length > 1) rows.push({ ico: ic("store"), t: `Search the store for “${input.value.trim()}”`, s: "Steam and consoles", go: () => { query = input.value.trim(); go("search", query); } });
      sel = Math.max(0, Math.min(sel, rows.length - 1));
      $("#palList").innerHTML = rows.map((r, i) => `<button class="pal-row ${i === sel ? "on" : ""}" data-i="${i}">${r.img ? `<img src="${pxe(r.img)}" onerror="this.style.visibility='hidden'">` : `<span class="pal-ic">${r.ico}</span>`}<div><b>${esc(r.t)}</b><small>${esc(r.s)}</small></div></button>`).join("") || '<p class="muted" style="padding:14px 16px">Nothing found</p>';
    };
    const pickRow = i => { const r = rows[i]; if (!r) return; closeModal(); r.go(); };
    input.addEventListener("input", () => { sel = 0; run(); });
    input.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + rows.length) % Math.max(1, rows.length); run(); $(".pal-row.on")?.scrollIntoView({ block: "nearest" }); }
      else if (e.key === "Enter") { e.preventDefault(); pickRow(sel); }
      else if (e.key === "Escape") closeModal();
    });
    $("#palList").addEventListener("click", e => { const b = e.target.closest(".pal-row"); if (b) pickRow(+b.dataset.i); });
    run();
    input.focus();
  }
  function keysSheet() {
    const k = (keys, what) => `<div class="key-row"><span>${what}</span><span>${keys.map(x => `<kbd>${x}</kbd>`).join(" ")}</span></div>`;
    modal(`<h2>Keyboard shortcuts</h2><div class="keys">
      ${k(["Ctrl", "K"], "Jump to a game, app or page")}${k(["Ctrl", "F"], "Search the store")}${k(["Esc"], "Back, or close a sheet")}${k(["Alt", "←"], "Back")}
      ${k(["←", "→", "↑", "↓"], "Move between games")}${k(["Enter"], "Open")}${k(["Space"], "Play or pause a trailer")}${k(["M"], "Mute a trailer")}${k(["F"], "Trailer full screen")}${k(["?"], "This list")}</div>
      <p class="muted" style="font-size:12.5px">Controllers work too: D-pad to move, A to open, B to go back, bumpers to switch tabs.</p>
      <div class="actions"><button data-act="close" style="text-align:center;font-weight:700">Done</button></div>`);
  }

  // ------------------------------------------------------------------ interface sounds

  let actx = null;
  function tick(freq = 1250, dur = .04, vol = .045) {
    if (!state.settings.sounds) return;
    try {
      actx ||= new AudioContext();
      const o = actx.createOscillator(), g = actx.createGain(), t0 = actx.currentTime;
      o.type = "sine"; o.frequency.setValueAtTime(freq, t0); o.frequency.exponentialRampToValueAtTime(freq * .55, t0 + dur);
      g.gain.setValueAtTime(vol, t0); g.gain.exponentialRampToValueAtTime(.0001, t0 + dur);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + dur + .01);
    } catch { }
  }
  document.addEventListener("click", e => { const t = e.target.closest("[data-act]"); if (t) tick(t.dataset.act === "go" ? 880 : 1250); }, true);
  setInterval(() => { const c = $("#homeClock"); if (c) c.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }, 5000);

  // ------------------------------------------------------------------ consoles: every game on a console

  const allLists = new Map();
  /** Every game on a console, A to Z, from Wikipedia's full lists (and the pages they're split into). */
  async function allGames(p) {
    if (allLists.has(p.id)) return allLists.get(p.id);
    const titles = [];
    const seenPages = new Set();
    let failed = 0;
    // Wikipedia's cached page HTML (the REST feed) is far lighter on their servers than parsing pages through the API.
    const read = async (page, base) => {
      const key = page.replace(/ /g, "_");
      if (seenPages.has(key)) return;
      seenPages.add(key);
      let html = "";
      try { html = await wikiFetch("https://en.wikipedia.org/api/rest_v1/page/html/" + encodeURIComponent(key), 14 * 86400); }
      catch (e) { failed++; console.warn(e); return; }
      for (const row of html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
        const m = row[1].match(/<(?:th|td)[^>]*>\s*(?:<span[^>]*>[^<]*<\/span>\s*)?<i[^>]*>\s*<a\b(?![^>]*class="new")[^>]*?\btitle="([^"]+)"/);
        if (m) titles.push(unescape(m[1]));
      }
      // A list split into "(A–C)", "(D–I)" … pages links to the other parts.
      const parts = [...new Set([...html.matchAll(/title="([^"]+)"/g)].map(m => unescape(m[1])).filter(t => t.startsWith(base + " (")))];
      for (const part of parts) await read(part, base);
    };
    for (const page of ALL_LISTS[p.id] || []) await read(page, page.replace(/_/g, " ").replace(/\s*\([^)]*\)\s*$/, ""));
    const list = [...new Set(titles)].sort((a, b) => a.replace(/^The /, "").localeCompare(b.replace(/^The /, "")));
    if (!list.length) throw new Error(failed ? "Wikipedia is busy right now" : "No games found");
    // Only a complete list is kept for this session; a partial one is tried again next time.
    if (!failed) allLists.set(p.id, list);
    return list;
  }
  const wikiCovers = new Map();
  /** Box art and a one-line summary for these Wikipedia titles, 20 per request, cached. */
  async function coversFor(titles) {
    const todo = titles.filter(t => !wikiCovers.has(t));
    let next = 0;
    const worker = async () => {
      while (next < todo.length) {
        const t = todo[next++];
        const s = await wikiSummary(t, true);
        if (s !== undefined) wikiCovers.set(t, s?.thumbnail?.source || "");
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return titles.map(t => wikiCovers.get(t) || "");
  }
  /** A Wikipedia article's summary (title, intro, picture, Wikidata id) from the REST feed, which is cached at Wikipedia's edge.
   *  Returns null when there's no article, undefined when Wikipedia couldn't be reached (so it's tried again later). */
  async function wikiSummary(title, quiet = false) {
    try {
      const s = JSON.parse(await wikiFetch("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(String(title).replace(/ /g, "_")), 14 * 86400));
      if (!s?.title || s.type === "disambiguation") return null;
      const img = s.originalimage && s.originalimage.width <= 1000 ? s.originalimage : s.thumbnail;
      return { title: s.title, extract: s.extract || "", thumbnail: img ? { source: img.source } : null, qid: s.wikibase_item || "" };
    } catch (e) { if (!quiet) console.warn(e); return /404|Not Found/i.test(e.message) ? null : undefined; }
  }
  async function allGamesPage(p, ok) {
    $("#conHead").innerHTML = `${sectionHead("consoles", "Every game on " + p.full, '<span class="sub" id="allCount">Loading the full list...</span>')}<div class="grid" id="conGrid">${skCovers(18)}</div>`;
    let list;
    try { list = await allGames(p); }
    catch (e) { if (ok()) $("#conHead").innerHTML = `${sectionHead("consoles", "Every game on " + p.full)}<div class="empty"><b>Couldn't load the full list</b>${esc(e.message)}. Try again in a minute.<div class="row-btns" style="justify-content:center;margin-top:16px"><button class="btn glass" data-act="conmode" data-v="all">${lineIc("refresh")} Try again</button></div></div>`; return; }
    if (!ok()) return;
    const letters = ["#", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const first = t => { const c = t.replace(/^The /, "")[0]?.toUpperCase() || "#"; return /[A-Z]/.test(c) ? c : "#"; };
    $("#conHead").innerHTML = `${sectionHead("consoles", "Every game on " + p.full, `<span class="sub">${list.length.toLocaleString()} games, A to Z</span><div class="grow"></div><label class="mini-search">${ic("search")}<input id="allSearch" placeholder="Filter ${esc(p.name)} games" value="${esc(allQuery)}" spellcheck="false"></label>`)}
      <div class="az">${letters.map(l => `<button class="${allLetter === l ? "on" : ""}" data-act="allletter" data-v="${l}">${l}</button>`).join("")}</div>
      <div class="grid" id="conGrid"></div><div class="all-more" id="allMore"></div>`;
    let drawn = 0;
    const draw = async () => {
      const q = allQuery.trim().toLowerCase();
      const pool = list.filter(t => (!allLetter || first(t) === allLetter) && (!q || t.toLowerCase().includes(q)));
      const shown = pool.slice(0, allShown);
      const token = ++drawn;
      const cardOf = (t, cover) => card({ act: "cgame", attrs: `data-id="${esc("wiki:" + t)}"`, cover, name: t.replace(/ \((?:\d{4} )?video game\)$/, ""), sub: "" });
      $("#conGrid").innerHTML = shown.map(t => cardOf(t, wikiCovers.get(t) || "")).join("") || '<div class="empty" style="grid-column:1/-1"><b>No games match</b>Try another letter or name.</div>';
      $("#allMore").innerHTML = pool.length > shown.length ? `<button class="btn glass" data-act="allmore">Show more (${(pool.length - shown.length).toLocaleString()} left)</button>` : "";
      // Pictures for what's on screen, a page at a time.
      const need = shown.filter(t => !wikiCovers.has(t));
      if (!need.length) return;
      await coversFor(need);
      if (!ok() || token !== drawn) return;
      $("#conGrid").innerHTML = shown.map(t => cardOf(t, wikiCovers.get(t) || "")).join("");
      const bare = shown.filter(t => !wikiCovers.get(t)).slice(0, 10);
      for (const t of bare) { const c = await coverFor(t.replace(/ \((?:\d{4} )?video game\)$/, "")); if (c) wikiCovers.set(t, c); }
      if (bare.length && ok() && token === drawn) $("#conGrid").innerHTML = shown.map(t => cardOf(t, wikiCovers.get(t) || "")).join("");
    };
    PAGES.consoles.drawAll = draw;
    draw();
  }

  // ------------------------------------------------------------------ FPS estimate (part of "Can you run it?")

  /** Rough frames per second at 1080p, 1440p and 4K on High, from this PC against the game's listed specs. */
  function fpsEstimate(d) {
    if (!pcSpecs || !d.pc_requirements || Array.isArray(d.pc_requirements)) return null;
    const min = CanRun.fields(d.pc_requirements.minimum), rec = CanRun.fields(d.pc_requirements.recommended);
    const need = (txt, f) => { const p = String(txt || "").split(/\s+or\s+|\/|,|\|/i).map(f).filter(x => x != null); return p.length ? Math.min(...p) : null; };
    const g = CanRun.gpuScore(pcSpecs.gpu), c = CanRun.cpuScore(pcSpecs.cpu);
    if (!g) return null;
    let rg = need(rec.gpu, CanRun.gpuScore), rc = need(rec.cpu, CanRun.cpuScore);
    const mg = need(min.gpu, CanRun.gpuScore), mc = need(min.cpu, CanRun.cpuScore);
    if (!rg && mg) rg = mg * 1.8;
    if (!rc && mc) rc = mc * 1.5;
    if (!rg) return null;
    // Light and competitive games are built for high frame rates.
    const light = rg < 40 || /e-?sports|competitive|pvp/i.test(JSON.stringify(d.categories || []) + (d.genres || []).map(x => x.description).join(" ")) && rg < 90;
    const base = light ? 144 : 60;
    const gpu = base * Math.pow(g / rg, .9);
    const cpuCap = rc && c ? base * 1.7 * Math.pow(c / rc, .8) : Infinity;
    const at = k => Math.max(1, Math.round(Math.min(gpu * k, cpuCap)));
    const res = [["1080p", 1], ["1440p", .62], ["4K", .32]].map(([label, k]) => ({ label, fps: at(k) }));
    const preset = g >= rg * 1.6 ? "Ultra" : g >= rg * .95 ? "High" : mg && g >= (mg + rg) / 2 ? "Medium" : "Low";
    const upscaler = /RTX/i.test(pcSpecs.gpu) ? "DLSS" : "FSR";
    const up4k = Math.round(Math.min(gpu * .32 * 1.45, cpuCap));
    return { res, preset, upscaler, up4k, cpuBound: cpuCap < gpu * .62 };
  }
  function fpsBox(d) {
    const f = fpsEstimate(d);
    if (!f) return "";
    const tone = n => (n >= 60 ? "good" : n >= 30 ? "mid" : "bad");
    const show = n => (n > 300 ? "300+" : n);
    return `<div class="fps"><div class="fps-head"><b>Estimated FPS</b><span>High settings · best preset: <em>${f.preset}</em></span></div>
      <div class="fps-row">${f.res.map(r => `<div class="fps-chip ${tone(r.fps)}"><small>${r.label}</small><b>${show(r.fps)}</b><span>fps</span></div>`).join("")}</div>
      <p class="fps-note">${f.res[2].fps < 60 && f.up4k > f.res[2].fps ? `With ${f.upscaler} on, 4K should reach about ${show(f.up4k)} fps. ` : ""}${f.cpuBound ? "Your processor sets the limit at higher resolutions." : ""}</p></div>`;
  }

  // ------------------------------------------------------------------ Apps: categories and the "today" page

  const CAT_META = { "Reverse engineering": ["#ff453a", "code"], Development: ["#0a84ff", "code"], Creative: ["#ff9f0a", "brush"], "Streaming & media": ["#ff375f", "film"],
    Social: ["#5e5ce6", "chat"], Browsers: ["#64d2ff", "globe"], Gaming: ["#30d158", "consoles"], Utilities: ["#98989d", "wrench"], Productivity: ["#ffd60a", "brief"],
    AI: ["#bf5af2", "sparkle"], "Music & audio": ["#ff2d55", "music"], "Files & cloud": ["#5ac8fa", "cloud"], "Remote & sharing": ["#32ade6", "desktop"], "Security & privacy": ["#34c759", "shield"] };
  const catMeta = c => CAT_META[c] || ["#8e8e93", "apps"];
  function appsHome() {
    const day = Math.floor(Date.now() / 864e5);
    const pool = APPS.filter(a => window.APP_ICONS?.[a.name]);
    const hero = pool[day % pool.length] || APPS[0];
    const inst = installedApps ? APPS.filter(isInstalled) : [];
    const cats = [...new Set(APPS.map(a => a.cat))];
    const [hc] = catMeta(hero.cat);
    return `<div class="ax-hero" id="axHero" style="--c:${hc}" data-icon="${esc(appIcon(hero))}">
        <div class="axh-art"><div class="app-icon big">${appIconHtml(hero)}</div></div>
        <div class="axh-txt"><small>APP OF THE DAY · ${esc(hero.cat.toUpperCase())}</small><h2>${esc(hero.name)}</h2><p>${esc(hero.about)}</p>
          <div class="row-btns"><button class="btn white" data-act="getapp" data-v="${esc(hero.name)}">${isInstalled(hero) ? "Open website" : "Get " + esc(hero.name)}</button><button class="btn glass" data-act="appinfo" data-v="${esc(hero.name)}">Details</button></div></div>
        <div class="axh-meta"><div><small>DEVELOPER</small><b>${esc(hero.dev)}</b></div><div><small>PRICE</small><b>${esc(hero.price)}</b></div><div><small>ON THIS PC</small><b>${installedApps ? (isInstalled(hero) ? "Installed" : "Not yet") : "..."}</b></div></div></div>
      ${inst.length ? `<div class="sec">${sectionHead("desktop", "On this PC", `<span class="sub">${inst.length} of these apps are installed</span>`)}<div class="ax-inst">${inst.map(a => `<button class="ax-tile" data-act="appinfo" data-v="${esc(a.name)}"><span class="app-icon">${appIconHtml(a)}</span><b>${esc(a.name)}</b><small>${esc(a.cat)}</small></button>`).join("")}</div></div>` : ""}
      <div class="sec">${sectionHead("apps", "Browse by category", `<span class="sub">${APPS.length} apps</span>`)}
      <div class="ax-cards">${cats.map(c => {
        const [col, icn] = catMeta(c), list = APPS.filter(a => a.cat === c);
        return `<div class="ax-card" style="--c:${col}"><div class="axc-head"><span class="ax-bi">${ic(icn)}</span><div><b>${esc(c)}</b><small>${list.length} apps</small></div><div class="grow"></div><button class="see-all" data-act="appcat" data-v="${esc(c)}">See All</button></div>
          <div class="axc-icons">${list.slice(0, 7).map(a => `<button class="app-icon" data-act="appinfo" data-v="${esc(a.name)}" title="${esc(a.name)}">${appIconHtml(a)}</button>`).join("")}</div>
          <div class="axc-list">${list.slice(0, 3).map(a => appRow(a)).join("")}</div></div>`;
      }).join("")}</div></div>`;
  }
  /** The most vivid colour in a picture, for tinting cards. */
  function vividColor(url) {
    return new Promise(resolve => {
      const img = new Image();
      img.onerror = () => resolve(null);
      img.onload = () => {
        try {
          const c = document.createElement("canvas"); c.width = c.height = 32;
          const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32);
          const d = g.getImageData(0, 0, 32, 32).data;
          let best = null, bw = 0;
          for (let i = 0; i < d.length; i += 4) {
            const r = d[i], gg = d[i + 1], b = d[i + 2], a = d[i + 3], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
            const w = a > 200 && mx > 60 ? ((mx - mn) / (mx || 1)) ** 2 * mx : 0;
            if (w > bw) { bw = w; best = [r, gg, b]; }
          }
          resolve(best && bw > 20 ? best : null);
        } catch { resolve(null); }
      };
      img.src = px(url);
    });
  }

  // ------------------------------------------------------------------ seasonal themes

  const SEASONS = [
    { id: "christmas", name: "Christmas", wish: "Merry Christmas", badge: "🎄", fx: "snow" },
    { id: "newyear", name: "New Year", wish: "Happy New Year", badge: "🎆", fx: "confetti" },
    { id: "halloween", name: "Halloween", wish: "Happy Halloween", badge: "🎃", fx: "bats" },
    { id: "eidfitr", name: "Eid al-Fitr", wish: "Eid Mubarak", badge: "🌙", fx: "stars" },
    { id: "eidadha", name: "Eid al-Adha", wish: "Eid Mubarak", badge: "🌙", fx: "stars" },
    { id: "lunar", name: "Lunar New Year", wish: "Happy Lunar New Year", badge: "🏮", fx: "lanterns" },
    { id: "diwali", name: "Diwali", wish: "Happy Diwali", badge: "🪔", fx: "embers" },
    { id: "easter", name: "Easter", wish: "Happy Easter", badge: "🐣", fx: "petals" },
    { id: "valentine", name: "Valentine's Day", wish: "Happy Valentine's Day", badge: "💝", fx: "hearts" },
  ];
  const DIWALI = { 2025: "10-20", 2026: "11-08", 2027: "10-29", 2028: "10-17", 2029: "11-05", 2030: "10-26", 2031: "11-14", 2032: "11-02" };
  const dayOf = (d, k) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
  const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const calFmt = {};
  const calParts = (d, cal) => {
    try {
      const f = (calFmt[cal] ||= new Intl.DateTimeFormat("en-u-ca-" + cal, { month: "numeric", day: "numeric" }));
      const p = f.formatToParts(d);
      return [parseInt(p.find(x => x.type === "month").value), parseInt(p.find(x => x.type === "day").value)];
    } catch { return [0, 0]; }
  };
  // From `before` days ahead of the holiday until `after` days past it.
  const near = (d, isDay, before, after) => { for (let k = -after; k <= before; k++) if (isDay(dayOf(d, k))) return true; return false; };
  function easter(y) {
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
    const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  function seasonNow(d = new Date()) {
    const md = (d.getMonth() + 1) * 100 + d.getDate(), by = id => SEASONS.find(s => s.id === id);
    if (md >= 1227 || md <= 102) return by("newyear");
    if (md >= 1124 && md <= 1226) return by("christmas");
    if (md >= 1024 && md <= 1031) return by("halloween");
    if (md >= 213 && md <= 214) return by("valentine");
    if (near(d, x => { const [m, dd] = calParts(x, "islamic-umalqura"); return m === 10 && dd === 1; }, 2, 3)) return by("eidfitr");
    if (near(d, x => { const [m, dd] = calParts(x, "islamic-umalqura"); return m === 12 && dd === 10; }, 2, 3)) return by("eidadha");
    if (near(d, x => { const [m, dd] = calParts(x, "chinese"); return m === 1 && dd === 1; }, 3, 4)) return by("lunar");
    const dv = DIWALI[d.getFullYear()];
    if (dv && near(d, x => sameDay(x, new Date(d.getFullYear(), +dv.slice(0, 2) - 1, +dv.slice(3))), 2, 3)) return by("diwali");
    if (near(d, x => sameDay(x, easter(d.getFullYear())), 2, 1)) return by("easter");
    return null;
  }
  const seasonActive = () => (state.settings.seasons === false ? null : (state.settings.seasonPreview ? SEASONS.find(s => s.id === state.settings.seasonPreview) : seasonNow()) || null);
  let fxRaf = 0, fxResize = null;
  /** Light, slow decorations drawn on one canvas that never takes clicks. */
  function applySeason() {
    const s = seasonActive();
    document.body.dataset.season = s?.id || "";
    $("#drag1").dataset.badge = s?.badge || "";
    cancelAnimationFrame(fxRaf);
    let cv = $("#seasonFx");
    Winter.stop();
    cv = $("#seasonFx");
    if (fxResize) { removeEventListener("resize", fxResize); fxResize = null; }
    if (!s || s.fx === "snow") cv?.remove();
    if (!s) return;
    if (s.fx === "snow") { Winter.start(); return; }
    if (!cv) { cv = document.createElement("canvas"); cv.id = "seasonFx"; document.body.appendChild(cv); }
    const ctx = cv.getContext("2d");
    const size = () => { const r = devicePixelRatio || 1; cv.width = innerWidth * r; cv.height = innerHeight * r; ctx.setTransform(r, 0, 0, r, 0, 0); };
    size();
    addEventListener("resize", fxResize = size);
    const W = () => innerWidth, H = () => innerHeight, rnd = (a, b) => a + Math.random() * (b - a);
    const count = { confetti: 70, bats: 6, stars: 46, lanterns: 12, embers: 46, petals: 28, hearts: 14 }[s.fx] || 30;
    const spawn = first => {
      const p = { x: rnd(0, W()), y: first ? rnd(0, H()) : -20, a: rnd(0, 6.28), life: rnd(0, 1) };
      if (s.fx === "confetti") Object.assign(p, { w: rnd(4, 8), h: rnd(8, 14), vy: rnd(1, 2.4), va: rnd(-.12, .12), hue: rnd(0, 360) });
      if (s.fx === "petals") Object.assign(p, { r: rnd(3, 6), vy: rnd(.4, 1), sway: rnd(.5, 1.4), hue: [330, 50, 200, 280, 120][Math.floor(rnd(0, 5))] });
      if (s.fx === "bats") Object.assign(p, { x: first ? rnd(0, W()) : -40, y: rnd(40, H() * .45), vx: rnd(.6, 1.4), size: rnd(16, 26) });
      if (s.fx === "hearts" || s.fx === "lanterns" || s.fx === "embers") Object.assign(p, { y: first ? rnd(0, H()) : H() + 20, vy: -rnd(.3, s.fx === "embers" ? 1.2 : .7), size: rnd(14, 24), r: rnd(1.2, 2.8), sway: rnd(.3, .9) });
      if (s.fx === "stars") Object.assign(p, { y: rnd(0, H() * .55), r: rnd(1, 2.6), tw: rnd(.01, .03) });
      return p;
    };
    const parts = Array.from({ length: count }, () => spawn(true));
    let last = 0;
    const frame = t => {
      fxRaf = requestAnimationFrame(frame);
      if (document.hidden || t - last < 33) return;
      last = t;
      ctx.clearRect(0, 0, W(), H());
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        p.a += .02;
        if (s.fx === "confetti") { p.y += p.vy; p.a += p.va; ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.globalAlpha = .8; ctx.fillStyle = `hsl(${p.hue} 90% 60%)`; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.a * 2))); ctx.restore(); }
        else if (s.fx === "petals") { p.y += p.vy; p.x += Math.sin(p.a) * p.sway; ctx.globalAlpha = .7; ctx.fillStyle = `hsl(${p.hue} 80% 80%)`; ctx.beginPath(); ctx.ellipse(p.x, p.y, p.r, p.r * .6, p.a, 0, 6.28); ctx.fill(); }
        else if (s.fx === "bats") { p.x += p.vx; p.y += Math.sin(p.a * 2) * .6; ctx.globalAlpha = .55; ctx.font = `${p.size}px "Segoe UI Emoji"`; ctx.save(); ctx.translate(p.x, p.y); ctx.scale(1, .75 + Math.abs(Math.sin(p.a * 6)) * .25); ctx.fillText("🦇", 0, 0); ctx.restore(); }
        else if (s.fx === "hearts" || s.fx === "lanterns") { p.y += p.vy; p.x += Math.sin(p.a) * p.sway; ctx.globalAlpha = .5; ctx.font = `${p.size}px "Segoe UI Emoji"`; ctx.fillText(s.fx === "hearts" ? "💗" : "🏮", p.x, p.y); }
        else if (s.fx === "embers") { p.y += p.vy; p.x += Math.sin(p.a) * p.sway; const fl = .5 + Math.sin(p.a * 5) * .3; ctx.globalAlpha = fl; const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4); g.addColorStop(0, "rgba(255,200,90,1)"); g.addColorStop(1, "rgba(255,120,20,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, 6.28); ctx.fill(); }
        else if (s.fx === "stars") { p.life += p.tw; const al = .25 + Math.abs(Math.sin(p.life * 3)) * .6; ctx.globalAlpha = al; ctx.fillStyle = "#ffd98a"; ctx.save(); ctx.translate(p.x, p.y); ctx.beginPath(); for (let k = 0; k < 8; k++) { const rr = k % 2 ? p.r * .4 : p.r * 2.2, an = k * Math.PI / 4; ctx.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); } ctx.fill(); ctx.restore(); }
        if (p.y > H() + 30 || p.y < -40 || p.x > W() + 50) parts[i] = spawn(false);
      }
      ctx.globalAlpha = 1;
    };
    fxRaf = requestAnimationFrame(frame);
  }

  // ------------------------------------------------------------------ account: profile, friends, your rig, leaderboard

  let steamMe, steamProfiles = new Map(), acctTab = "overview", friendSrc = "steam", lbScope = "reference";
  const loadAccount = async () => { if (steamMe === undefined) { try { steamMe = await rpc("steamAccount"); } catch { steamMe = null; } } return steamMe; };
  /** A public Steam profile (name, avatar, online / in-game), from Steam Community's XML feed; no key needed. */
  function steamProfile(id64, ttl = 300) {
    if (steamProfiles.has(id64)) return steamProfiles.get(id64);
    const p = (async () => {
      try {
        const xml = await rpc("http", { url: `https://steamcommunity.com/profiles/${id64}/?xml=1`, ttl });
        const doc = new DOMParser().parseFromString(xml, "text/xml"), g = sel => doc.querySelector(sel)?.textContent?.trim() || "";
        if (!doc.querySelector("profile")) return null;
        return { id64, name: g("profile > steamID"), state: g("onlineState"), message: g("stateMessage").replace(/<br\s*\/?>/gi, " · "), avatar: g("avatarFull") || g("avatarMedium"), game: g("inGameInfo > gameName") };
      } catch { return null; }
    })();
    steamProfiles.set(id64, p);
    return p;
  }
  // ------------------------------ your own picture and name (kept on this PC; nothing to do with Steam)
  // Steam's grey question mark is the picture of someone who hasn't chosen one, so it counts as none.
  const steamPic = prof => prof?.avatar && !/fef49e7fa7e1997310d705b2a6158ff8dc1cdfeb/.test(prof.avatar) ? prof.avatar : "";
  const myName = prof => state.myName || prof?.name || steamMe?.name || "";
  const myPic = prof => {
    if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(state.pfp || "")) return `<img src="${state.pfp}" alt="" draggable="false">`;
    if (steamPic(prof)) return `<img src="${pxe(steamPic(prof))}" alt="" draggable="false">`;
    const n = myName(prof); return n ? `<b class="pfp-letter">${esc([...n][0].toUpperCase())}</b>` : ic("user");
  };
  let pfpCrop = null;
  async function pfpShow() {
    const prof = steamMe ? await steamProfile(steamMe.id64) : null;
    const btn = $("#acctBtn"); if (btn) { btn.innerHTML = myPic(prof); btn.title = myName(prof) || "Your account"; }
    if (page === "account" && $("#acctHead .ah-txt h1")) $("#acctHead").innerHTML = acctHead(prof);
  }
  function pfpPick() {
    const i = document.createElement("input"); i.type = "file"; i.accept = "image/*";
    i.onchange = () => i.files[0] && pfpOpen(i.files[0]); i.click();
  }
  /** Lets you place the picture in the circle: drag it to move, slide or scroll to zoom. */
  async function pfpOpen(file) {
    if (!/^image\//.test(file.type) && !PIC.test(file.name)) return toast("That isn't a picture", "Use a JPG, PNG, BMP, GIF or WebP", "", "user");
    if (file.size > 40e6) return toast("That picture is too big", "40 MB at most", "", "user");
    const img = new Image(), url = URL.createObjectURL(file);
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); return toast("Couldn't open that picture", "", "", "user"); }
    pfpCrop = { img, zoom: 1, x: 0, y: 0 };
    modal(`<h2>Your picture</h2><p class="muted" style="margin:0 0 16px">Drag it to move, scroll or slide to zoom.</p><div class="pfp-crop" id="pfpCrop"><canvas width="560" height="560" id="pfpCv"></canvas></div><label class="wv-slide pfp-zoom"><input type="range" id="pfpZoom" min="100" max="400" value="100" aria-label="Zoom" style="--v:0%"></label><div class="pick-foot"><button class="btn glass small" data-act="pfp">Choose another</button><div class="grow"></div><button class="btn accent small" data-act="pfpgo">Use this picture</button></div>`);
    const box = $("#pfpCrop"), z = $("#pfpZoom");
    z.addEventListener("input", () => { pfpCrop.zoom = z.value / 100; pfpDraw(); });
    box.addEventListener("wheel", e => { e.preventDefault(); z.value = Math.max(100, Math.min(400, +z.value - Math.sign(e.deltaY) * 12)); pfpCrop.zoom = z.value / 100; pfpDraw(); }, { passive: false });
    box.addEventListener("pointerdown", e => {
      box.setPointerCapture(e.pointerId); let x = e.clientX, y = e.clientY; const k = 560 / box.clientWidth;
      const move = ev => { pfpCrop.x += (ev.clientX - x) * k; pfpCrop.y += (ev.clientY - y) * k; x = ev.clientX; y = ev.clientY; pfpDraw(); };
      box.addEventListener("pointermove", move);
      for (const n of ["pointerup", "pointercancel"]) box.addEventListener(n, () => box.removeEventListener("pointermove", move), { once: true });
    });
    pfpDraw();
  }
  function pfpDraw(cv = $("#pfpCv")) {
    const c = pfpCrop; if (!c || !cv) return;
    const s = 560 / Math.min(c.img.naturalWidth, c.img.naturalHeight) * c.zoom, w = c.img.naturalWidth * s, h = c.img.naturalHeight * s;
    c.x = Math.max(-(w - 560) / 2, Math.min((w - 560) / 2, c.x)); c.y = Math.max(-(h - 560) / 2, Math.min((h - 560) / 2, c.y));
    const g = cv.getContext("2d"), k = cv.width / 560; g.imageSmoothingQuality = "high";
    g.fillStyle = "#1c1c20"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(c.img, ((560 - w) / 2 + c.x) * k, ((560 - h) / 2 + c.y) * k, w * k, h * k);
    const z = $("#pfpZoom"); if (z) z.style.setProperty("--v", (c.zoom - 1) / 3 * 100 + "%");
  }
  function pfpSave() {
    if (!pfpCrop) return;
    const cv = document.createElement("canvas"); cv.width = cv.height = 256; pfpDraw(cv);
    const before = state.pfp; state.pfp = cv.toDataURL("image/jpeg", .9);
    try { save(); } catch { state.pfp = before; return toast("Couldn't save that picture", "", "", "user"); }
    URL.revokeObjectURL(pfpCrop.img.src); pfpCrop = null; closeModal(); pfpShow(); toast("Looking good", "That's your picture now", state.pfp, "user");
  }
  function pfpName() {
    modal(`<h2>Your name</h2><p class="muted" style="margin:0 0 12px">Only shown in Rook. Leave it empty to use your Steam name.</p><input class="pe-in" id="pfpNameIn" maxlength="32" value="${esc(state.myName || "")}" placeholder="${esc(steamMe?.name || "Name")}" spellcheck="false"><div class="pick-foot"><div class="grow"></div><button class="btn accent small" data-act="pfpnamego">Save</button></div>`);
    const i = $("#pfpNameIn"); i.focus(); i.select(); i.addEventListener("keydown", e => { if (e.key === "Enter") $("[data-act=pfpnamego]").click(); });
  }
  // A picture dropped on the account button, or anywhere on the account page.
  const pfpTarget = e => !!e.target?.closest?.("#acctBtn") || page === "account";
  async function initAccount() {
    const btn = $("#acctBtn");
    if (!btn) return;
    btn.innerHTML = myPic(null);
    await loadAccount();
    await pfpShow();
  }

  // Your rig's power: graphics matters most, then the processor, then memory.
  const rigScore = r => Math.round((CanRun.gpuScore(r.gpu) || 0) * .6 + (CanRun.cpuScore(r.cpu) || 0) * .3 + Math.min(+r.ram || 0, 128) * 1.2);
  const TIERS = [[0, "Potato", "#8e8e93"], [60, "Entry", "#64d2ff"], [110, "Solid", "#30d158"], [170, "High-end", "#0a84ff"], [240, "Enthusiast", "#bf5af2"], [330, "Monster", "#ff375f"]];
  const tierOf = n => [...TIERS].reverse().find(t => n >= t[0]);
  // Well-known builds to measure against. These are reference PCs, not players.
  const REF_RIGS = [
    { name: "Dream build", cpu: "Ryzen 7 9800X3D", gpu: "RTX 5090", ram: 64 },
    { name: "Last-gen flagship", cpu: "Ryzen 7 7800X3D", gpu: "RTX 4090", ram: 32 },
    { name: "High-end", cpu: "Core i9-14900K", gpu: "RTX 5080", ram: 32 },
    { name: "Sweet spot", cpu: "Core i5-13600K", gpu: "RTX 4070 SUPER", ram: 32 },
    { name: "AMD value", cpu: "Ryzen 5 7600", gpu: "RX 7800 XT", ram: 32 },
    { name: "Steam's most common", cpu: "Core i5-12400F", gpu: "RTX 3060", ram: 16 },
    { name: "Budget", cpu: "Ryzen 5 5600", gpu: "RX 6600", ram: 16 },
    { name: "Older mid-range", cpu: "Core i5-9400F", gpu: "GTX 1660 SUPER", ram: 16 },
    { name: "Classic", cpu: "Core i5-6500", gpu: "GTX 1060", ram: 8 },
    { name: "Office laptop", cpu: "Core i5-8250U", gpu: "Intel UHD Graphics 620", ram: 8 },
  ];
  const myRig = () => pcSpecs ? { name: steamMe?.name || "You", cpu: pcSpecs.cpu, gpu: pcSpecs.gpu, ram: pcSpecs.ram, me: true } : null;
  if (!state.rigId) { state.rigId = (crypto.randomUUID?.() || String(Math.random()).slice(2) + Date.now()).toLowerCase(); save(); }
  const lbServer = () => String(state.settings.lbServer || "").replace(/\/+$/, "");

  // Your rig and the leaderboard are switched off for now; they only appear when Rook is started with --demo.
  const DEMO = /[?&]demo=1/.test(location.search);
  const ACCT_TABS = [["overview", "Overview", "library"], ["friends", "Friends", "users"], ["rig", "Your rig", "cpu"], ["board", "Leaderboard", "trophy"]].filter(t => DEMO || t[0] === "overview" || t[0] === "friends");
  function acctHead(prof) {
    const lib = libraryGames(), inst = lib.filter(g => g.installed), mins = lib.reduce((n, g) => n + (g.minutes || 0), 0);
    const mine = myRig(), score = mine ? rigScore(mine) : 0, tier = tierOf(score);
    const name = myName(prof) || "Your account";
    return `<button class="ah-ava" data-act="pfp" title="Change your picture, or drop one here">${myPic(prof)}<span class="pfp-hint">${lineIc("plus")}Change</span></button>
      <div class="ah-txt"><small>${steamMe ? "STEAM · SIGNED IN ON THIS PC" : "NOT SIGNED IN TO STEAM"}</small><h1>${esc(name)}<button class="pfp-edit" data-act="pfpname" title="Change your name"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></h1>
        <div class="ah-pills"><span>${ic("library")}${inst.length} games installed</span><span>${ic("clock")}${hours(mins)} played</span>${steamMe ? `<span>${ic("users")}${steamMe.friends.length} Steam friends</span>` : ""}${mine && DEMO ? `<span class="tier" style="--c:${tier[2]}">${ic("cpu")}${tier[1]} rig · ${score}</span>` : ""}</div></div>
      ${state.pfp ? '<button class="btn glass small" data-act="pfpoff">Remove picture</button>' : ""}${steamMe ? `<button class="btn glass small" data-act="open" data-url="https://steamcommunity.com/profiles/${steamMe.id64}">${lineIc("ext")} Steam profile</button>` : ""}`;
  }
  async function drawAcct(ok) {
    const body = $("#acctBody");
    if (!body) return;
    if (!DEMO && (acctTab === "rig" || acctTab === "board")) acctTab = "overview";
    $$(".acct-tabs button").forEach(b => b.classList.toggle("on", b.dataset.v === acctTab));
    if (acctTab === "overview") {
      const lib = libraryGames();
      const groups = [["steam", "Steam", "#1b9bff"], ["epic", "Epic Games", "#ffffff"], ["exe", "Added by you", "#ff9f0a"]].map(([k, l, c]) => ({ k, l, c, list: lib.filter(g => g.source === k && g.installed) }));
      const saved = lib.filter(g => !g.installed);
      const top = [...lib].filter(g => g.minutes).sort((a, b) => b.minutes - a.minutes);
      const cov = g => { const it = items.get(g.artId); return card({ act: "lib", attrs: `data-key="${esc(g.key)}"`, cover: (it && coverUrl(it)) || g.cover, wide: it && headerUrl(it), name: g.name, sub: g.installed ? hours(g.minutes) + " played" : "Saved" }); };
      body.innerHTML = `<div class="ao-tiles">${groups.map(g => `<div class="ao-tile" style="--c:${g.c}"><small>${esc(g.l)}</small><b>${g.list.length}</b><span>${hours(g.list.reduce((n, x) => n + (x.minutes || 0), 0))} played</span></div>`).join("")}
          <div class="ao-tile" style="--c:#bf5af2"><small>Wishlist</small><b>${saved.length}</b><span>saved from the store</span></div>
          <div class="ao-tile" style="--c:#ff375f"><small>Favourites</small><b>${state.favs.length}</b><span>games and pages</span></div></div>
        ${top.length ? `<div class="sec">${sectionHead("clock", "Most played")}<div class="ao-top">${top.slice(0, 5).map((g, i) => { const it = items.get(g.artId); return `<button class="ao-row" data-act="lib" data-key="${esc(g.key)}"><span class="ao-rank">${i + 1}</span><img src="${pxe((it && headerUrl(it)) || g.cover || "")}" onerror="this.style.visibility='hidden'"><b>${esc(g.name)}</b><span class="ao-bar"><i style="width:${(g.minutes / top[0].minutes * 100).toFixed(1)}%"></i></span><em>${hours(g.minutes)}</em></button>`; }).join("")}</div></div>` : ""}
        <div class="sec">${sectionHead("library", "All your games", `<span class="sub">${lib.length} across Steam, Epic and your own</span>`)}<div class="grid">${lib.sort((a, b) => (b.minutes || 0) - (a.minutes || 0)).map(cov).join("") || '<p class="muted">No games yet.</p>'}</div></div>`;
      return;
    }
    if (acctTab === "friends") {
      const srcs = [["steam", "Steam"], ["epic", "Epic Games"], ["xbox", "Xbox"]];
      const seg = `<div class="seg">${srcs.map(([v, l]) => `<button class="${friendSrc === v ? "on" : ""}" data-act="friendsrc" data-v="${v}">${l}</button>`).join("")}</div>`;
      if (friendSrc === "epic") { body.innerHTML = seg + connectCard("Epic Games", "#ffffff", "Epic doesn't let other apps read your friends list without signing in through an Epic developer app, so Rook can't show it yet. Your Epic games are already in your library.", [["Open Epic Games", "com.epicgames.launcher://store"]]); return; }
      if (friendSrc === "xbox") { body.innerHTML = seg + connectCard("Xbox", "#107c10", "Xbox friends need a Microsoft sign-in (Xbox Live), which Rook doesn't do yet. Your Game Pass games are on the Consoles tab.", [["Xbox on the web", "https://www.xbox.com/en-GB/"]]); return; }
      if (!steamMe) { body.innerHTML = seg + connectCard("Steam", "#1b9bff", "Sign in to Steam on this PC and your friends show up here, with who's online and what they're playing.", [["Open Steam", "steam://open/friends"]]); return; }
      const friends = steamMe.friends;
      body.innerHTML = `${seg}<div class="fr-head"><b id="frOnline">Checking who's online...</b><span class="sub">${friends.length} friends · from Steam on this PC</span></div>
        <div class="fr-list" id="frList">${friends.map(f => `<button class="fr" data-act="open" data-url="https://steamcommunity.com/profiles/${f.id64}" data-id="${f.id64}"><span class="fr-ava skeleton"></span><div><b>${esc(f.name || "Steam friend")}</b><small>...</small></div></button>`).join("")}</div>`;
      // Profiles a few at a time, so Steam isn't flooded.
      const results = [];
      for (let i = 0; i < friends.length; i += 6) {
        const chunk = await Promise.all(friends.slice(i, i + 6).map(f => steamProfile(f.id64)));
        if (!ok() || acctTab !== "friends" || friendSrc !== "steam") return;
        chunk.forEach((p, k) => {
          const f = friends[i + k]; results.push({ f, p });
          const el = $(`.fr[data-id="${f.id64}"]`);
          if (!el) return;
          const st = p?.state || "offline";
          el.className = "fr " + st;
          el.innerHTML = `<span class="fr-ava">${p?.avatar ? `<img src="${pxe(p.avatar)}" alt="">` : ic("user")}<i></i></span><div><b>${esc(p?.name || f.name || "Steam friend")}</b><small>${esc(p ? (st === "in-game" ? "Playing " + (p.game || p.message.replace(/^In-Game · /, "")) : p.message || "Offline") : "Private profile")}</small></div>`;
        });
      }
      const order = { "in-game": 0, online: 1, offline: 2 };
      results.sort((a, b) => (order[a.p?.state] ?? 3) - (order[b.p?.state] ?? 3));
      const list = $("#frList");
      if (list) results.forEach(r => { const el = $(`.fr[data-id="${r.f.id64}"]`); if (el) list.appendChild(el); });
      const on = results.filter(r => r.p && r.p.state !== "offline").length, playing = results.filter(r => r.p?.state === "in-game").length;
      if ($("#frOnline")) $("#frOnline").textContent = `${on} online${playing ? ` · ${playing} playing` : ""}`;
      return;
    }
    if (acctTab === "rig") {
      const mine = myRig();
      if (!mine) { body.innerHTML = '<div class="empty"><b>Couldn\'t read this PC\'s parts</b></div>'; return; }
      const score = rigScore(mine), tier = tierOf(score), refs = REF_RIGS.map(rigScore), beat = refs.filter(x => score > x).length;
      body.innerHTML = `<div class="rig solo">
        <div class="rig-side"><div class="rig-score" style="--c:${tier[2]}"><small>RIG SCORE</small><b>${score}</b><span class="tier-chip">${tier[1]}</span><p>Faster than ${beat} of ${refs.length} reference PCs</p><div class="rig-meter"><i style="width:${Math.min(100, score / 6)}%"></i></div></div>
          <div class="rig-parts">${[["stats", "Graphics", `${pcSpecs.gpu}${pcSpecs.vram ? " · " + pcSpecs.vram + " GB" : ""}`], ["cpu", "Processor", `${pcSpecs.cpu} · ${pcSpecs.threads} threads`], ["bolt", "Memory", pcSpecs.ram + " GB"], ["folder", "Storage", (pcSpecs.drives || []).map(d => `${d.name} ${Math.round(d.free)} GB free`).join(", ") || "-"], ["desktop", "System", pcSpecs.os || "Windows"]].map(([i, l, v]) => `<div class="rp"><span>${ic(i)}</span><div><small>${l}</small><b>${esc(v)}</b></div></div>`).join("")}</div>
          <button class="btn glass" data-act="accttab" data-v="board">${ic("trophy")} See the leaderboard</button></div></div>`;
      return;
    }
    if (acctTab === "board") {
      const seg = `<div class="seg">${[["reference", "Reference PCs"], ["global", "Global"], ["friends", "Friends"]].map(([v, l]) => `<button class="${lbScope === v ? "on" : ""}" data-act="lbscope" data-v="${v}">${l}</button>`).join("")}</div>`;
      const mine = myRig();
      let rows = [], note = "";
      if (lbScope === "reference") {
        rows = [...REF_RIGS.map(r => ({ ...r, ref: true })), ...(mine ? [mine] : [])];
        note = "Well-known builds to measure your PC against. These are example PCs, not players.";
      } else if (!lbServer()) {
        body.innerHTML = seg + lbConnect();
        return;
      } else {
        body.innerHTML = seg + '<div class="spinner"></div>';
        try {
          const ids = lbScope === "friends" ? (steamMe?.friends || []).map(f => f.id64).join(",") : "";
          const r = JSON.parse(await rpc("lb", { method: "GET", url: `${lbServer()}/board?me=${encodeURIComponent(state.rigId)}${ids ? "&steam=" + ids : ""}` }));
          rows = r.rigs || [];
          note = lbScope === "friends" ? "Your Steam friends who share their rig on your server." : `${r.total || rows.length} rigs shared on your server.`;
          if (!rows.some(x => x.me) && mine && !state.settings.lbShare) rows.push({ ...mine, unshared: true });
        } catch (e) { body.innerHTML = seg + connectCard("Leaderboard", "#ff9f0a", "Couldn't reach your leaderboard server: " + e.message, []) + lbConnect(); return; }
        if (!ok() || acctTab !== "board") return;
      }
      rows = rows.map(r => ({ ...r, score: r.score || rigScore(r) })).sort((a, b) => b.score - a.score);
      const meIdx = rows.findIndex(r => r.me), max = rows[0]?.score || 1;
      body.innerHTML = `${seg}<div class="lb-top">${meIdx >= 0 ? `<b>You're #${meIdx + 1}</b> of ${rows.length}` : ""}<span class="sub">${esc(note)}</span>${lbServer() ? `<div class="grow"></div><button class="btn glass small" data-act="lbsetup">${ic("settings")} Leaderboard settings</button>` : ""}</div>
        <div class="lb">${rows.map((r, i) => { const t = tierOf(r.score); return `<div class="lb-row ${r.me ? "me" : ""} ${i < 3 ? "p" + (i + 1) : ""}"><span class="lb-rank">${i + 1}</span>
          <div class="lb-who"><b>${esc(r.me ? (steamMe?.name || "You") + " (you)" : r.name)}</b><small>${esc([r.gpu, r.cpu, r.ram ? r.ram + " GB" : ""].filter(Boolean).join(" · "))}</small></div>
          <span class="tier-chip" style="--c:${t[2]}">${t[1]}</span><div class="lb-bar"><i style="width:${(r.score / max * 100).toFixed(1)}%;--c:${t[2]}"></i></div><b class="lb-score">${r.score}</b></div>`; }).join("")}</div>`;
      PAGES.account.rows = rows;
    }
  }
  const connectCard = (name, color, text, buttons) => `<div class="connect" style="--c:${color}"><div class="cn-ic">${ic("users")}</div><div><b>${esc(name)}</b><p>${esc(text)}</p><div class="row-btns">${buttons.map(([l, u]) => `<button class="btn glass small" data-act="open" data-url="${esc(u)}">${esc(l)}</button>`).join("")}</div></div></div>`;
  function lbConnect() {
    return `<div class="connect" style="--c:#ff9f0a"><div class="cn-ic">${ic("trophy")}</div><div><b>Put your rig on a real leaderboard</b>
      <p>Ranking other people's PCs needs a small server that everyone's Rook shares their rig with. Rook includes one you can set up for free on Cloudflare in about five minutes; friends who paste the same address join the same board. Only a display name and PC parts are shared, and only if you switch it on.</p>
      <div class="row-btns"><button class="btn accent small" data-act="lbsetup">Connect a server</button><button class="btn glass small" data-act="lbcode">How to set it up</button></div></div></div>`;
  }
  function lbSetupSheet() {
    const s = state.settings;
    modal(`<h2>Leaderboard</h2><p class="muted" style="margin:0 0 14px">Your rig is shared only while "Share my rig" is on. You can remove it at any time.</p>
      <label class="field"><span>Server address</span><input class="input wide" id="lbUrl" value="${esc(s.lbServer || "")}" placeholder="https://arcade-board.yourname.workers.dev" spellcheck="false"></label>
      <label class="field"><span>Display name</span><input class="input wide" id="lbName" value="${esc(s.lbName || steamMe?.name || "")}" maxlength="32" spellcheck="false"></label>
      <div class="field row"><span>Share my rig</span><button class="switch ${s.lbShare ? "on" : ""}" id="lbShare" data-act="lbtoggle"></button></div>
      <div class="field row"><span>Let Steam friends find me</span><button class="switch ${s.lbSteam !== false ? "on" : ""}" id="lbSteam" data-act="lbtoggle"></button></div>
      <div class="pick-foot"><button class="btn glass small" data-act="lbremove">Remove my rig</button><div class="grow"></div><button class="btn accent small" data-act="lbsave">Save</button></div>`);
  }
  async function lbSave() {
    const url = ($("#lbUrl")?.value || "").trim().replace(/\/+$/, "");
    if (url && !/^https:\/\/[^\s/]+/.test(url)) { toast("That address needs to start with https://", "", "", "bolt"); return; }
    Object.assign(state.settings, { lbServer: url, lbName: ($("#lbName")?.value || "").trim(), lbShare: $("#lbShare")?.classList.contains("on"), lbSteam: $("#lbSteam")?.classList.contains("on") });
    save();
    closeModal();
    if (url && state.settings.lbShare && pcSpecs) {
      const mine = myRig();
      try {
        await rpc("lb", { method: "POST", url: url + "/rig", body: JSON.stringify({ id: state.rigId, name: state.settings.lbName || steamMe?.name || "Player", steam: state.settings.lbSteam !== false ? steamMe?.id64 || "" : "", cpu: mine.cpu, gpu: mine.gpu, ram: mine.ram, score: rigScore(mine) }) });
        toast("Your rig is on the leaderboard", `${rigScore(mine)} points`, "", "trophy");
      } catch (e) { toast("Couldn't share your rig", e.message, "", "bolt"); }
    }
    lbScope = lbScope === "reference" ? "global" : lbScope;
    render(true);
  }
  async function lbCodeSheet() {
    let code = "";
    try { code = await (await fetch("leaderboard-worker.txt")).text(); } catch { }
    modal(`<h2>Set up your leaderboard server</h2><ol class="steps"><li>Go to <b>dash.cloudflare.com</b> → Workers & Pages → Create → start from "Hello World", then <b>Edit code</b>.</li><li>Replace the code with the code below and press <b>Deploy</b>.</li><li>Storage & Databases → KV → create a namespace called <b>arcade-rigs</b>.</li><li>Your worker → Settings → Bindings → add a <b>KV namespace</b> binding named <b>RIGS</b> → arcade-rigs → Deploy.</li><li>Copy the worker's https address into <b>Connect a server</b> here. Friends paste the same address.</li></ol>
      <pre class="code" id="lbCode">${esc(code)}</pre><div class="pick-foot"><button class="btn glass small" data-act="open" data-url="https://dash.cloudflare.com/">Open Cloudflare</button><div class="grow"></div><button class="btn accent small" data-act="lbcopy">Copy code</button></div>`);
  }

  // ------------------------------------------------------------------ 3D PC

  let threeLib = null;
  const loadThree = () => (threeLib ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/three@0.128.0/build/three.min.js";
    s.onload = () => resolve(window.THREE);
    s.onerror = () => { threeLib = null; reject(new Error("Couldn't load the 3D library")); };
    document.head.appendChild(s);
  }));
  /** A PC case built from real parts: a longer GPU for a faster card, RAM sticks from the memory size, an AIO for strong CPUs. */
  async function rig3d(el, spec) {
    let THREE;
    try { THREE = await loadThree(); } catch (e) { el.innerHTML = `<div class="empty"><b>3D view unavailable</b>${esc(e.message)}</div>`; return; }
    if (!el.isConnected) return;
    const w = el.clientWidth || 600, h = el.clientHeight || 420;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.outputEncoding = THREE.sRGBEncoding;
    el.querySelector(".spinner")?.remove();
    el.prepend(renderer.domElement);
    const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(32, w / h, .1, 100);
    camera.position.set(0, .25, 7);
    const accentHex = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ff9f0a", accent = new THREE.Color(accentHex);
    scene.add(new THREE.HemisphereLight(0xc8d0ff, 0x0c0c12, .85));
    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(4, 6, 6); scene.add(key);
    const fill = new THREE.DirectionalLight(0xaab8ff, .55); fill.position.set(-5, 1, 5); scene.add(fill);
    const inner = new THREE.PointLight(accent, 2.2, 5); inner.position.set(0, .2, .2); scene.add(inner);
    const pc = new THREE.Group(); scene.add(pc);
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: .5, metalness: .45, ...o });
    const glowMat = new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.6, roughness: .3 });
    const box = (x, y, z, w2, h2, d2, m, parent = pc) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w2, h2, d2), m); b.position.set(x, y, z); parent.add(b); return b; };
    const shell = mat(0x17171c, { metalness: .6, roughness: .35 }), dark = mat(0x0d0d10), metal = mat(0x9a9ca6, { metalness: .9, roughness: .3 });
    // Case: we look through the glass side (front of the case is on the right).
    const CW = 2.5, CH = 2.7, CD = 1.25;
    box(0, 0, -CD / 2, CW, CH, .05, shell); box(0, CH / 2, 0, CW, .05, CD, shell); box(0, -CH / 2, 0, CW, .05, CD, shell);
    box(-CW / 2, 0, 0, .05, CH, CD, shell); box(CW / 2, 0, 0, .05, CH, CD, new THREE.MeshStandardMaterial({ color: 0x2a2a33, transparent: true, opacity: .28, metalness: .6, roughness: .4, depthWrite: false }));
    const glass = box(0, 0, CD / 2, CW, CH, .02, new THREE.MeshPhysicalMaterial({ color: 0x99aacc, transparent: true, opacity: .12, roughness: .05, metalness: 0, transmission: 0 }));
    glass.renderOrder = 2;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(CW, CH, CD)), new THREE.LineBasicMaterial({ color: 0x3a3a44 }));
    pc.add(edges);
    // Motherboard.
    box(-.25, .25, -CD / 2 + .06, 1.55, 1.9, .03, mat(0x14151b, { roughness: .8 }));
    box(-.95, .5, -CD / 2 + .12, .2, 1.1, .12, mat(0x25262e)); // rear I/O cover
    // Power supply shroud.
    box(0, -CH / 2 + .25, 0, CW - .1, .45, CD - .1, mat(0x121217, { metalness: .5 }));
    const g = CanRun.gpuScore(spec.gpu) || 60, c = CanRun.cpuScore(spec.cpu) || 60, ram = +spec.ram || 16;
    // Processor cooler: tower air cooler, or a liquid cooler with a radiator up top for strong chips.
    const fans = [];
    const fan = (x, y, z, r, axis) => {
      const grp = new THREE.Group(); grp.position.set(x, y, z);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, r * .09, 10, 40), glowMat); grp.add(ring);
      const blades = new THREE.Group();
      for (let k = 0; k < 7; k++) { const bl = new THREE.Mesh(new THREE.BoxGeometry(r * .85, r * .22, .015), mat(0x2a2a33, { metalness: .2 })); bl.position.x = r * .45; const piv = new THREE.Group(); piv.rotation.z = k * Math.PI * 2 / 7; bl.rotation.x = .5; piv.add(bl); blades.add(piv); }
      grp.add(blades); fans.push(blades);
      if (axis === "x") grp.rotation.y = Math.PI / 2;
      if (axis === "y") grp.rotation.x = Math.PI / 2;
      pc.add(grp); return grp;
    };
    if (c >= 130) {
      box(-.3, .78, -CD / 2 + .14, .34, .34, .14, mat(0x1c1c22)); // pump
      const pumpRing = new THREE.Mesh(new THREE.TorusGeometry(.12, .02, 8, 30), glowMat); pumpRing.position.set(-.3, .78, -CD / 2 + .22); pc.add(pumpRing);
      box(0, CH / 2 - .14, 0, CW - .4, .12, .5, mat(0x18181d)); // radiator
      [-0.7, 0, 0.7].forEach(x => fan(x, CH / 2 - .27, 0, .24, "y"));
    } else {
      const tower = new THREE.Group(); tower.position.set(-.3, .78, -CD / 2 + .38);
      for (let k = 0; k < 14; k++) { const fin = new THREE.Mesh(new THREE.BoxGeometry(.5, .02, .45), metal); fin.position.y = -.22 + k * .034; tower.add(fin); }
      pc.add(tower);
      fan(-.62, .78, -CD / 2 + .38, .24, "x");
    }
    // Memory: one stick per 16 GB (two to four), with a light strip.
    const sticks = Math.max(2, Math.min(4, Math.round(ram / 16)));
    for (let k = 0; k < sticks; k++) { box(.18 + k * .085, .78, -CD / 2 + .18, .035, .62, .2, mat(0x1e1e26)); box(.18 + k * .085, 1.1, -CD / 2 + .18, .037, .04, .2, glowMat); }
    // Graphics card: bigger and thicker for faster cards, with fans underneath and a light bar.
    const L = .95 + Math.min(1, g / 450) * .95, T = .26 + Math.min(1, g / 450) * .2, GH = .32 + Math.min(1, g / 450) * .12;
    const gx = -CW / 2 + .12 + L / 2, gy = -.05, gz = -CD / 2 + .08 + T / 2 + .1;
    box(gx, gy, gz, L, GH, T, mat(0x23242c, { metalness: .7, roughness: .3 }));
    box(gx, gy + GH / 2 + .005, gz + T / 2 - .03, L * .9, .025, .04, glowMat);
    box(gx, gy, gz + T / 2 + .005, L * .8, GH * .5, .01, mat(0x0f0f13));
    const gf = g >= 200 ? 3 : 2;
    for (let k = 0; k < gf; k++) fan(gx - L / 2 + (k + .5) * (L / gf), gy - GH / 2 - .02, gz, Math.min(.17, L / gf / 2.3), "y");
    // Front intake fans.
    [.75, .05, -.62].forEach(y => fan(CW / 2 - .1, y, 0, .3, "x"));
    // Interaction: drag to turn, scroll to zoom; turns slowly on its own.
    let rotY = -.55, rotX = .08, drag = null, idleAt = 0;
    renderer.domElement.addEventListener("pointerdown", e => { drag = { x: e.clientX, y: e.clientY, ry: rotY, rx: rotX }; renderer.domElement.setPointerCapture(e.pointerId); });
    renderer.domElement.addEventListener("pointermove", e => { if (!drag) return; rotY = drag.ry + (e.clientX - drag.x) * .01; rotX = Math.max(-.5, Math.min(.6, drag.rx + (e.clientY - drag.y) * .006)); });
    renderer.domElement.addEventListener("pointerup", () => { drag = null; idleAt = performance.now(); });
    renderer.domElement.addEventListener("wheel", e => { e.preventDefault(); camera.position.z = Math.max(4.6, Math.min(12, camera.position.z + e.deltaY * .004)); }, { passive: false });
    const loop = t => {
      if (!renderer.domElement.isConnected) { renderer.dispose(); return; }
      requestAnimationFrame(loop);
      if (document.hidden) return;
      // On its own it sways around the glass side, so the parts stay in view.
      if (!drag && t - idleAt > 2500) rotY += (-.5 + Math.sin(t / 3600) * .5 - rotY) * .02;
      pc.rotation.y += (rotY - pc.rotation.y) * .12;
      pc.rotation.x += (rotX - pc.rotation.x) * .12;
      fans.forEach((f, i) => (f.rotation.z += .12 + (i % 3) * .02));
      inner.intensity = 2 + Math.sin(t / 900) * .4;
      renderer.render(scene, camera);
    };
    requestAnimationFrame(loop);
  }

  // ------------------------------------------------------------------ desktop setups

  const APP_KINDS = ["Music & audio", "Social", "Browsers", "Gaming", "Streaming & media", "Creative", "Development", "AI", "Productivity", "Utilities", "Reverse engineering", "Security & privacy"];
  const DESK_SIZES = [["0", "None"], ["4", "A few"], ["8", "Some"], ["12", "Lots"]];
  const DESK_PRESETS = [
    { id: "gamer", name: "Gamer", icon: "action", color: "#ff453a", desc: "Action and shooters up front, launchers and Discord on the side", s: { games: 12, genres: ["Action", "Shooter", "Adventure"], apps: 4, kinds: ["Gaming", "Social", "Music & audio"] } },
    { id: "racing", name: "Racing & sport", icon: "racing", color: "#ff9f0a", desc: "Racing, sports and sims", s: { games: 8, genres: ["Racing", "Sports", "Simulation"], apps: 4, kinds: ["Gaming", "Music & audio", "Social"] } },
    { id: "cosy", name: "Cosy", icon: "indie", color: "#30d158", desc: "Indie and adventure games with music and a sketchbook", s: { games: 8, genres: ["Indie", "Adventure"], apps: 4, kinds: ["Music & audio", "Creative"] } },
    { id: "horror", name: "Horror night", icon: "horror", color: "#bf5af2", desc: "Horror and survival, plus your voice chat", s: { games: 8, genres: ["Horror", "Adventure"], apps: 4, kinds: ["Social", "Music & audio", "Streaming & media"] } },
    { id: "creator", name: "Creator", icon: "brush", color: "#ff375f", desc: "Editing, design and streaming, a couple of games", s: { games: 4, genres: ["Indie"], apps: 12, kinds: ["Creative", "Streaming & media", "Music & audio"] } },
    { id: "dev", name: "Developer", icon: "code", color: "#0a84ff", desc: "Editors, tools and AI, with a few games for breaks", s: { games: 4, genres: ["Strategy", "Indie"], apps: 12, kinds: ["Development", "AI", "Productivity"] } },
    { id: "re", name: "Reverse engineer", icon: "cpu", color: "#64d2ff", desc: "Disassemblers, debuggers and security tools", s: { games: 0, genres: [], apps: 12, kinds: ["Reverse engineering", "Development", "Security & privacy"] } },
    { id: "minimal", name: "Minimal", icon: "eye", color: "#8e8e93", desc: "Just the essentials, lots of wallpaper", s: { games: 4, genres: ["Action", "Adventure"], apps: 4, kinds: ["Browsers", "Music & audio", "Social"] } },
  ];
  const setupCfg = () => (state.setup ||= { games: "8", genres: ["Action", "Adventure"], apps: "8", kinds: ["Music & audio", "Social", "Browsers"], layout: "auto", tile: "wallpaper", opens: "real", seed: Date.now() % 1e9, preset: "" });
  let deskInfo = null, deskEnergy = null, deskWall = null, deskPlan = null, deskBusy = false, deskToken = 0;
  const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const shuffledBy = (arr, r) => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const genrePools = new Map();
  async function genrePool(g) {
    if (genrePools.has(g)) return genrePools.get(g);
    const tag = GENRES.find(x => x[0] === g)?.[1];
    const ids = tag ? await searchList({ tags: tag, filter: "topsellers", category1: 998 }, 60, 86400).catch(() => []) : [];
    const list = (await getItems(ids, true)).filter(it => coverUrl(it));
    genrePools.set(g, list);
    return list;
  }
  /** A fresh pick in the chosen style: games spread across the genres, apps across the kinds. */
  async function makePlan() {
    const c = setupCfg(), r = rng(c.seed);
    const games = [], apps = [];
    if (+c.games > 0) {
      const gs = c.genres.length ? c.genres : ["Action"];
      const pools = (await Promise.all(gs.map(genrePool))).map(p => shuffledBy(p.slice(0, 45), r));
      const seen = new Set();
      for (let i = 0; games.length < +c.games && pools.some(p => p.length); i++) {
        const it = pools[i % pools.length].shift();
        if (it && !seen.has(it.appid)) { seen.add(it.appid); games.push(it); }
      }
    }
    if (+c.apps > 0) {
      const ks = c.kinds.length ? c.kinds : ["Music & audio"];
      const pools = ks.map(k => shuffledBy(APPS.filter(a => a.cat === k && !needsTile(a)), r));
      for (let i = 0; apps.length < +c.apps && pools.some(p => p.length); i++) {
        const a = pools[i % pools.length].shift();
        if (a && !apps.includes(a)) apps.push(a);
      }
    }
    return { games: games.map(it => ({ kind: "game", name: it.name, image: coverUrl(it), it })), apps: apps.map(a => ({ kind: "app", name: a.name, image: appIcon(a), a })) };
  }
  function deskGrid(info) {
    const sx = info.spacingX || 76, sy = info.spacingY || 82, ox = 22, oy = 2;
    return { sx, sy, ox, oy, cols: Math.max(4, Math.floor((info.width - ox - 54) / sx) + 1), rows: Math.max(3, Math.floor((info.workHeight - oy - 76) / sy) + 1) };
  }
  /** How busy the wallpaper is under each icon spot (edges and contrast), so icons go where it's calm. */
  function wallEnergy(img, info, g) {
    const c = document.createElement("canvas"), W = 384, H = Math.round(384 * info.height / info.width);
    c.width = W; c.height = H;
    const x = c.getContext("2d", { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H);
    const d = x.getImageData(0, 0, W, H).data, lum = (i, j) => { const k = (j * W + i) * 4; return d[k] * .3 + d[k + 1] * .59 + d[k + 2] * .11; };
    const out = [];
    for (let cI = 0; cI < g.cols; cI++) {
      out.push([]);
      for (let rI = 0; rI < g.rows; rI++) {
        const x0 = Math.floor((g.ox + cI * g.sx) / info.width * W), y0 = Math.floor((g.oy + rI * g.sy) / info.height * H);
        const x1 = Math.min(W - 2, Math.ceil((g.ox + (cI + 1) * g.sx) / info.width * W)), y1 = Math.min(H - 2, Math.ceil((g.oy + (rI + 1) * g.sy) / info.height * H));
        let e = 0, n = 0, sat = 0;
        for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) {
          e += Math.abs(lum(i, j) - lum(i + 1, j)) + Math.abs(lum(i, j) - lum(i, j + 1));
          const k = (j * W + i) * 4; sat += Math.max(d[k], d[k + 1], d[k + 2]) - Math.min(d[k], d[k + 1], d[k + 2]); n++;
        }
        out[cI].push(e / Math.max(1, n) + sat / Math.max(1, n) * .12);
      }
    }
    return out;
  }
  /** The colour logo tiles take: a deep tone from the wallpaper, or a fixed one. */
  function tileColor() {
    const t = setupCfg().tile;
    if (t === "dark") return "#1c1c1e";
    if (t === "light") return "#f2f2f7";
    if (t === "accent") return (getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() || "#ff9f0a");
    if (!deskWall) return "#1c1c1e";
    try {
      const c = document.createElement("canvas"); c.width = 64; c.height = 36;
      const x = c.getContext("2d"); x.drawImage(deskWall, 0, 0, 64, 36);
      const d = x.getImageData(0, 0, 64, 36).data, px = [];
      for (let i = 0; i < d.length; i += 4) px.push([d[i], d[i + 1], d[i + 2], d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11]);
      px.sort((a, b) => a[3] - b[3]);
      const dark = px.slice(Math.floor(px.length * .25), Math.floor(px.length * .6));
      let [r, g, b] = [0, 1, 2].map(k => dark.reduce((s, p) => s + p[k], 0) / dark.length);
      const mx = Math.max(r, g, b), f = mx > 0 ? Math.min(1.6, 70 / mx) : 1;
      [r, g, b] = [r, g, b].map(v => Math.round(Math.min(255, v * f + 8)));
      return "#" + [r, g, b].map(v => v.toString(16).padStart(2, "0")).join("");
    } catch { return "#1c1c1e"; }
  }
  /** Places each group as a neat block in the calmest corner of the wallpaper (or as chosen). */
  function layoutPlan(plan, info) {
    const g = deskGrid(info), c = setupCfg(), keep = new Set((state.deskSetup || []).flatMap(n => [deskName(n).toLowerCase() + ".lnk", deskName(n).toLowerCase() + ".exe"]));
    const taken = new Set();
    for (const ic of info.icons || []) {
      if (keep.has(ic.name.toLowerCase())) continue;
      const cI = Math.round((ic.x - g.ox) / g.sx), rI = Math.round((ic.y - g.oy) / g.sy);
      taken.add(cI + "," + rI);
    }
    const cellsFor = (n, corner, dir) => {
      const out = [], left = corner[1] === "l", top = corner[0] === "t";
      const h = Math.min(g.rows, n <= 6 ? n : Math.ceil(n / 2)), w = Math.min(g.cols, n <= 8 ? n : Math.ceil(n / 2));
      for (let a = 0; out.length < n && a < (dir === "down" ? g.cols : g.rows); a++) {
        for (let b = 0; out.length < n && b < (dir === "down" ? h : w); b++) {
          const cI = dir === "down" ? (left ? a : g.cols - 1 - a) : (left ? b : g.cols - 1 - b);
          const rI = dir === "down" ? (top ? b : g.rows - 1 - b) : (top ? a : g.rows - 1 - a);
          if (!taken.has(cI + "," + rI)) out.push([cI, rI]);
        }
      }
      return out;
    };
    const score = cells => cells.reduce((s, [cI, rI]) => s + (deskEnergy ? deskEnergy[cI][rI] : 0), 0) / Math.max(1, cells.length);
    const place = (items, choices) => {
      if (!items.length) return;
      let best = null;
      for (const [corner, dir] of choices) {
        const cells = cellsFor(items.length, corner, dir);
        if (cells.length < items.length) continue;
        const sc = score(cells);
        if (!best || sc < best.sc) best = { cells, sc };
      }
      if (!best) best = { cells: cellsFor(items.length, "tl", "down") };
      best.cells.forEach(([cI, rI], i) => { if (items[i]) { items[i].pos = { x: g.ox + cI * g.sx, y: g.oy + rI * g.sy }; taken.add(cI + "," + rI); } });
    };
    const all = [["tl", "down"], ["tr", "down"], ["bl", "down"], ["br", "down"], ["tl", "across"], ["tr", "across"], ["bl", "across"], ["br", "across"]];
    if (c.layout === "sides") { place(plan.games, [["tl", "down"]]); place(plan.apps, [["tr", "down"]]); }
    else if (c.layout === "left") { place(plan.games, [["tl", "down"]]); const used = Math.max(-1, ...plan.games.map(x => Math.round((x.pos.x - g.ox) / g.sx))); for (let r = 0; r < g.rows; r++) taken.add((used + 1) + "," + r); place(plan.apps, [["tl", "down"]]); }
    else if (c.layout === "top") { place(plan.games, [["tl", "across"]]); place(plan.apps, [["tl", "across"]]); }
    else { place(plan.games, all); place(plan.apps, all); }
    return g;
  }
  const alphaCache = new Map();
  function hasAlpha(url) {
    if (alphaCache.has(url)) return alphaCache.get(url);
    const p = new Promise(res => {
      const img = new Image();
      if (!url.startsWith("data:") && !url.startsWith("/")) img.crossOrigin = "anonymous";
      img.onerror = () => res(false);
      img.onload = () => {
        try {
          const c = document.createElement("canvas"); c.width = c.height = 32;
          const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 32, 32);
          const d = g.getImageData(0, 0, 32, 32).data; let clear = 0;
          for (let i = 0; i < 32; i++) for (const [x, y] of [[i, 0], [i, 31], [0, i], [31, i]]) if (d[(y * 32 + x) * 4 + 3] < 200) clear++;
          res(clear > 30);
        } catch { res(false); }
      };
      img.src = /^https:/.test(url) ? px(url) : url;
    });
    alphaCache.set(url, p);
    return p;
  }

  // One drawing of each setup icon, used for both the preview and the real desktop file, so they always match.
  const iconPngs = new Map();
  const loadOnce = s => new Promise(res => {
    if (!s) return res(null);
    const i = new Image();
    if (/^https:/.test(s)) i.crossOrigin = "anonymous";
    i.onload = () => (i.decode ? i.decode().catch(() => { }) : Promise.resolve()).then(() => res(i.naturalWidth ? i : null));
    i.onerror = () => res(null); i.src = s;
  });
  // Through the image cache first; if that fails, straight from the site, then once more after a pause.
  const loadImg = async url => {
    if (!/^https:/.test(url || "")) return loadOnce(url);
    return await loadOnce(px(url)) || await loadOnce(url) || await new Promise(r => setTimeout(r, 700)).then(() => loadOnce(px(url) + (px(url).includes("?") ? "&" : "?") + "r=1"));
  };
  const hexLum = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) & 255) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11; };
  function iconPng(x, tile) {
    const key = x.kind + ":" + x.name + ":" + tile;
    if (iconPngs.has(key)) return iconPngs.get(key);
    const p = (async () => {
      const S = 256, ins = 4, r = 40, w = S - ins * 2;
      const c = document.createElement("canvas"); c.width = c.height = S;
      const g = c.getContext("2d");
      const img = await loadImg(x.image);
      g.save(); g.beginPath(); g.roundRect(ins, ins, w, w, r); g.clip();
      const tileWith = (bg, pic, box, scale) => {
        g.fillStyle = bg; g.fillRect(0, 0, S, S);
        const sh = g.createLinearGradient(0, ins, 0, S * .6); sh.addColorStop(0, "rgba(255,255,255,.16)"); sh.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = sh; g.fillRect(0, 0, S, S);
        if (!pic) return;
        // Same visual weight for every logo: square ones fill `scale`, wide or tall ones may stretch further along their long side.
        const [bx, by, bw, bh] = box, asp = Math.max(bw / bh, bh / bw), long = Math.min(.84, scale * Math.min(1.3, Math.sqrt(asp)));
        const k = bw >= bh ? Math.min(w * long / bw, w * scale / bh) : Math.min(w * scale / bw, w * long / bh);
        g.imageSmoothingQuality = "high";
        g.drawImage(pic, bx, by, bw, bh, (S - bw * k) / 2, (S - bh * k) / 2, bw * k, bh * k);
      };
      if (!img) {
        if (x.image) iconPngs.delete(key); // try the picture again next time rather than keeping the letters
        tileWith(tile, null);
        const words = x.name.split(/\s+/), ini = (words.length > 1 ? words[0][0] + words[1][0] : x.name.slice(0, 2)).toUpperCase();
        g.fillStyle = hexLum(tile) > 150 ? "#1c1c1e" : "#fff"; g.font = "800 104px 'Segoe UI', sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ini, S / 2, S / 2 + 6);
      } else if (x.kind === "game") {
        // Cover art fills the icon, keeping the top (where the title and faces usually are).
        const iw = img.naturalWidth, ih = img.naturalHeight, k = Math.max(w / iw, w / ih), dw = iw * k, dh = ih * k;
        g.imageSmoothingQuality = "high";
        g.drawImage(img, ins + (w - dw) / 2, dh > w ? ins - (dh - w) * .16 : ins + (w - dh) / 2, dw, dh);
      } else {
        // Look at the logo: see-through background? plain border? how big is the drawing inside? how bright?
        const A = 128, a = document.createElement("canvas"); a.width = a.height = A;
        const ag = a.getContext("2d", { willReadFrequently: true }); ag.drawImage(img, 0, 0, A, A);
        let d; try { d = ag.getImageData(0, 0, A, A).data; } catch { d = null; }
        const iw = img.naturalWidth, ih = img.naturalHeight;
        if (!d) { tileWith(tile, img, [0, 0, iw, ih], .66); }
        else {
          const at = (X, Y) => (Y * A + X) * 4;
          let clear = 0, br = 0, bg2 = 0, bb = 0, bn = 0;
          for (let i = 0; i < A; i++) for (const [X, Y] of [[i, 0], [i, A - 1], [0, i], [A - 1, i]]) { const k = at(X, Y); if (d[k + 3] < 200) clear++; else { br += d[k]; bg2 += d[k + 1]; bb += d[k + 2]; bn++; } }
          const see = clear > A * 1.2;
          const border = bn ? [br / bn, bg2 / bn, bb / bn] : [0, 0, 0];
          let spread = 0, sn = 0;
          if (!see) for (let i = 0; i < A; i += 2) for (const [X, Y] of [[i, 0], [i, A - 1], [0, i], [A - 1, i]]) { const k = at(X, Y); spread += Math.abs(d[k] - border[0]) + Math.abs(d[k + 1] - border[1]) + Math.abs(d[k + 2] - border[2]); sn++; }
          const plain = !see && sn && spread / sn < 30;
          // The drawing's own box, so every logo ends up the same size.
          // Faint shadows, glows and stray specks don't count, or the logo would be measured too big and drawn too small.
          let x0 = A, y0 = A, x1 = -1, y1 = -1, lum = 0, ln = 0;
          const rows = new Array(A).fill(0), cols = new Array(A).fill(0);
          for (let Y = 0; Y < A; Y++) for (let X = 0; X < A; X++) {
            const k = at(X, Y);
            const ink = see ? d[k + 3] > 110 : plain ? Math.abs(d[k] - border[0]) + Math.abs(d[k + 1] - border[1]) + Math.abs(d[k + 2] - border[2]) > 60 : true;
            if (!ink) continue;
            rows[Y]++; cols[X]++;
            lum += (d[k] * .3 + d[k + 1] * .59 + d[k + 2] * .11) * (d[k + 3] / 255); ln += d[k + 3] / 255;
          }
          const minRun = 2;
          for (let i = 0; i < A; i++) { if (cols[i] >= minRun) { x0 = Math.min(x0, i); x1 = i; } if (rows[i] >= minRun) { y0 = Math.min(y0, i); y1 = i; } }
          if (x1 < x0 || y1 < y0) { x0 = 0; y0 = 0; x1 = A - 1; y1 = A - 1; }
          const box = [x0 / A * iw, y0 / A * ih, (x1 - x0 + 1) / A * iw, (y1 - y0 + 1) / A * ih];
          const L = ln ? lum / ln : 128;
          let inkN = 0; for (let i = y0; i <= y1; i++) inkN += rows[i];
          const bwA = x1 - x0 + 1, bhA = y1 - y0 + 1, cover = inkN / (bwA * bhA), squareish = Math.max(bwA / bhA, bhA / bwA) < 1.12;
          if (squareish && cover > .86 && bwA > A * .3) {
            // The logo is already an app icon (its own rounded square): it becomes the whole icon instead of a small square on a tile.
            // A touch of zoom hides its own rounded corners behind ours.
            const z = 1.07, [bx, by, bw, bh] = box, cx = bx + bw / 2, cy = by + bh / 2, hw = bw / 2 / z, hh = bh / 2 / z;
            g.fillStyle = tile; g.fillRect(0, 0, S, S);
            g.imageSmoothingQuality = "high"; g.drawImage(img, cx - hw, cy - hh, hw * 2, hh * 2, ins, ins, w, w);
          } else if (plain && Math.max(bwA / bhA, bhA / bwA) < 1.45 && cover > .45 && bwA * bhA < A * A * .7) {
            // A round or square picture on a plain backing (like a badge): drawn big, nearly to the edge.
            tileWith("#" + border.map(v => Math.round(v).toString(16).padStart(2, "0")).join(""), img, box, .9);
          } else if (!see && !plain && iw >= 96) {
            // A full picture (app artwork): it fills the icon like a cover.
            const k = Math.max(w / iw, w / ih), dw = iw * k, dh = ih * k;
            g.imageSmoothingQuality = "high"; g.drawImage(img, ins + (w - dw) / 2, ins + (w - dh) / 2, dw, dh);
          } else {
            let bg = plain ? "#" + border.map(v => Math.round(v).toString(16).padStart(2, "0")).join("") : tile;
            // Keep the logo readable: dark logos never sit on a dark tile, light ones never on a light tile.
            if (!plain && Math.abs(L - hexLum(tile)) < 70) bg = L < 128 ? "#ecebf3" : "#1d1c26";
            tileWith(bg, img, box, plain ? .7 : .64);
          }
        }
      }
      g.restore();
      return c.toDataURL("image/png");
    })();
    iconPngs.set(key, p);
    return p;
  }

  function drawDeskPreview() {
    const box = $("#dsPrev");
    if (!box || !deskInfo) return;
    const W = deskInfo.width, H = deskInfo.height, keep = new Set((state.deskSetup || []).flatMap(n => [deskName(n).toLowerCase() + ".lnk", deskName(n).toLowerCase() + ".exe"]));
    const pct = (v, of) => (v / of * 100).toFixed(3) + "%";
    const tile = tileColor();
    const existing = (deskInfo.icons || []).filter(ic => !keep.has(ic.name.toLowerCase())).map(ic => {
      const label = ic.name.startsWith("::") ? "Recycle Bin" : ic.name.replace(/\.(lnk|url)$/i, "");
      const art = /^rook$|amethyst ?arcade/i.test(label.trim()) ? `<img src="logo.png">` : ic.name.startsWith("::") ? `<span class="ds-glyph">${lineIc("trash")}</span>` : !/\.\w{2,4}$/.test(ic.name) ? `<span class="ds-glyph folder">${lineIc("folder")}</span>` : `<span class="ds-glyph">${lineIc("desktop")}</span>`;
      return `<div class="ds-ic old" style="left:${pct(ic.x, W)};top:${pct(ic.y, H)}"><span class="ds-art">${art}</span><b>${esc(label)}</b></div>`;
    });
    const items = deskPlan ? [...deskPlan.games, ...deskPlan.apps].filter(x => x.pos) : [];
    const mine = items.map((x, i) => `<div class="ds-ic new" style="left:${pct(x.pos.x, W)};top:${pct(x.pos.y, H)};animation-delay:${i * 22}ms" title="${esc(x.name)}"><img class="ds-png" data-i="${i}" alt=""><b>${esc(x.name)}</b></div>`);
    box.innerHTML = `${deskInfo.wallpaper ? `<img class="ds-wall" src="${deskInfo.wallpaper}">` : ""}<div class="ds-icons" style="--sc:${(box.clientWidth / W).toFixed(4)}">${existing.join("")}${mine.join("")}</div><div class="ds-taskbar"></div>`;
    $$(".ds-png", box).forEach(el => iconPng(items[+el.dataset.i], tile).then(src => { if (el.isConnected) el.src = src; }));
  }
  function drawDeskBuild() {
    const el = $("#dsBuild");
    if (!el) return;
    const c = setupCfg();
    const seg = (f, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(c[f]) === String(v) ? "on" : ""}" data-act="dsset" data-f="${f}" data-v="${v}">${l}</button>`).join("")}</div>`;
    const chips = (f, list) => `<div class="ds-chips">${list.map(v => `<button class="${c[f].includes(v) ? "on" : ""}" data-act="dstoggle" data-f="${f}" data-v="${esc(v)}">${esc(v)}</button>`).join("")}</div>`;
    const counts = deskPlan ? `${deskPlan.games.length} games · ${deskPlan.apps.length} apps` : "...";
    el.innerHTML = `<div class="ds-step"><span class="ds-n">1</span><div><b>Games</b>${seg("games", DESK_SIZES)}${+c.games ? chips("genres", GENRES.map(g => g[0])) : ""}</div></div>
      <div class="ds-step"><span class="ds-n">2</span><div><b>Apps</b>${seg("apps", DESK_SIZES)}${+c.apps ? chips("kinds", APP_KINDS) : ""}</div></div>
      <div class="ds-step"><span class="ds-n">3</span><div><b>Layout</b>${seg("layout", [["auto", "Calm spots"], ["sides", "Both sides"], ["left", "Left side"], ["top", "Along the top"]])}
        <b class="ds-sub">Logo tiles</b>${seg("tile", [["wallpaper", "Wallpaper"], ["dark", "Dark"], ["light", "Light"], ["accent", "Accent"]])}
        <b class="ds-sub">Icons open</b>${seg("opens", [["real", "The real thing"], ["standin", "Stand-in apps"]])}</div></div>
      <div class="ds-foot"><span class="muted">${counts}</span><div class="grow"></div>${(state.deskSetup || []).length ? `<button class="btn small glass" data-act="dsremove">Remove my setup</button>` : ""}</div>`;
  }
  async function refreshDesk(regen = true) {
    const token = ++deskToken;
    if (regen) { deskPlan = null; drawDeskBuild(); $("#dsPrev")?.classList.add("loading"); }
    const plan = regen ? await makePlan() : deskPlan;
    if (token !== deskToken) return;
    deskPlan = plan;
    if (deskInfo) layoutPlan(deskPlan, deskInfo);
    $("#dsPrev")?.classList.remove("loading");
    drawDeskBuild();
    drawDeskPreview();
  }
  async function applyDesk() {
    if (deskBusy || !deskPlan) return;
    const c = setupCfg(), tile = tileColor();
    const items = [...deskPlan.games, ...deskPlan.apps].filter(x => x.pos);
    if (!items.length) { toast("Nothing to add", "Pick some games or apps first", "", "desktop"); return; }
    deskBusy = true;
    modal(`<h2>Setting up your desktop</h2><p class="muted" style="margin:0" id="dsProg">Starting...</p><div class="ds-progress"><i id="dsBar"></i></div><div class="ds-log" id="dsLog"></div>`);
    const log = t => { const l = $("#dsLog"); if (l) l.insertAdjacentHTML("afterbegin", `<div>${t}</div>`); };
    for (const n of state.deskSetup || []) { try { await rpc("desktopRemoveClean", { name: n }); } catch { } try { await rpc("desktopRemove", { name: n }); } catch { } }
    const made = [], failed = [];
    for (const [i, x] of items.entries()) {
      const pr = $("#dsProg"); if (pr) pr.textContent = `Adding ${x.name} (${i + 1} of ${items.length})`;
      const bar = $("#dsBar"); if (bar) bar.style.width = ((i + 1) / items.length * 100) + "%";
      const mine = x.kind === "game" ? libraryGames().find(g => g.appid === x.it.appid && g.installed) : null;
      const target = x.kind === "game" ? (mine ? `steam://rungameid/${x.it.appid}` : `https://store.steampowered.com/app/${x.it.appid}/`) : x.a.site;
      const standIn = c.opens === "standin" ? guessExe(x.name) : "";
      const discord = standIn ? { clientId: state.settings.discordId, activity: peClean(presenceDefaults(x.name, x.image, target)), autoOn: false } : null;
      try {
        const png = await iconPng(x, tile);
        const r = await rpc("desktopAddClean", { name: x.name, target, png, standIn, discord });
        made.push({ name: x.name, file: r.file, x: x.pos.x, y: x.pos.y });
        log(`${lineIc("check")} ${esc(x.name)}`);
      } catch (e) { failed.push(x.name); log(`<span class="bad">${esc(x.name)}: ${esc(e.message)}</span>`); }
    }
    state.deskSetup = made.map(m => m.name);
    save();
    const pr = $("#dsProg"); if (pr) pr.textContent = "Arranging your icons...";
    for (let attempt = 0; attempt < 3; attempt++) {
      await new Promise(r => setTimeout(r, 900));
      const n = await rpc("desktopPlace", { items: made.map(m => ({ file: m.file, x: m.x, y: m.y })) }).catch(() => 0);
      if (n >= made.length) break;
    }
    deskBusy = false;
    closeModal();
    toast("Your desktop is set up", `${made.length} icons added${failed.length ? `, ${failed.length} skipped` : ""}`, "", "desktop");
    refreshDesktop();
    deskInfo = await rpc("desktopSetup").catch(() => deskInfo);
    refreshDesk(false);
  }
  async function removeDesk() {
    for (const n of state.deskSetup || []) { try { await rpc("desktopRemoveClean", { name: n }); } catch { } try { await rpc("desktopRemove", { name: n }); } catch { } }
    state.deskSetup = [];
    save();
    toast("Removed your desktop setup", "Your own icons were left alone", "", "trash");
    deskInfo = await rpc("desktopSetup").catch(() => deskInfo);
    refreshDesk(false);
  }
  // Same clean-up of the name that the app does for the file name, so "on desktop" matches.
  const deskName = n => n.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().replace(/\.+$/, "").slice(0, 80);
  /** Puts a shortcut on the desktop with this picture as its icon. */
  async function toDesktop(name, target, image, fit = false, standIn = "", standInMode = "running", discord = null) {
    try {
      if (standIn) toast("Building " + standIn, "Making the stand-in app...", "", "desktop");
      await rpc("desktopAdd", { name, target, image, fit, standIn, standInMode, discord });
      desktopNames.add(deskName(name));
      toast("Added to your desktop", name, image || "", "desktop");
      render(true);
    } catch (e) { toast("Couldn't add it to the desktop", e.message, "", "desktop"); }
  }
  async function offDesktop(name) {
    try { closeModal(); await rpc("desktopRemove", { name }); desktopNames.delete(deskName(name)); toast("Removed from your desktop", name, "", "trash"); render(true); }
    catch (e) { toast("Couldn't remove it", e.message, "", "trash"); }
  }
  // Each Add to Desktop button remembers its choices of artwork; the picker shows them.
  const deskChoices = new Map();
  let deskSeq = 0;
  /** choices: [{ url, label }] official artwork to offer first. app: an app (icons look best fitted on a tile). */
  function desktopButton(name, target, choices, app = false) {
    const id = "d" + ++deskSeq;
    deskChoices.set(id, { name, target, choices: (choices || []).filter(c => c && c.url), app });
    const on = desktopNames.has(deskName(name));
    return `<button class="btn glass ${on ? "on" : ""}" data-act="desk" data-pick="${id}">${lineIc(on ? "check" : "desktop")} ${on ? "On desktop" : "Add to Desktop"}</button>`;
  }

  /** Checks the saved application ID with the Discord app and says what happened. */
  async function testDiscord() {
    const id = state.settings.discordId;
    if (!id) { toast("Add an application ID first", "", "", "bolt"); return; }
    try {
      const r = await rpc("discordTest", { appId: id });
      toast(r.ok ? "Discord: it works" : "Discord didn't accept it", r.message, "", r.ok ? "check" : "bolt");
      const line = $("#discordResult");
      if (line) { line.textContent = r.message; line.style.color = r.ok ? "var(--green)" : "var(--red)"; }
    } catch (e) { toast("Couldn't check", e.message, "", "bolt"); }
  }

  // ------------------------------------------------------------------ the Dynamic Island at the top

  // Shows a Steam download first, then what's playing, then (or instead) CPU, RAM and ping.
  let topStats = null, music = null, downloads = [], islandHover = false;
  const knownDownloads = new Map();
  function drawIsland() {
    const el = $("#stats");
    if (!el) return;
    const mode = state.settings.island || "auto";
    if (mode === "off") { el.hidden = true; return; }
    el.hidden = false;
    const cls = s => (s == null ? "" : s);
    const statsHtml = () => {
      if (!topStats) return '<span class="isl-stats">PC stats…</span>';
      const tone = (v, w, b) => (v >= b ? "bad" : v >= w ? "warn" : "");
      return `<span class="isl-stats">CPU <b class="${tone(topStats.cpu, 80, 95)}">${topStats.cpu}%</b> RAM <b class="${tone(topStats.ram, 85, 95)}">${topStats.ram}%</b> Ping <b class="${tone(topStats.ping, 80, 150)}">${topStats.ping < 0 ? "-" : topStats.ping + " ms"}</b></span>`;
    };
    let kind = "stats", html = statsHtml();
    const d = downloads[0];
    if (mode === "auto" && d) {
      kind = "download";
      html = `<span class="isl-dl">${lineIc("download")}</span><span class="isl-title">${esc(d.name)}</span><span class="isl-pct">${Math.round(d.progress * 100)}%</span><span class="isl-bar"><i style="width:${(d.progress * 100).toFixed(1)}%"></i></span>`;
    } else if (mode === "auto" && music && !SHOW_SONG && /msedgewebview2|amethyst/i.test(music.app || "") && nowTrailer) {
      kind = "music";
      const eq = `<span class="isl-eq ${music.playing ? "on" : ""}"><i></i><i></i><i></i></span>`;
      const pos = music.duration > 0 ? Math.min(1, music.position / music.duration) : 0;
      html = `<div class="isl-row">${nowTrailer.cover ? `<img class="isl-art" src="${pxe(nowTrailer.cover)}">` : `<span class="isl-art blank">${lineIc("play")}</span>`}<span class="isl-title">${esc(nowTrailer.name)}</span>${eq}</div>
        <div class="isl-more"><div class="isl-meta"><b>${esc(nowTrailer.name)}</b><span>${esc(nowTrailer.label || "Trailer")}</span></div>
          <div class="isl-ctrl"><button class="big" data-act="trailertoggle" title="Play or pause">${music.playing ? '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : ic("play")}</button></div>
          <span class="isl-bar"><i style="width:${(pos * 100).toFixed(1)}%"></i></span></div>`;
    } else if (mode === "auto" && music && !/msedgewebview2|amethyst/i.test(music.app || "")) {
      kind = "music";
      const eq = `<span class="isl-eq ${music.playing ? "on" : ""}"><i></i><i></i><i></i></span>`;
      const pos = music.duration > 0 ? Math.min(1, music.position / music.duration) : 0;
      html = `<div class="isl-row">${music.art ? `<img class="isl-art" src="${esc(music.art)}">` : `<span class="isl-art blank">${lineIc("play")}</span>`}<span class="isl-title">${esc(music.title)}</span>${eq}</div>
        <div class="isl-more"><div class="isl-meta"><b>${esc(music.title)}</b><span>${esc(music.artist)}${music.app ? " · " + esc(music.app) : ""}</span></div>
          <div class="isl-ctrl"><button data-act="islmusic" data-v="previous" title="Previous">${ic("left")}</button><button class="big" data-act="islmusic" data-v="toggle" title="Play or pause">${music.playing ? '<svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>' : ic("play")}</button><button data-act="islmusic" data-v="next" title="Next">${ic("right")}</button></div>
          <span class="isl-bar"><i style="width:${(pos * 100).toFixed(1)}%"></i></span></div>`;
    }
    el.className = "top-island " + kind + (islandHover && kind === "music" ? " open" : "");
    if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
  }
  // Showcase recordings can pin a song in the island (index.html?song=…&artist=…&art=…&dur=…), playing or not.
  const SHOW_SONG = (() => { const q = new URLSearchParams(location.search); return q.get("song") ? { title: q.get("song"), artist: q.get("artist") || "", app: "Spotify", art: q.get("art") || "", duration: +q.get("dur") || 240, start: now() - (+q.get("at") || 30) * 1000 } : null; })();
  // Recording option: index.html?mute=1 keeps every trailer silent.
  const MUTE_ALL = new URLSearchParams(location.search).get("mute") === "1";
  async function pollMusic() {
    if ((state.settings.island || "auto") === "auto") {
      if (SHOW_SONG) music = { ...SHOW_SONG, playing: true, position: ((now() - SHOW_SONG.start) / 1000) % SHOW_SONG.duration };
      else try { music = await rpc("music"); } catch { music = null; }
      drawIsland();
    }
  }
  async function pollDownloads() {
    if ((state.settings.island || "auto") !== "auto") return;
    let now = [];
    try { now = await rpc("downloads"); } catch { }
    // A download that disappears has finished.
    for (const [id, name] of knownDownloads) if (!now.some(x => x.appid === id)) { toast("Finished downloading", name, "", "check"); knownDownloads.delete(id); loadLibrary(true); }
    for (const x of now) if (!knownDownloads.has(x.appid)) { knownDownloads.set(x.appid, x.name); toast("Downloading " + x.name, "Showing its progress in the island", "", "download"); }
    downloads = now;
    drawIsland();
  }
  setInterval(pollMusic, 1500);
  setInterval(pollDownloads, 4000);
  $("#stats").addEventListener("mouseenter", () => { islandHover = true; drawIsland(); });
  $("#stats").addEventListener("mouseleave", () => { islandHover = false; drawIsland(); });

  // ------------------------------------------------------------------ trailers and screenshots

  // Steam streams its trailers (HLS); the browser plays HLS itself or with hls.js, the standard open-source player.
  let hlsLib = null, activeHls = null;
  const loadHls = () => (hlsLib ||= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://cdn.jsdelivr.net/npm/hls.js@1.5.13/dist/hls.min.js";
    s.onload = () => resolve(window.Hls);
    s.onerror = reject;
    document.head.appendChild(s);
  }));
  /** Official YouTube trailers recorded on Wikidata, found by Steam app ID or Wikipedia article. */
  async function ytTrailers({ appid, wiki, qid }) {
    try {
      let q = qid || null;
      if (q) { }
      else if (appid) {
        const r = await getJson("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "query", list: "search", srsearch: "haswbstatement:P1733=" + appid, format: "json" }), 7 * 86400);
        q = r.query?.search?.[0]?.title;
      } else if (wiki) {
        const r = await getJson(WIKI + new URLSearchParams({ action: "query", titles: wiki, prop: "pageprops", ppprop: "wikibase_item", redirects: 1, format: "json", formatversion: 2 }), 7 * 86400);
        q = r.query?.pages?.[0]?.pageprops?.wikibase_item;
      }
      if (!q) return [];
      const e = await getJson("https://www.wikidata.org/w/api.php?" + new URLSearchParams({ action: "wbgetentities", ids: q, props: "claims", format: "json" }), 7 * 86400);
      return (e.entities?.[q]?.claims?.P1651 || []).map(c => c.mainsnak?.datavalue?.value).filter(Boolean).slice(0, 3)
        .map(id => ({ yt: id, thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, name: "Trailer" }));
    } catch { return []; }
  }
  /** Rook's own player for trailers (Steam's streams and YouTube), with sound on and the last volume remembered. */
  let activePlayer = null;
  const PI = {
    play: '<path d="M8 5.5v13l11-6.5z"/>',
    pause: '<rect x="6.5" y="5" width="4" height="14" rx="1.2"/><rect x="13.5" y="5" width="4" height="14" rx="1.2"/>',
    vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="s" d="M15.5 9a4 4 0 010 6M18 6.5a7.5 7.5 0 010 11"/>',
    mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="s" d="M16 9.5l5 5M21 9.5l-5 5"/>',
    full: '<path class="s" d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    exit: '<path class="s" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
  };
  const pIc = n => `<svg viewBox="0 0 24 24">${PI[n]}</svg>`;
  const clock = sec => !isFinite(sec) || sec < 0 ? "0:00" : Math.floor(sec / 60) + ":" + String(Math.floor(sec % 60)).padStart(2, "0");
  const ytFrames = new Map();
  window.addEventListener("message", e => {
    if (!/youtube/.test(e.origin)) return;
    let d; try { d = typeof e.data === "string" ? JSON.parse(e.data) : e.data; } catch { return; }
    const st = ytFrames.get(e.source);
    if (!st || !d) return;
    if (d.event === "onReady") st.ready = true;
    if (d.event === "infoDelivery" && d.info) { st.ready = true; Object.assign(st, d.info); }
    if (d.event === "onStateChange" && typeof d.info === "number") st.playerState = d.info;
  });
  function buildPlayer(box, m) {
    const set = state.settings;
    let vNow = set.volume ?? .7, mNow = !!set.muted, dragging = null, dragT = 0, idle = 0;
    box.classList.add("player");
    box.innerHTML = `<div class="pl-stage"></div><div class="pl-shield"></div><button class="pl-big" title="Play">${pIc("play")}</button>
      <div class="pl-bar"><button class="pl-btn" data-pl="toggle" title="Play or pause (Space)">${pIc("pause")}</button><span class="pl-time">0:00 / 0:00</span>
        <div class="pl-seek"><div class="pl-track"><i class="pl-buf"></i><i class="pl-fill"></i></div><span class="pl-knob"></span><span class="pl-tip"></span></div>
        <div class="pl-vol"><div class="pl-vs"><div class="pl-track"><i class="pl-vfill"></i></div></div><button class="pl-btn" data-pl="mute" title="Mute (M)">${pIc("vol")}</button></div>
        <button class="pl-btn" data-pl="full" title="Full screen (F)">${pIc("full")}</button></div>`;
    const q = sel => box.querySelector(sel), stage = q(".pl-stage");
    let api;
    if (m.yt) {
      stage.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(m.yt)}?autoplay=1&controls=0&disablekb=1&enablejsapi=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3&origin=${encodeURIComponent(location.origin)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
      const f = stage.querySelector("iframe");
      const st = { currentTime: 0, duration: 0, playerState: -1, videoLoadedFraction: 0 };
      const cmd = (func, args = []) => f.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args, id: 1, channel: "widget" }), "*");
      f.addEventListener("load", () => {
        ytFrames.set(f.contentWindow, st);
        let n = 0, applied = false;
        const hello = setInterval(() => {
          if (!box.isConnected || ++n > 60) return clearInterval(hello);
          if (!st.ready) { f.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: 1, channel: "widget" }), "*"); return; }
          if (!applied) { applied = true; cmd("setVolume", [vNow * 100]); mNow || SHOW_SONG || MUTE_ALL ? cmd("mute") : cmd("unMute"); cmd("playVideo"); clearInterval(hello); }
        }, 250);
      });
      api = {
        get t() { return st.currentTime || 0; }, get d() { return st.duration || 0; }, get paused() { return st.playerState !== 1 && st.playerState !== 3; },
        get buf() { return st.videoLoadedFraction || 0; },
        play: () => { st.playerState = 1; cmd("playVideo"); }, pause: () => { st.playerState = 2; cmd("pauseVideo"); },
        seek: t => { st.currentTime = t; cmd("seekTo", [t, true]); }, volume: (v, mu) => { cmd("setVolume", [v * 100]); mu ? cmd("mute") : cmd("unMute"); },
      };
    } else {
      stage.innerHTML = `<video poster="${pxe(m.thumb)}" autoplay playsinline preload="auto"></video>`;
      const v = stage.querySelector("video");
      v.volume = vNow; v.muted = mNow || !!SHOW_SONG || MUTE_ALL;
      // If Windows still refuses sound before a click, play muted rather than not at all.
      v.addEventListener("canplay", () => { if (v.paused && !box.dataset.userPaused) v.play().catch(() => { v.muted = true; mNow = true; v.play().catch(() => { }); draw(); }); }, { once: true });
      api = {
        get t() { return v.currentTime; }, get d() { return v.duration || 0; }, get paused() { return v.paused; },
        get buf() { try { return v.buffered.length ? v.buffered.end(v.buffered.length - 1) / (v.duration || 1) : 0; } catch { return 0; } },
        play: () => v.play().catch(() => { }), pause: () => v.pause(), seek: t => { v.currentTime = t; }, volume: (val, mu) => { v.volume = val; v.muted = mu; }, video: v,
      };
    }
    const draw = () => {
      if (!box.isConnected) return;
      const d = api.d, t = dragging === "seek" ? dragT : api.t, pct = d ? Math.min(100, t / d * 100) : 0;
      q(".pl-fill").style.width = pct + "%";
      q(".pl-knob").style.left = pct + "%";
      q(".pl-buf").style.width = Math.min(100, api.buf * 100) + "%";
      q(".pl-time").textContent = clock(t) + " / " + clock(d);
      const p = api.paused;
      if (p !== box._p) { box._p = p; q('[data-pl="toggle"]').innerHTML = pIc(p ? "play" : "pause"); box.classList.toggle("paused", p); if (p) box.classList.remove("idle"); }
      q(".pl-vfill").style.width = (mNow ? 0 : vNow * 100) + "%";
      const vi = mNow || !vNow ? "mute" : "vol";
      if (vi !== box._v) { box._v = vi; q('[data-pl="mute"]').innerHTML = pIc(vi); }
    };
    const toggle = () => { if (api.paused) { delete box.dataset.userPaused; api.play(); } else { box.dataset.userPaused = 1; api.pause(); } setTimeout(draw, 60); };
    const setVol = (v, mu) => { vNow = Math.max(0, Math.min(1, v)); mNow = mu; set.volume = vNow; set.muted = mNow; save(); api.volume(vNow, mNow); draw(); };
    const mute = () => { const audible = !mNow && vNow > 0; setVol(audible ? vNow : vNow || .7, audible); };
    const full = () => { document.fullscreenElement ? document.exitFullscreen() : box.requestFullscreen?.().catch(() => { }); };
    const frac = (el, e) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    box.onclick = e => {
      const b = e.target.closest("[data-pl]");
      if (b) { const a = b.dataset.pl; if (a === "toggle") toggle(); else if (a === "mute") mute(); else full(); return; }
      if (e.target.closest(".pl-shield, .pl-big")) toggle();
    };
    box.ondblclick = e => { if (e.target.closest(".pl-shield")) full(); };
    box.onfullscreenchange = () => { q('[data-pl="full"]').innerHTML = pIc(document.fullscreenElement === box ? "exit" : "full"); };
    const seekEl = q(".pl-seek"), vsEl = q(".pl-vs");
    seekEl.onpointerdown = e => { dragging = "seek"; seekEl.setPointerCapture(e.pointerId); dragT = frac(seekEl, e) * api.d; draw(); };
    seekEl.onpointermove = e => { const f = frac(seekEl, e); q(".pl-tip").textContent = clock(f * api.d); q(".pl-tip").style.left = f * 100 + "%"; if (dragging === "seek") { dragT = f * api.d; draw(); } };
    seekEl.onpointerup = () => { if (dragging === "seek") { api.seek(dragT); dragging = null; setTimeout(draw, 150); } };
    vsEl.onpointerdown = e => { dragging = "vol"; vsEl.setPointerCapture(e.pointerId); setVol(frac(vsEl, e), false); };
    vsEl.onpointermove = e => { if (dragging === "vol") setVol(frac(vsEl, e), false); };
    vsEl.onpointerup = () => { dragging = null; };
    const wake = () => { box.classList.remove("idle"); clearTimeout(idle); idle = setTimeout(() => { if (!api.paused && !dragging && box.isConnected) box.classList.add("idle"); }, 2200); };
    box.onmousemove = wake;
    box.onmouseleave = () => { if (!api.paused) box.classList.add("idle"); };
    wake();
    const timer = setInterval(() => { if (!box.isConnected || activePlayer?.box !== box) { clearInterval(timer); return; } draw(); }, 200);
    return { box, api, toggle, mute, full };
  }
  /** Shows one trailer or screenshot in the big media box. */
  async function playMedia(m, box) {
    try { activeHls?.destroy(); } catch { }
    activeHls = null;
    activePlayer = null;
    if (!m || !box) return;
    box.classList.remove("player", "paused", "idle");
    box.onclick = box.ondblclick = box.onmousemove = box.onmouseleave = null;
    if (m.yt) { activePlayer = buildPlayer(box, m); return; }
    if (m.hls || m.src) {
      const player = activePlayer = buildPlayer(box, m), v = player.api.video;
      if (m.src) { v.src = m.src; return; }
      if (v.canPlayType("application/vnd.apple.mpegurl")) { v.src = m.hls; return; }
      try {
        const Hls = await loadHls();
        if (Hls?.isSupported() && box.contains(v)) { activeHls = new Hls(); activeHls.loadSource(m.hls); activeHls.attachMedia(v); return; }
      } catch { }
      box.classList.remove("player"); activePlayer = null;
      box.innerHTML = `<img src="${pxe(m.thumb)}">`;
      return;
    }
    box.innerHTML = `<img src="${pxe(m.full || m.thumb)}">`;
  }
  /** The media box with a strip of thumbnails; trailers first, marked with a play badge. */
  const mediaBox = media => !media.length ? "" : `<div class="box"><div class="media" id="media"></div><div class="thumbs">${media.map((m, i) =>
    `<button class="${i === 0 ? "on" : ""} ${m.yt || m.hls || m.src ? "vid" : ""}" data-act="media" data-i="${i}" title="${esc(m.name || "")}"><img src="${pxe(m.thumb)}" loading="lazy">${m.yt ? '<span class="yt">YouTube</span>' : ""}</button>`).join("")}</div></div>`;
  let currentMedia = [], mediaGame = null, nowTrailer = null;
  function startMedia(media, game = null) {
    currentMedia = media;
    mediaGame = game;
    PAGES.app.showMedia = i => {
      const m = currentMedia[i];
      nowTrailer = m && (m.yt || m.hls || m.src) && mediaGame ? { ...mediaGame, label: m.yt ? "Trailer on YouTube" : m.name ? "Trailer · " + m.name : "Trailer" } : null;
      playMedia(m, $("#media")); $$(".thumbs button").forEach((b, j) => b.classList.toggle("on", i === j));
    };
    if (media.length) PAGES.app.showMedia(0);
  }

  // ------------------------------------------------------------------ this PC, for "Can you run it?"

  let pcSpecs = null;
  const loadSpecs = async () => (pcSpecs ||= await rpc("pcSpecs").catch(() => null));
  const TONES = { good: ["#30d158", "Runs great"], ok: ["#0a84ff", "Can run it"], mid: ["#ffd60a", "Might struggle"], bad: ["#ff453a", "Probably can't run it"], unknown: ["#8e8e93", "Couldn't check"] };
  function canRunBox(d) {
    if (!pcSpecs || !d.pc_requirements || Array.isArray(d.pc_requirements)) return "";
    const r = CanRun.check(pcSpecs, d.pc_requirements.minimum, d.pc_requirements.recommended);
    const color = TONES[r.tone][0];
    const label = { rec: ["Meets recommended", "#30d158"], min: ["Meets minimum", "#0a84ff"], low: ["Below minimum", "#ff453a"], "?": ["Couldn't tell", "#8e8e93"] };
    return `<div class="box canrun"><h3>Can you run it?</h3>
      <div class="cr-verdict" style="--tone:${color}"><span class="cr-dot"></span><div><b>${esc(r.verdict)}</b><small>Your PC compared with ${r.hasRec ? "the minimum and recommended" : "the minimum"} specs</small></div></div>
      ${r.rows.map(x => `<div class="cr-row"><div class="cr-part">${esc(x.part)}<small>${esc(x.yours || "?")}</small></div><span class="cr-tag" style="--tone:${label[x.result][1]}">${label[x.result][0]}</span></div>`).join("")}
      ${fpsBox(d)}
      <p class="muted" style="font-size:11.5px;margin:12px 0 0">An estimate from your parts and the game's listed specs.</p></div>`;
  }

  // ------------------------------------------------------------------ Discord mode

  // Rook shows "Playing <game>" on your Discord profile itself (no desktop shortcut needed).
  let presence = { on: false, game: "", status: "Off", since: 0 }, presenceTimer = 0;
  const discordButton = (name, image, url) => presence.on && presence.game === name
    ? `<button class="btn glass on" data-act="presence" data-name="${esc(name)}" data-image="${esc(image || "")}" data-url="${esc(url || "")}">${DISCORD_SVG} On Discord</button>`
    : `<button class="btn glass" data-act="presence" data-name="${esc(name)}" data-image="${esc(image || "")}" data-url="${esc(url || "")}">${DISCORD_SVG} Show on Discord</button>`;
  function presenceSheet(name, image, url) {
    const live = presence.on && presence.game === name;
    peCur = presenceDefaults(name, image, url);
    peOpened = 0;
    modal(`<h2>Show on Discord</h2><p class="muted" style="margin:0">Choose what your profile says. It stays while it's on; stop it here or from the pill at the bottom.</p>
      <div id="peBox"></div>
      <div class="pick-foot"><div class="grow"></div>${live ? '<button class="btn small danger" data-act="presencestop">Stop</button>' : ""}
        <button class="btn accent small" data-act="presencego">${live ? "Update" : "Start"}</button></div>`);
    drawPE();
    findSteamButton(peCur);
  }
  async function presenceStart() {
    const o = peCur;
    if (!o) return;
    peRemember(o);
    closeModal();
    try {
      presence = await rpc("presenceSet", { appId: state.settings.discordId, activity: peClean(o) });
      toast("Showing on Discord", actVerb(o.type) + " " + o.name, o.image, "check");
      pollPresence();
      render(true);
    } catch (e) { toast("Couldn't show it on Discord", e.message, "", "bolt"); }
  }
  async function presenceStop() {
    closeModal();
    presence = await rpc("presenceClear").catch(() => presence);
    drawPill();
    render(true);
    toast("Stopped showing on Discord", "", "", "check");
  }
  function pollPresence() {
    clearInterval(presenceTimer);
    const tick = async () => { try { presence = await rpc("presenceStatus"); } catch { } drawPill(); if (!presence.on) clearInterval(presenceTimer); };
    tick();
    presenceTimer = setInterval(tick, 3000);
  }
  function drawHomeDiscord() {
    const el = $("#homeDiscord");
    if (!el) return;
    el.innerHTML = presence.on
      ? `<div class="mini-txt"><small>ON DISCORD</small><b>${actVerb(presence.kind)} ${esc(presence.game)}</b><span>${esc(presence.status)}</span></div><button class="btn small danger" data-act="presencestop">Stop</button>`
      : `<div class="mini-txt"><small>DISCORD</small><b>Not showing a game</b><span>Open any game and press Show on Discord</span></div><span class="disc-ic">${DISCORD_SVG}</span>`;
  }
  function drawPill() {
    drawHomeDiscord();
    const el = $("#presencePill");
    if (!presence.on) { el.hidden = true; return; }
    const s = Math.max(0, Math.floor(Date.now() / 1000 - presence.since));
    const t = (s >= 3600 ? Math.floor(s / 3600) + ":" : "") + String(Math.floor(s / 60) % 60).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    el.innerHTML = `<span class="pp-dot ${presence.status === "Showing on Discord" ? "" : "warn"}"></span>${DISCORD_SVG}<span><b>${esc(presence.game)}</b> · ${presence.status === "Showing on Discord" ? t : esc(presence.status)}</span><button data-act="presencestop">Stop</button>`;
    el.hidden = false;
  }
  setInterval(() => { if (presence.on) drawPill(); }, 1000);


  // ------------------------------------------------------------------ Discord status editor (shared by "Show on Discord" and stand-in apps)

  const ACT_TYPES = [[0, "Playing", "PLAYING"], [2, "Listening", "LISTENING TO"], [3, "Watching", "WATCHING"], [5, "Competing", "COMPETING IN"]];
  const actVerb = t => ({ 0: "Playing", 2: "Listening to", 3: "Watching", 5: "Competing in" }[t] || "Playing");
  const GAME_PRESENCE = { details: "", state: "In game", chips: ["In game", "In a match", "In the menus", "Exploring", "Ranked", "Grinding", "Speedrunning", "AFK"] };
  const CAT_PRESENCE = {
    "Reverse engineering": { details: "Reverse engineering", state: "Analysing a binary", chips: ["Analysing a binary", "Reading assembly", "Patching a binary", "Debugging", "Writing a script"] },
    Development: { details: "Writing code", state: "Working on a project", chips: ["Working on a project", "Fixing bugs", "Shipping a feature", "Code review", "Learning"] },
    Creative: { details: "Creating", state: "Working on a design", chips: ["Working on a design", "Editing", "Sketching", "Rendering", "Exporting"] },
    "Streaming & media": { details: "Streaming", state: "Live now", chips: ["Live now", "Recording", "Editing a video", "Watching a film"] },
    Social: { details: "Chatting", state: "With friends", chips: ["With friends", "In a call", "Catching up"] },
    Browsers: { details: "Browsing", state: "Researching", chips: ["Researching", "Reading", "Shopping"] },
    Gaming: { details: "In the launcher", state: "Picking a game", chips: ["Picking a game", "Downloading", "Updating"] },
    Utilities: { details: "Tinkering", state: "Tuning my PC", chips: ["Tuning my PC", "Cleaning up", "Benchmarking"] },
    Productivity: { details: "Getting things done", state: "Focused", chips: ["Focused", "In a meeting", "Planning"] },
    AI: { details: "Talking to AI", state: "Brainstorming", chips: ["Brainstorming", "Writing", "Coding"] },
    "Music & audio": { type: 2, details: "Music", state: "Making a beat", chips: ["Making a beat", "Mixing", "Recording vocals", "Listening"] },
    "Files & cloud": { details: "Organising files", state: "Syncing", chips: ["Syncing", "Backing up"] },
    "Remote & sharing": { details: "Remote session", state: "Helping a friend", chips: ["Helping a friend", "Working remotely"] },
    "Security & privacy": { details: "Staying safe", state: "Scanning", chips: ["Scanning", "Connected to a VPN"] },
  };
  /** The status to start from: your last one for this game or app, else sensible defaults for its kind. */
  /** The official Steam store page for a Steam link (store page or steam://rungameid), else "". */
  const steamStorePage = url => { const m = String(url || "").match(/store\.steampowered\.com\/app\/(\d+)|^steam:\/\/(?:rungameid|run|install|nav\/games\/details)\/(\d+)/); return m ? `https://store.steampowered.com/app/${m[1] || m[2]}/` : ""; };
  const isStockButton = b => !b || !b.label?.trim() || b.label === "View game" || b.label === "Get on Steam" || !!steamStorePage(b.url);
  function presenceDefaults(name, image, url) {
    const app = APPS.find(a => a.name === name), p = app ? CAT_PRESENCE[app.cat] || { details: "", state: "", chips: [] } : GAME_PRESENCE;
    const steam = steamStorePage(url), link = steam || (/^https:/.test(url || "") ? url : "");
    // Games on Steam get the same button Discord shows for verified games: "Get on Steam", to the official store page.
    const first = steam ? { label: "Get on Steam", url: steam } : { label: (app ? "Get " + name : "View game").slice(0, 32), url: link };
    const base = { name, type: p.type || 0, details: p.details, state: p.state, imageText: name, timer: "elapsed", minutes: 30, ago: 0, party: false, partyCur: 1, partyMax: 4, show: "name",
      buttons: [first, { label: "", url: "" }] };
    const saved = (state.presenceCfg || {})[name] || {};
    const out = { ...base, ...saved, image: /^https:/.test(image || "") ? image : "", chips: p.chips };
    // Older saved statuses still said "View game": swap in the Steam button unless you wrote your own.
    if (steam && saved.buttons && isStockButton(saved.buttons[0])) out.buttons = [first, saved.buttons[1] || { label: "", url: "" }];
    return out;
  }
  /** For a game with no Steam link yet, find its store page by exact name and give it the Get on Steam button. */
  async function findSteamButton(o) {
    if (APPS.some(a => a.name === o.name) || steamStorePage(o.buttons[0]?.url) || !isStockButton(o.buttons[0])) return;
    try {
      const simple = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
      const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(o.name)}&cc=${cc()}&l=english`, 7 * 86400);
      const hit = (r.items || []).find(x => simple(x.name) === simple(o.name));
      if (hit && peCur === o) { o.buttons[0] = { label: "Get on Steam", url: `https://store.steampowered.com/app/${hit.id}/` }; drawPE(); }
    } catch { }
  }
  /** Only what Discord takes. */
  const peClean = o => ({ name: o.name, type: o.type, details: o.details, state: o.state, image: o.image, imageText: o.imageText, timer: o.timer, minutes: +o.minutes || 30, ago: Math.max(0, +o.ago || 0),
    party: !!o.party, partyCur: +o.partyCur || 1, partyMax: +o.partyMax || 1, show: o.show, buttons: o.buttons.filter(b => b.label.trim() && /^https:\/\//.test(b.url.trim())) });
  function peRemember(o) {
    const { image, chips, ...keep } = o;
    state.presenceCfg = { ...(state.presenceCfg || {}), [o.name]: keep };
    save();
  }
  let peCur = null, peOpened = 0;
  function peView(o) {
    const [, , label] = ACT_TYPES.find(t => t[0] === o.type) || ACT_TYPES[0];
    const party = o.party ? ` (${Math.min(+o.partyCur || 1, +o.partyMax || 1)} of ${+o.partyMax || 1})` : "";
    const line = o.show === "details" ? o.details : o.show === "state" ? o.state : o.name;
    const btns = o.buttons.filter(b => b.label.trim());
    return `<div class="dp"><small>${label}</small>
      <div class="dp-body">${o.image ? `<img src="${pxe(o.image)}" alt="">` : `<div class="dp-blank">${DISCORD_SVG}</div>`}
        <div class="dp-txt"><b>${esc(o.name)}</b>${o.details.trim().length > 1 ? `<span>${esc(o.details)}</span>` : ""}${o.state.trim().length > 1 ? `<span>${esc(o.state)}${party}</span>` : party ? `<span>${party.trim()}</span>` : ""}
          ${o.timer === "none" ? "" : `<span class="dp-time" data-mode="${o.timer}" data-min="${+o.minutes || 30}" data-ago="${+o.ago || 0}"></span>`}</div></div>
      ${btns.length ? `<div class="dp-btns">${btns.map(b => `<span>${esc(b.label)}</span>`).join("")}</div>` : ""}</div>
      <p class="dp-list">In the member list: <b>${esc(actVerb(o.type))} ${esc(line.trim() || o.name)}</b></p>`;
  }
  function peHtml(o) {
    const seg = (field, opts) => `<div class="seg">${opts.map(([v, l]) => `<button class="${String(o[field]) === String(v) ? "on" : ""}" data-act="pe" data-f="${field}" data-v="${v}">${l}</button>`).join("")}</div>`;
    return `<div class="pe"><div id="pePrev">${peView(o)}</div>
      <div class="pe-grid">
        <span class="pe-l">Activity</span>${seg("type", ACT_TYPES.map(t => [t[0], t[1]]))}
        <span class="pe-l">Name</span><input class="pe-in" data-pe="name" value="${esc(o.name)}" maxlength="128" spellcheck="false">
        <span class="pe-l">First line</span><input class="pe-in" data-pe="details" value="${esc(o.details)}" maxlength="128" placeholder="e.g. Reverse engineering" spellcheck="false">
        <span class="pe-l">Second line</span><div><input class="pe-in" data-pe="state" value="${esc(o.state)}" maxlength="128" placeholder="e.g. Analysing a binary" spellcheck="false">
          ${o.chips?.length ? `<div class="pe-chips">${o.chips.map(c => `<button class="${o.state === c ? "on" : ""}" data-act="pechip" data-v="${esc(c)}">${esc(c)}</button>`).join("")}</div>` : ""}</div>
        <span class="pe-l">Party</span><div class="pe-inline"><button class="switch ${o.party ? "on" : ""}" data-act="peparty"></button>
          ${o.party ? `<input class="pe-in num" type="number" min="1" max="999" data-pe="partyCur" value="${+o.partyCur || 1}"><span class="muted">of</span><input class="pe-in num" type="number" min="1" max="999" data-pe="partyMax" value="${+o.partyMax || 4}"><span class="muted">people</span>` : `<span class="muted">Shows “(1 of 5)” after the second line</span>`}</div>
        <span class="pe-l">Timer</span><div class="pe-inline">${seg("timer", [["elapsed", "Time elapsed"], ["countdown", "Countdown"], ["none", "Off"]])}
          ${o.timer === "countdown" ? `<input class="pe-in num" type="number" min="1" max="1440" data-pe="minutes" value="${+o.minutes || 30}"><span class="muted">min left</span>` : ""}
          ${o.timer === "elapsed" ? `<span class="muted">started</span><input class="pe-in num" type="number" min="0" max="5940" data-pe="ago" value="${+o.ago || 0}"><span class="muted">min ago</span>` : ""}</div>
        <span class="pe-l">Member list</span>${seg("show", [["name", "Name"], ["details", "First line"], ["state", "Second line"]])}
        <span class="pe-l">Buttons</span><div class="pe-btns">${o.buttons.map((b, i) => `<div><input class="pe-in" data-pe="b${i}label" value="${esc(b.label)}" maxlength="32" placeholder="Label" spellcheck="false"><input class="pe-in" data-pe="b${i}url" value="${esc(b.url)}" placeholder="https://..." spellcheck="false"></div>`).join("")}
          <small class="muted">Other people see these on your profile (Discord hides them from you).</small></div>
      </div></div>`;
  }
  function drawPE() { const box = $("#peBox"); if (box && peCur) { box.innerHTML = peHtml(peCur); peOpened ||= Date.now(); tickPE(); } }
  function tickPE() {
    for (const el of $$(".dp-time")) {
      const s = Math.floor((Date.now() - (peOpened || Date.now())) / 1000);
      const f = n => (n >= 3600 ? Math.floor(n / 3600) + ":" : "") + String(Math.floor(n / 60) % 60).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
      el.textContent = el.dataset.mode === "countdown" ? f(Math.max(0, +el.dataset.min * 60 - s)) + " left" : f(s + (+el.dataset.ago || 0) * 60) + " elapsed";
    }
  }
  setInterval(tickPE, 1000);
  document.addEventListener("input", e => {
    const f = e.target.dataset?.pe;
    if (!f || !peCur) return;
    const v = e.target.value;
    const m = f.match(/^b(\d)(label|url)$/);
    if (m) peCur.buttons[+m[1]][m[2]] = v; else peCur[f] = v;
    const prev = $("#pePrev"); if (prev) { prev.innerHTML = peView(peCur); tickPE(); }
  });

  // ------------------------------------------------------------------ icon picker

  /** Pictures with a see-through background (logos) are fitted; photos and covers fill the whole icon. */
  function autoFit(url) {
    if (!url) return;
    const img = new Image();
    if (!url.startsWith("data:") && !url.startsWith("/")) img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 48;
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, 48, 48);
        const d = g.getImageData(0, 0, 48, 48).data;
        let clear = 0;
        for (let i = 0; i < 48; i++) for (const [x, y] of [[i, 0], [i, 47], [0, i], [47, i]]) if (d[(y * 48 + x) * 4 + 3] < 200) clear++;
        const fit = clear > 48;
        if (pick && pick.selected === url && pick.fit !== fit) { pick.fit = fit; if (pick.view !== "discord") drawPicker(); }
      } catch { }
    };
    img.src = /^https:/.test(url) ? px(url) : url;
  }

  // The real .exe names of well-known games and apps, for stand-ins; anything else gets its name without spaces.
  const EXES = {
    "grand theft auto v": "GTA5.exe", "grand theft auto v enhanced": "GTA5_Enhanced.exe", "grand theft auto v legacy": "GTA5.exe", "cyberpunk 2077": "Cyberpunk2077.exe",
    "counter-strike 2": "cs2.exe", "minecraft": "Minecraft.exe", "elden ring": "eldenring.exe", "red dead redemption 2": "RDR2.exe", "forza horizon 5": "ForzaHorizon5.exe",
    "forza horizon 4": "ForzaHorizon4.exe", "forza horizon 6": "ForzaHorizon6.exe", "fortnite": "FortniteClient-Win64-Shipping.exe", "roblox": "RobloxPlayerBeta.exe",
    "valorant": "VALORANT.exe", "rocket league": "RocketLeague.exe", "apex legends": "r5apex.exe", "baldur's gate 3": "bg3.exe", "dota 2": "dota2.exe",
    "pubg: battlegrounds": "TslGame.exe", "rust": "RustClient.exe", "hogwarts legacy": "HogwartsLegacy.exe", "the witcher 3: wild hunt": "witcher3.exe",
    "helldivers 2": "helldivers2.exe", "marvel rivals": "Marvel-Win64-Shipping.exe", "black myth: wukong": "b1-Win64-Shipping.exe", "terraria": "Terraria.exe",
    "stardew valley": "Stardew Valley.exe", "lethal company": "Lethal Company.exe", "among us": "Among Us.exe", "fall guys": "FallGuys_client_game.exe",
    "ida pro": "ida64.exe", "ghidra": "ghidra.exe", "x64dbg": "x64dbg.exe", "binary ninja": "binaryninja.exe", "cheat engine": "cheatengine-x86_64.exe",
    "wireshark": "Wireshark.exe", "hxd": "HxD.exe", "visual studio code": "Code.exe", "visual studio": "devenv.exe", "discord": "Discord.exe", "spotify": "Spotify.exe",
    "obs studio": "obs64.exe", "blender": "blender.exe", "adobe photoshop": "Photoshop.exe", "adobe premiere pro": "Adobe Premiere Pro.exe",
    "davinci resolve": "Resolve.exe", "google chrome": "chrome.exe", "brave": "brave.exe", "firefox": "firefox.exe", "steam": "steam.exe",
    "epic games launcher": "EpicGamesLauncher.exe", "unity": "Unity.exe", "unreal engine": "UnrealEditor.exe", "notepad++": "notepad++.exe", "capcut": "CapCut.exe",
  };
  const guessExe = name => EXES[name.toLowerCase().replace(/[™®]/g, "").trim()] || (name.replace(/[^A-Za-z0-9]+/g, "") || "Game") + ".exe";

  let pick = null;
  function iconPicker(id) {
    const d = deskChoices.get(id);
    if (!d) return;
    pick = { ...d, selected: d.choices[0]?.url || "", fit: false, results: [], mine: null, standIn: false, exe: guessExe(d.name), mode: "running", discord: true, view: "",
      dcfg: presenceDefaults(d.name, d.choices[0]?.url || "", d.target) };
    drawPicker();
    autoFit(pick.selected);
    searchCommons(d.app ? d.name + " logo" : d.name);
  }
  function drawPicker() {
    const p = pick, on = desktopNames.has(deskName(p.name));
    if (p.view === "discord") {
      modal(`<h2>Discord status for ${esc(p.name)}</h2><p class="muted" style="margin:0">What the stand-in app shows on your profile while it's open. Its window has a switch to turn this on and off.</p>
        <div id="peBox"></div><div class="pick-foot"><div class="grow"></div><button class="btn accent small" data-act="pickdback">Done</button></div>`);
        drawPE();
      return;
    }
    const tile = (url, label) => `<button class="icon-choice ${p.selected === url ? "on" : ""}" data-act="pickicon" data-url="${esc(url)}" title="${esc(label)}"><span class="ic-prev ${p.fit ? "fit" : ""}"><img src="${pxe(url)}" loading="lazy" onerror="dropChoice(this)"></span><small>${esc(label)}</small></button>`;
    modal(`<h2>Icon for ${esc(p.name)}</h2><p class="muted" style="margin:0">Pick the picture your desktop shortcut uses.</p>
      <div class="pick-head"><span class="label">Official artwork</span></div>
      <div class="icon-grid">${p.choices.map(c => tile(c.url, c.label)).join("") || '<p class="muted">None for this one.</p>'}${p.mine ? tile(p.mine.data, p.mine.name) : ""}</div>
      <div class="pick-head"><span class="label">Public images</span><label class="mini-search" style="width:280px">${ic("search")}<input id="commonsSearch" value="${esc(p.query || "")}" placeholder="Search Wikimedia Commons"></label></div>
      <div class="icon-grid" id="commonsGrid">${p.results === null ? '<div class="spinner" style="margin:14px auto"></div>' : p.results.map(r => tile(r.url, r.label)).join("") || '<p class="muted">No pictures found. Try other words, like “Ada Lovelace”.</p>'}</div>
      <div class="pick-head"><span class="label">Opens</span></div>
      <div class="opens">
        <div class="seg"><button class="${p.standIn ? "" : "on"}" data-act="pickstand" data-v="">The real thing</button><button class="${p.standIn ? "on" : ""}" data-act="pickstand" data-v="1">Stand-in app</button></div>
        ${p.standIn ? `<label class="mini-search exe-name"><input id="exeName" value="${esc(p.exe)}" spellcheck="false" placeholder="Game.exe"></label>
          <div class="seg"><button class="${p.mode === "running" ? "on" : ""}" data-act="pickmode" data-v="running">“It's running”</button><button class="${p.mode === "blank" ? "on" : ""}" data-act="pickmode" data-v="blank">Blank screen</button></div>` : ""}
      </div>
      ${p.standIn ? `<div class="opens discord-row"><span class="disc-ic">${DISCORD_SVG}</span><div class="opens-label"><b>Discord</b><small>${esc(actVerb(p.dcfg.type))} ${esc(p.dcfg.name)}${p.dcfg.details ? " · " + esc(p.dcfg.details) : ""}${p.dcfg.state ? " · " + esc(p.dcfg.state) : ""}${p.dcfg.party ? ` (${p.dcfg.partyCur} of ${p.dcfg.partyMax})` : ""}</small></div>
        <button class="btn glass small" data-act="pickdedit">Edit status</button><span class="opens-sw"><small>On at start</small><button class="switch ${p.discord ? "on" : ""}" data-act="pickdiscord"></button></span></div>` : ""}
      <p class="muted opens-note">${p.standIn ? `A tiny app named <b>${esc(p.exe)}</b> with this icon. It has no game or app inside: opening it ${p.mode === "blank" ? "shows a blank window titled “" + esc(p.name) + "” (Esc closes it)" : "shows a starting screen, then “" + esc(p.name) + " is running”"}.` : "Launches the game if it's installed, otherwise opens its store page or official site."}</p>
      <div class="pick-foot"><button class="btn glass small" data-act="pickmine">${lineIc("folder")} From my PC...</button>
        <div class="seg"><button class="${p.fit ? "" : "on"}" data-act="pickfit" data-v="">Fill</button><button class="${p.fit ? "on" : ""}" data-act="pickfit" data-v="1">Fit</button></div>
        <div class="grow"></div>${on ? `<button class="btn small danger" data-act="offdesk" data-name="${esc(p.name)}">Remove</button>` : ""}
        <button class="btn accent small" data-act="pickgo" ${p.selected ? "" : "disabled"}>${on ? "Update shortcut" : "Add to Desktop"}</button></div>`);
    const input = $("#commonsSearch");
    input?.addEventListener("keydown", e => { if (e.key === "Enter") searchCommons(input.value); });
    $("#exeName")?.addEventListener("input", e => { pick.exe = e.target.value; const b = $(".opens-note b"); if (b) b.textContent = pick.exe; });
  }
  /** Free images on Wikimedia Commons, for icons other than the official ones. */
  async function searchCommons(q) {
    if (!pick) return;
    pick.query = q;
    pick.results = null;
    drawPicker();
    try {
      const r = await getJson("https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({ action: "query", generator: "search", gsrsearch: q + " filetype:bitmap|drawing", gsrnamespace: 6, gsrlimit: 18, prop: "imageinfo", iiprop: "url", iiurlwidth: 256, format: "json", formatversion: 2 }), 86400);
      if (!pick || pick.query !== q) return;
      pick.results = (r.query?.pages || []).filter(x => x.imageinfo?.[0]?.thumburl).sort((a, b) => a.index - b.index).map(x => ({ url: x.imageinfo[0].thumburl, label: x.title.replace(/^File:/, "").replace(/\.\w+$/, "") }));
    } catch { if (pick) pick.results = []; }
    if (pick && !$("#modal").hidden) drawPicker();
  }

  // ------------------------------------------------------------------ navigation

  let page = "", pageArg = null, renderToken = 0, query = "", heroTimer = 0, featIndex = 0, newPage = 0, libSel = null, libFilter = "", genreOn = "Action",
    dealSort = "Deal Rating", dealMax = "60", platform = "ps5", appCat = "All", appQuery = "", conMode = "best", allShown = 60, allLetter = "", allQuery = "";
  const back = [];
  const TABS = [["home", "Home"], ["store", "Store"], ["consoles", "Consoles"], ["apps", "Apps"], ["library", "Library"], ["wallpaper", "Wallpaper"], ["setups", "Desktop"], ["settings", "Settings"]];
  const tabOf = p => ({ app: "store", search: "store", cgame: "consoles", xgame: "consoles", appinfo: "apps", deals: "home" }[p] || p);

  function tabs() {
    const nav = $("#tabs"), active = tabOf(page);
    if (!nav.children.length) nav.innerHTML = '<div class="pill"></div>' + TABS.map(([id, label]) => `<button class="tab" data-act="go" data-page="${id}">${ic(id)}<span>${label}</span></button>`).join("");
    $$(".tab", nav).forEach(b => b.classList.toggle("on", b.dataset.page === active));
    const on = $(".tab.on", nav), pill = $(".pill", nav);
    if (on) { pill.style.left = on.offsetLeft + "px"; pill.style.width = on.offsetWidth + "px"; }
  }
  window.addEventListener("resize", () => tabs());

  function go(p, arg = null, remember = true) {
    if (remember && page && (page !== p || pageArg !== arg)) back.push([page, pageArg, $("#page").scrollTop]);
    if (back.length > 30) back.shift();
    page = p;
    pageArg = arg;
    render();
  }
  function goBack() {
    if (!$("#modal").hidden) return closeModal();
    const prev = back.pop();
    if (!prev) return;
    [page, pageArg] = prev;
    render(false, prev[2]);
  }
  async function render(keep, scrollTo) {
    const token = ++renderToken;
    const el = $("#page"), top = el.scrollTop;
    clearInterval(heroTimer);
    nowTrailer = null;
    document.body.classList.remove("hide-top");
    tabs();
    applyWall();
    const view = PAGES[page] || PAGES.home;
    el.innerHTML = view.shell ? view.shell(pageArg) : '<div class="spinner"></div>';
    if (!keep) { el.classList.remove("enter"); void el.offsetWidth; el.classList.add("enter"); setGlow(""); }
    el.style.scrollBehavior = "auto";
    el.scrollTop = keep ? top : scrollTo || 0;
    el.style.scrollBehavior = "";
    focusIndex = -1;
    try { await view.fill?.(pageArg, () => token === renderToken); }
    catch (e) { console.warn(e); if (token === renderToken) toast("Couldn't load this page", e.message, "", "bolt"); }
    if (keep && token === renderToken) { el.style.scrollBehavior = "auto"; el.scrollTop = top; el.style.scrollBehavior = ""; }
  }

  // ------------------------------------------------------------------ pages

  const PAGES = {
    // -------------------------------------------------- Home
    home: {
      shell: () => `<div class="home">
        <div class="home-head"><div><div class="large-title">${new Date().getHours() < 12 ? "Good morning" : new Date().getHours() < 18 ? "Good afternoon" : "Good evening"}</div><p class="subtitle">${new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}${seasonActive() ? ` · <span class="season-wish">${esc(seasonActive().wish)}</span>` : ""}</p></div><div class="home-clock" id="homeClock">${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</div></div>
        <div class="home-top"><div class="jump skeleton" id="homeJump"></div><div class="side" id="homeSide">${'<div class="mini skeleton"></div>'.repeat(3)}</div></div>
        <div class="sec">${sectionHead("clock", "Continue playing", '<div class="grow"></div><button class="see-all" data-act="go" data-page="library">See All</button>')}<div class="home-grid" id="homeRecent">${skCovers(7)}</div></div>
        <div id="homeFavs"></div><div id="homeViewed"></div>
        <div class="sec">${sectionHead("calendar", "Coming soon", '<div class="grow"></div><button class="see-all" data-act="go" data-page="store">Store</button>')}<div class="soon" id="homeSoon">${'<div class="soon-card skeleton"></div>'.repeat(4)}</div></div>
        <div class="sec">${sectionHead("bolt", "Popular right now", '<span class="sub">Top sellers and most played</span>')}<div id="homeTop">${strip("ht", skCovers(8))}</div></div>
        <div class="sec">${sectionHead("deals", "On sale", '<div class="grow"></div><button class="see-all" data-act="go" data-page="deals">See All</button>')}<div id="homeSale">${strip("hs", skCovers(8))}</div></div>
        <div class="sec">${sectionHead("consoles", "Best sellers on PS5", '<div class="grow"></div><button class="see-all" data-act="platform" data-v="ps5">See All</button>')}<div id="homePs">${strip("hp", skCovers(8))}</div></div>
      </div>`,
      async fill(_, ok) {
        await Promise.all([loadLibrary(), refreshDesktop()]);
        let lib = libraryGames();
        await matchArt(lib);
        lib = libraryGames();
        const recent = lib.filter(g => g.lastPlayed || g.minutes).sort((a, b) => b.lastPlayed - a.lastPlayed);
        const f = await featured();
        const sale = f.specials?.items || [];
        await getItems([...lib.map(g => g.artId), ...(f.top_sellers?.items || []).map(x => x.id), ...sale.map(x => x.id)]);
        // Steam's top-seller list is mostly hardware and DLC; this week's most played games fill it out.
        const chart = await getJson("https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/", 6 * 3600).catch(() => ({}));
        const top = await getItems([...(f.top_sellers?.items || []).map(x => x.id), ...(chart.response?.ranks || []).slice(0, 24).map(r => r.appid)], true);
        const saleItems = await getItems(sale.map(x => x.id), true);
        if (!ok()) return;
        const total = lib.reduce((s, g) => s + (g.minutes || 0), 0);

        // Jump back in: your last game, big, with its own buttons.
        const last = recent[0] || lib[0], lastItem = last && items.get(last.artId);
        if (lastItem) setGlow(heroUrl(lastItem));
        const jump = $("#homeJump");
        jump.classList.remove("skeleton");
        if (last) {
          jump.innerHTML = `${lastItem ? `<img class="bg" src="${pxe(heroUrl(lastItem))}">` : ""}<div class="jump-body">
            <span class="eyebrow">JUMP BACK IN</span>
            ${last.artId ? `<img class="jump-logo" src="${pxe(logoUrl(last.artId))}" data-fb="${esc(last.name)}" data-tag="h2" onerror="imgFail(this)">` : `<h2>${esc(last.name)}</h2>`}
            <div class="meta"><span class="acc">${hours(last.minutes)} played</span><span>${last.lastPlayed ? ago(last.lastPlayed) : "Not played yet"}</span>${last.size ? `<span>${(last.size / 1073741824).toFixed(1)} GB</span>` : ""}</div>
            <div class="row-btns">${last.installed ? `<button class="btn white" data-act="play" data-key="${esc(last.key)}">${ic("play")} Play</button>` : ""}<button class="btn glass" data-act="lib" data-key="${esc(last.key)}">Details</button>${discordButton(last.name, lastItem ? coverUrl(lastItem) || headerUrl(lastItem) : "", last.appid ? `https://store.steampowered.com/app/${last.appid}/` : "")}</div></div>`;
        } else {
          jump.innerHTML = `<div class="jump-body"><span class="eyebrow">WELCOME</span><h2>Your games live here</h2><div class="row-btns"><button class="btn white" data-act="go" data-page="store">Browse the Store</button><button class="btn glass" data-act="addexe">Add a game</button></div></div>`;
        }

        // Three compact cards beside it.
        const covers = lib.map(g => items.get(g.artId)).filter(Boolean).slice(0, 4);
        const bestSale = saleItems.map(it => ({ it, d: sale.find(x => x.id === it.appid) })).sort((a, b) => (b.d?.discount_percent || 0) - (a.d?.discount_percent || 0))[0];
        $("#homeSide").innerHTML = `
          <button class="mini" data-act="go" data-page="library"><div class="mini-txt"><small>YOUR LIBRARY</small><b>${lib.filter(g => g.installed).length} games</b><span>${hours(total)} played · ${desktopNames.size} on desktop</span></div>
            <div class="mini-stack">${covers.map(it => `<img src="${pxe(coverUrl(it) || headerUrl(it))}">`).join("")}</div></button>
          ${bestSale ? `<button class="mini" data-act="app" data-id="${bestSale.it.appid}"><div class="mini-txt"><small>DEAL OF THE DAY</small><b>${esc(bestSale.it.name)}</b><span><em class="off">-${bestSale.d?.discount_percent || 0}%</em> on Steam</span></div><img class="mini-art" src="${pxe(coverUrl(bestSale.it) || headerUrl(bestSale.it))}"></button>`
            : `<button class="mini" data-act="go" data-page="deals"><div class="mini-txt"><small>DEALS</small><b>See today's deals</b></div></button>`}
          <div class="mini discord-mini" id="homeDiscord"></div>`;
        drawHomeDiscord();

        // Continue playing, then suggestions so the row is never half empty.
        const rows = recent.slice(0, 7).map(g => { const it = items.get(g.artId); return card({ act: "lib", attrs: `data-key="${esc(g.key)}"`, cover: (it && coverUrl(it)) || g.cover, wide: it && headerUrl(it), name: g.name, sub: hours(g.minutes) + " played" }); });
        const fill = top.filter(it => !lib.some(g => g.artId === it.appid)).slice(0, Math.max(0, 6 - rows.length)).map(it => steamCard(it, '<span class="badge dark">Try it</span>', "Top seller"));
        $("#homeRecent").innerHTML = [...rows, ...fill, `<button class="cover add-tile" data-act="addexe"><div class="art">${lineIc("plus")}<span>Add a game</span></div></button>`].join("");

        $("#homeTop").innerHTML = strip("ht", top.map(it => steamCard(it)).join(""));
        const refCard = f => card({ act: "openref", attrs: `data-k="${esc(f.k)}"`, cover: f.cover, name: f.name, sub: f.page === "cgame" ? "Console" : "" });
        if (state.favs.length) $("#homeFavs").innerHTML = `<div class="sec">${sectionHead("heart", "Favourites", `<span class="sub">${state.favs.length}</span>`)}${strip("hf", state.favs.map(refCard).join(""))}</div>`;
        if (state.viewed.length) $("#homeViewed").innerHTML = `<div class="sec">${sectionHead("eye", "Recently viewed", '<div class="grow"></div><button class="see-all" data-act="clearviewed">Clear</button>')}${strip("hv", state.viewed.map(refCard).join(""))}</div>`;
        $("#homeSale").innerHTML = strip("hs", saleItems.map(it => { const d = sale.find(x => x.id === it.appid); return steamCard(it, d?.discount_percent ? `<span class="badge">-${d.discount_percent}%</span>` : ""); }).join(""));

        // Coming soon: the most wishlisted games that aren't out yet, counting down.
        try {
          const wish = await getItems(await searchList({ filter: "popularwishlist", ignore_preferences: 1 }, 40, 12 * 3600), true);
          if (!ok()) return;
          const soon = wish.filter(it => (it.release?.steam_release_date || 0) * 1000 > now() && (wideUrl(it) || headerUrl(it))).sort((a, b) => a.release.steam_release_date - b.release.steam_release_date).slice(0, 4);
          $("#homeSoon").innerHTML = soon.map(it => `<button class="soon-card" data-nav data-act="app" data-id="${it.appid}"><img src="${pxe(wideUrl(it) || headerUrl(it))}"><div class="soon-body"><b>${esc(it.name)}</b><div class="countdown" data-at="${it.release.steam_release_date * 1000}"></div></div></button>`).join("") || '<p class="muted">Nothing dated right now.</p>';
          tickCountdowns();
        } catch { }
        try {
          const ps = await consoleList(PLATFORMS[0]);
          if (ok()) $("#homePs").innerHTML = strip("hp", ps.slice(0, 16).map(g => card({ act: "cgame", attrs: `data-id="${esc(g.id)}"`, cover: g.cover, name: g.title })).join(""));
        } catch { if (ok()) $("#homePs").innerHTML = '<p class="muted">Couldn\'t reach Wikipedia.</p>'; }
      },
    },

    // -------------------------------------------------- Store (PC, from Steam)
    store: {
      shell: () => `<label class="search">${ic("search")}<input id="storeSearch" placeholder="Games, studios and more" value="${esc(query)}" autocomplete="off" spellcheck="false"></label>
        <div class="featured skeleton" id="featured"></div>
        <div class="sec">${sectionHead("bolt", "Trending", '<span class="sub">Most played this week</span>')}<div id="trending">${strip("tr", skCovers(10))}</div></div>
        <div class="sec">${sectionHead("sparkle", "New releases", '<div class="grow"></div><div class="pager" id="newPager"></div>')}<div class="grid" id="newGrid">${skCovers(14)}</div></div>
        <div class="sec">${sectionHead("calendar", "Most anticipated")}<div class="four" id="anticipated">${skWides(4)}</div></div>
        <div class="sec" id="genres">${sectionHead("grid", "Explore by genre")}<div class="genres">${GENRES.map(([n, , i]) => `<button class="genre ${genreOn === n ? "on" : ""}" data-act="genre" data-v="${n}">${ic(i)}${n}</button>`).join("")}</div><div class="genre-row" id="genreRow">${strip("gr", skWides(5))}</div></div>`,
      async fill(_, ok) {
        const f = await featured();
        const featIds = [...new Set([...(f.top_sellers?.items || []).map(x => x.id), ...(f.specials?.items || []).map(x => x.id)])];
        const featItems = (await getItems(featIds, true)).filter(it => heroUrl(it) && blurb(it)).slice(0, 6);
        if (!ok()) return;
        const discount = id => (f.specials?.items || []).find(x => x.id === id)?.discount_percent;
        const showFeat = () => {
          const it = featItems[featIndex % featItems.length], box = $("#featured");
          if (!it || !box) return;
          const off = discount(it.appid);
          box.classList.remove("skeleton");
          setGlow(heroUrl(it));
          box.innerHTML = `<img class="bg fade-in" src="${pxe(heroUrl(it))}"><div class="body fade-in"><span class="eyebrow ${off ? "sale" : ""}">${off ? `ON SALE · ${off}% OFF` : "FEATURED TODAY"}</span><h1>${esc(it.name)}</h1><p>${esc(blurb(it))}</p>
            <div class="row-btns"><button class="btn white" data-act="app" data-id="${it.appid}">View details</button><button class="btn glass ${state.saved.includes(it.appid) ? "on" : ""}" data-act="save" data-id="${it.appid}">${lineIc(state.saved.includes(it.appid) ? "check" : "plus")} ${state.saved.includes(it.appid) ? "In library" : "Add to library"}</button></div></div>
            <div class="dots">${featItems.map((_, i) => `<button class="${i === featIndex % featItems.length ? "on" : ""}" data-act="feat" data-v="${i}"></button>`).join("")}</div>`;
        };
        PAGES.store.showFeat = showFeat;
        showFeat();
        heroTimer = setInterval(() => { if (!$("#featured:hover")) { featIndex++; showFeat(); } }, 8000);

        const chart = await getJson("https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/", 6 * 3600);
        const trend = await getItems((chart.response?.ranks || []).slice(0, 30).map(r => r.appid), true);
        if (!ok()) return;
        $("#trending").innerHTML = strip("tr", trend.slice(0, 20).map((it, i) => steamCard(it, `<span class="badge dark">#${i + 1}</span>`)).join(""));

        const fresh = await getItems(await searchList({ filter: "popularnew" }, 70), true);
        if (!ok()) return;
        const per = 14, pages = Math.max(1, Math.ceil(fresh.length / per));
        const showNew = () => {
          newPage = (newPage + pages) % pages;
          $("#newGrid").innerHTML = fresh.slice(newPage * per, newPage * per + per).map(it => steamCard(it)).join("");
          $("#newPager").innerHTML = `<button data-act="newpage" data-v="-1">${ic("left")}</button><span><b>${newPage + 1}</b> of ${pages}</span><button data-act="newpage" data-v="1">${ic("right")}</button>`;
        };
        PAGES.store.showNew = showNew;
        showNew();

        const wish = await getItems(await searchList({ filter: "popularwishlist", ignore_preferences: 1 }, 40, 12 * 3600), true);
        if (!ok()) return;
        const upcoming = wish.filter(it => (it.release?.is_coming_soon || (it.release?.steam_release_date || 0) * 1000 > now()) && heroUrl(it));
        const dated = upcoming.filter(it => (it.release?.steam_release_date || 0) * 1000 > now()).sort((a, b) => a.release.steam_release_date - b.release.steam_release_date);
        const pick = [...dated, ...upcoming.filter(it => !dated.includes(it))].slice(0, 4);
        $("#anticipated").innerHTML = pick.map(it => {
          const at = (it.release?.steam_release_date || 0) * 1000;
          const when = at > now() ? `<div class="countdown" data-at="${at}"></div>` : `<div class="when">${esc(String(it.release?.coming_soon_display || it.release?.custom_release_date_message || "Coming soon").replace(/_/g, " "))}</div>`;
          return `<button class="wide" data-nav data-act="app" data-id="${it.appid}"><div class="art">${art(wideUrl(it), "", it.name)}${when}<div class="t">${esc(it.name)}</div></div></button>`;
        }).join("") || '<p class="muted">Nothing announced right now.</p>';
        tickCountdowns();
        await PAGES.store.fillGenre(ok);
      },
      async fillGenre(ok) {
        const g = GENRES.find(x => x[0] === genreOn);
        const list = (await getItems(await searchList({ tags: g[1], filter: "topsellers" }, 24), true)).filter(it => wideUrl(it));
        if (!ok() || !$("#genreRow")) return;
        $("#genreRow").innerHTML = strip("gr", list.map(it => `<button class="wide" data-nav data-act="app" data-id="${it.appid}"><div class="art">${art(wideUrl(it), "", it.name)}<div class="t">${esc(it.name)}</div></div></button>`).join(""));
      },
    },

    search: {
      shell: q => `<label class="search">${ic("search")}<input id="storeSearch" placeholder="Games, studios and more" value="${esc(q)}" autocomplete="off" spellcheck="false"></label>
        <div class="sec" style="margin-top:30px">${sectionHead("search", `Results for “${esc(q)}”`)}<div class="grid" id="results">${skCovers(12)}</div></div>
        <div class="sec" id="conResults" hidden>${sectionHead("consoles", "On consoles")}<div class="grid" id="conGrid"></div></div>`,
      async fill(q, ok) {
        const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=${cc()}&l=english`, 3600);
        const list = await getItems((r.items || []).map(x => x.id), true);
        if (!ok()) return;
        $("#results").innerHTML = list.map(it => steamCard(it)).join("") || '<div class="empty" style="grid-column:1/-1"><b>No PC games found</b>Try another name.</div>';
        const input = $("#storeSearch");
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        // Console games too: any game on Wikipedia (so new ones like GTA VI turn up), plus Game Pass ones already loaded.
        const lower = q.toLowerCase();
        const fromXbox = [...xboxCache.values()].filter(g => g.title?.toLowerCase().includes(lower)).slice(0, 6);
        const fromWiki = await wikiSearch(q).catch(() => []);
        if (!ok()) return;
        const con = [...fromWiki, ...fromXbox];
        if (con.length) { $("#conResults").hidden = false; $("#conGrid").innerHTML = con.map(g => card({ act: g.productId ? "xgame" : "cgame", attrs: `data-id="${esc(g.productId || g.id)}"`, cover: g.cover, name: g.title, sub: esc(g.productId ? "Xbox Game Pass" : g.platforms || "") })).join(""); }
      },
    },

    // -------------------------------------------------- One Steam game
    app: {
      shell: () => '<div class="d-hero skeleton"></div><div class="spinner"></div>',
      async fill(id, ok) {
        id = +id;
        const [details, [it]] = await Promise.all([
          getJson(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=${cc()}&l=english`, 12 * 3600).then(r => r[id]?.data).catch(() => null),
          getItems([id]),
        ]);
        await Promise.all([loadLibrary(), refreshDesktop(), loadSpecs()]);
        if (!ok()) return;
        const d = details || {}, name = d.name || it?.name || "Game";
        const mine = libraryGames().filter(g => g.appid === id || g.artId === id).sort((a, b) => b.installed - a.installed)[0];
        const rev = it?.reviews?.summary_filtered;
        const price = d.is_free ? "Free" : d.price_overview ? (d.price_overview.discount_percent ? `<span class="off">-${d.price_overview.discount_percent}%</span><s>${esc(d.price_overview.initial_formatted)}</s>` : "") + esc(d.price_overview.final_formatted) : d.release_date?.coming_soon ? "Coming soon" : "";
        const movies = (d.movies || []).map(m => ({ thumb: m.thumbnail, name: m.name, src: m.mp4?.max || m.mp4?.["480"] || m.webm?.max || "", hls: m.hls_h264 || "" })).filter(m => m.src || m.hls);
        const yts = await ytTrailers({ appid: id });
        if (!ok()) return;
        const media = [...movies.slice(0, 3), ...yts, ...(d.screenshots || []).map(s => ({ thumb: s.path_thumbnail, full: s.path_full }))];
        const text = html => { const div = document.createElement("div"); div.innerHTML = String(html || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|h\d)>/gi, "\n"); return div.textContent.split(/\n+/).map(s => s.trim()).filter(Boolean); };
        const about = text(d.about_the_game).slice(0, 8), reqs = text(d.pc_requirements?.minimum).slice(0, 12);
        const cover = it ? coverUrl(it) : "", hero = (it && heroUrl(it)) || d.background_raw || d.header_image;
        setGlow(hero);
        const target = mine?.installed ? `steam://rungameid/${id}` : `https://store.steampowered.com/app/${id}/`;
        $("#page").innerHTML = `<div class="d-hero">${hero ? `<img class="bg" src="${pxe(hero)}">` : ""}</div>
          <div class="d-top"><div class="cover"><div class="art">${art(cover, (it && headerUrl(it)) || d.header_image, name)}</div></div>
            <div class="d-info"><div class="kicker">${esc((d.developers || [])[0] || "PC")}</div><h1>${esc(name)}</h1>
              <div class="chips">${(d.genres || []).slice(0, 4).map(g => `<span class="chip">${esc(g.description)}</span>`).join("")}${rev ? `<span class="chip ${reviewClass(rev.review_score)}">${esc(rev.review_score_label)} · ${rev.percent_positive}%</span>` : ""}${d.metacritic ? `<span class="chip acc">Metacritic ${d.metacritic.score}</span>` : ""}${d.release_date ? `<span class="chip">${esc(d.release_date.date)}</span>` : ""}</div>
              <div class="row-btns">${price && !mine?.installed ? `<span class="price">${price}</span>` : ""}
                ${mine?.installed ? `<button class="btn launch" id="launchBtn" data-act="play" data-key="${esc(mine.key)}">${ic("play")} Launch</button>${mine.minutes ? `<span class="played">${hours(mine.minutes)} played</span>` : ""}` : `<button class="btn accent" data-act="open" data-url="https://store.steampowered.com/app/${id}/">Get on Steam</button><button class="btn glass" data-act="open" data-url="steam://install/${id}" title="Installs through Steam if you own it">${lineIc("download")} Install</button>`}
                <button class="btn glass round ${state.saved.includes(id) || mine ? "on" : ""}" data-act="save" data-id="${id}" title="${state.saved.includes(id) || mine ? "In your library" : "Add to library"}">${lineIc(state.saved.includes(id) || mine ? "check" : "plus")}</button>
                ${favButton("app:" + id, name, cover || (it && headerUrl(it)) || d.header_image, "app", id)}
                ${desktopButton(name, target, [{ url: cover, label: "Cover" }, { url: (it && headerUrl(it)) || d.header_image, label: "Banner" }, { url: it && heroUrl(it), label: "Artwork" }, { url: logoUrl(id), label: "Logo" }])}
                ${discordButton(name, cover || (it && headerUrl(it)) || d.header_image, `https://store.steampowered.com/app/${id}/`)}</div></div></div>
          <div class="cols"><div>
            ${mediaBox(media)}
            <div class="box"><h3>About</h3>${d.short_description ? `<p style="font-size:16px;color:#fff">${esc(d.short_description)}</p>` : ""}${about.map(p => `<p>${esc(p)}</p>`).join("")}</div>
            <div class="box" id="news" hidden><h3>News</h3><div class="news-list"></div></div>
          </div><div>
            ${mine || isFav("app:" + id) ? noteBox("app:" + id) : ""}
            ${canRunBox(d)}
            <div class="box"><h3>Information</h3><dl class="facts">
              <dt>Developer</dt><dd>${esc((d.developers || []).join(", ") || "-")}</dd><dt>Publisher</dt><dd>${esc((d.publishers || []).join(", ") || "-")}</dd>
              <dt>Released</dt><dd>${esc(d.release_date?.date || "-")}</dd><dt>Platforms</dt><dd>${Object.entries(d.platforms || {}).filter(([, v]) => v).map(([k]) => k[0].toUpperCase() + k.slice(1)).join(", ") || "-"}</dd>
              ${d.controller_support ? `<dt>Controller</dt><dd>${d.controller_support === "full" ? "Full support" : "Partial"}</dd>` : ""}${d.achievements?.total ? `<dt>Achievements</dt><dd>${d.achievements.total}</dd>` : ""}
              ${mine ? `<dt>Your play time</dt><dd>${hours(mine.minutes)}</dd>` : ""}</dl></div>
            ${reqs.length ? `<div class="box"><h3>Minimum PC</h3><div class="reqs">${reqs.map(l => { const i = l.indexOf(":"); return i > 0 && i < 24 ? `<div><b>${esc(l.slice(0, i))}</b>${esc(l.slice(i))}</div>` : `<div>${esc(l)}</div>`; }).join("")}</div></div>` : ""}
            <div class="box" id="similar"><h3>More like this</h3><div class="sim-list">${'<div class="sim skeleton"></div>'.repeat(5)}</div></div>
          </div></div>`;
        startMedia(media, { name, cover: cover || (it && headerUrl(it)) || d.header_image });
        remember({ k: "app:" + id, name, cover: cover || (it && headerUrl(it)) || d.header_image, page: "app", arg: id });
        steamNews(id, ok);
        if (mine?.installed) themeLaunch($("#launchBtn"), [cover, hero, it && headerUrl(it), d.header_image]);
        similarGames(id, d).then(list => {
          const box = $("#similar");
          if (!ok() || !box) return;
          if (!list.length) { box.remove(); return; }
          box.querySelector(".sim-list").innerHTML = list.map(x => `<button class="sim" data-act="app" data-id="${x.appid}"><img src="${pxe(headerUrl(x))}" loading="lazy"><div class="txt"><b>${esc(x.name)}</b><span>${esc(simPrice(x))}</span></div></button>`).join("");
        });
      },
    },

    // -------------------------------------------------- Consoles
    consoles: {
      shell: () => `<div class="large-title">Consoles</div><p class="subtitle">The biggest games on every PlayStation and Xbox</p>
        <div class="con-search"><label class="mini-search" style="width:360px">${ic("search")}<input id="conSearch" placeholder="Find any console game (e.g. GTA 6)" spellcheck="false"></label><button class="btn small glass" data-act="consearch">Search</button></div>
        <div class="seg" style="margin-top:14px">${PLATFORMS.map(p => `<button class="${platform === p.id ? "on" : ""}" data-act="platform" data-v="${p.id}">${p.name}</button>`).join("")}</div>
        ${PLATFORMS.find(x => x.id === platform)?.gamepass ? "" : `<div class="seg con-mode">${[["best", "Best sellers"], ["all", "Every game"]].map(([v, l]) => `<button class="${conMode === v ? "on" : ""}" data-act="conmode" data-v="${v}">${l}</button>`).join("")}</div>`}
        <div class="sec" style="margin-top:28px" id="conHead"></div>`,
      async fill(_, ok) {
        const p = PLATFORMS.find(x => x.id === platform);
        if (conMode === "all" && !p.gamepass) return allGamesPage(p, ok);
        $("#conHead").innerHTML = `${sectionHead("consoles", p.gamepass ? "On Xbox Game Pass" : "Best sellers on " + p.full, `<span class="sub">${p.gamepass ? "From Microsoft's store" : "Ranked by copies sold"}</span>`)}<div class="grid" id="conGrid">${skCovers(18)}</div>`;
        const list = p.gamepass ? await gamePass() : await consoleList(p);
        if (!ok()) return;
        if (list[0]) setGlow(list[0].hero || list[0].cover);
        const draw = () => $("#conGrid") && ($("#conGrid").innerHTML = list.map((g, i) => card({ act: g.productId ? "xgame" : "cgame", attrs: `data-id="${esc(g.productId || g.id)}"`, cover: g.cover, name: g.title, badge: p.gamepass ? "" : `<span class="badge dark">#${i + 1}</span>${g.title === "Grand Theft Auto VI" ? '<span class="badge new">NEW</span>' : ""}`, sub: esc(g.price || g.dev || "") })).join("") || '<div class="empty" style="grid-column:1/-1"><b>Nothing to show</b>Couldn\'t load this list right now.</div>');
        draw();
        // Some games have no picture on Wikipedia (Minecraft, for one): use the Steam or Microsoft Store box art instead.
        const bare = list.filter(g => !g.cover && !g.noCover).slice(0, 16);
        if (bare.length) Promise.all(bare.map(async g => { g.cover = await coverFor(g.title); if (!g.cover) g.noCover = true; })).then(() => { if (ok()) draw(); });
      },
    },

    // A console game (from Wikipedia).
    cgame: {
      shell: () => '<div class="spinner"></div>',
      async fill(id, ok) {
        const title = String(id).replace(/^wiki:/, "");
        const sum = await wikiSummary(title);
        const r = sum ? { query: { pages: [sum] } } : await getJson(WIKI + new URLSearchParams({ action: "query", titles: title, prop: "pageimages|extracts", pithumbsize: 800, pilicense: "any", exintro: 1, explaintext: 1, exsentences: 10, redirects: 1, format: "json", formatversion: 2 }), 7 * 86400);
        const pg = r.query?.pages?.[0] || {};
        const name = (pg.title || title).replace(/ \((?:\d{4} )?video game\)$/, "");
        const listed = PLATFORMS.find(x => (wikiGames.get(x.id) || []).some(g => g.wiki === pg.title)) || (allLists.get(platform)?.includes(title) ? PLATFORMS.find(x => x.id === platform) : null);
        const on = platformsIn(pg.extract || "");
        // Not from a best-seller list (found by search): describe it by the consoles its article names.
        const p = listed || (/Switch/.test(on) && !/PS\d|Xbox/.test(on) ? { id: "switch", full: on, store: "nintendo" } : { id: /PS\d/.test(on) || !/Xbox/.test(on) ? "ps5" : "xone", full: on || "Console game", store: /PS\d/.test(on) || !/Xbox/.test(on) ? "ps" : "xbox" });
        const steam = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&cc=${cc()}&l=english`, 86400).catch(() => ({}));
        const simple = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
        const pc = (steam.items || []).find(x => simple(x.name) === simple(name));
        const conTrailers = await ytTrailers({ wiki: pg.title, qid: pg.qid });
        await refreshDesktop();
        if (!ok()) return;
        const cover = pg.thumbnail?.source || await coverFor(name);
        if (!ok()) return;
        setGlow(cover);
        const storeUrl = p.store === "nintendo" ? `https://www.nintendo.com/en-gb/Search/Search-299117.html?q=${encodeURIComponent(name)}` : p.store === "xbox" || p.id === "xbox" ? `https://www.xbox.com/en-GB/search/results/games?q=${encodeURIComponent(name)}` : `https://store.playstation.com/en-gb/search/${encodeURIComponent(name)}`;
        const para = String(pg.extract || "").split(/\n+/).filter(Boolean);
        $("#page").innerHTML = `${conHero(cover, conTrailers)}
          <div class="d-top"><div class="cover"><div class="art">${art(cover, "", name)}</div></div>
            <div class="d-info"><div class="kicker">${esc(p.full)}</div><h1>${esc(name)}</h1>
              <div class="chips">${(on || p.full).split(" · ").map(x => `<span class="chip acc">${esc(x)}</span>`).join("")}${pc ? '<span class="chip good">Also on PC</span>' : ""}</div>
              <div class="row-btns"><button class="btn accent" data-act="open" data-url="${esc(storeUrl)}">${p.store === "nintendo" ? "Find on Nintendo eShop" : p.id.startsWith("x") ? "Find on Xbox Store" : "Find on PlayStation Store"}</button>
                ${pc ? `<button class="btn glass" data-act="app" data-id="${pc.id}">PC version</button>` : ""}
                <button class="btn glass round" data-act="open" data-url="https://en.wikipedia.org/wiki/${encodeURIComponent((pg.title || title).replace(/ /g, "_"))}" title="Read more on Wikipedia">${lineIc("globe")}</button>
                ${favButton("cgame:" + id, name, cover, "cgame", id)}
                ${desktopButton(name, pc ? `https://store.steampowered.com/app/${pc.id}/` : storeUrl, [{ url: cover, label: "Box art" }])}
                ${discordButton(name, cover, storeUrl)}</div></div></div>
          <div class="cols"><div>${mediaBox(conTrailers)}<div class="box"><h3>About</h3>${para.map(t => `<p>${esc(t)}</p>`).join("") || '<p class="muted">No summary available.</p>'}</div></div>
          <div><div class="box"><h3>Information</h3><dl class="facts"><dt>Console</dt><dd>${esc(p.full)}</dd><dt>On PC</dt><dd>${pc ? "Yes, on Steam" : "Not on Steam"}</dd></dl></div></div></div>`;
        startMedia(conTrailers, { name, cover });
        remember({ k: "cgame:" + id, name, cover, page: "cgame", arg: id });
      },
    },

    // An Xbox game (from Microsoft's catalogue).
    xgame: {
      shell: () => '<div class="spinner"></div>',
      async fill(id, ok) {
        const [g] = await xboxProducts([id]);
        await refreshDesktop();
        if (!ok() || !g) return;
        setGlow(g.hero || g.cover);
        const url = `https://www.xbox.com/en-GB/games/store/x/${g.productId}`;
        $("#page").innerHTML = `<div class="d-hero">${g.hero ? `<img class="bg" src="${pxe(g.hero)}">` : ""}</div>
          <div class="d-top"><div class="cover"><div class="art">${art(g.cover, "", g.title)}</div></div>
            <div class="d-info"><div class="kicker">${esc(g.dev || "Xbox")}</div><h1>${esc(g.title)}</h1>
              <div class="chips"><span class="chip good">Xbox Game Pass</span><span class="chip">Xbox Series X|S</span>${g.price ? `<span class="chip">${esc(g.price)} to buy</span>` : ""}</div>
              <div class="row-btns"><button class="btn accent" data-act="open" data-url="${url}">View on Xbox Store</button>${desktopButton(g.title, url, [{ url: g.cover, label: "Cover" }, { url: g.hero, label: "Artwork" }])}${discordButton(g.title, g.cover, url)}</div></div></div>
          <div class="cols"><div>${g.shots.length ? `<div class="box"><div class="media" id="media"><img src="${pxe(g.shots[0])}"></div><div class="thumbs">${g.shots.map((s, i) => `<button class="${i === 0 ? "on" : ""}" data-act="xshot" data-src="${pxe(s)}"><img src="${pxe(s)}" loading="lazy"></button>`).join("")}</div></div>` : ""}
            <div class="box"><h3>About</h3><p>${esc(g.about)}</p></div></div>
          <div><div class="box"><h3>Information</h3><dl class="facts"><dt>Developer</dt><dd>${esc(g.dev || "-")}</dd><dt>Price</dt><dd>${esc(g.price || "-")}</dd><dt>Game Pass</dt><dd>Included</dd></dl></div></div></div>`;
      },
    },

    // -------------------------------------------------- Your account
    account: {
      shell: () => `<div class="acct"><div class="acct-head" id="acctHead"><div class="ah-ava skeleton"></div><div class="ah-txt"><small>&nbsp;</small><h1>&nbsp;</h1></div></div>
        <div class="seg acct-tabs">${ACCT_TABS.map(([v, l, i]) => `<button class="${acctTab === v ? "on" : ""}" data-act="accttab" data-v="${v}">${ic(i)}${l}</button>`).join("")}</div>
        <div id="acctBody" class="acct-body"><div class="spinner"></div></div></div>`,
      async fill(_, ok) {
        await Promise.all([loadAccount(), loadLibrary(), loadSpecs()]);
        let lib = libraryGames();
        await matchArt(lib);
        await getItems(libraryGames().map(g => g.artId));
        const prof = steamMe ? await steamProfile(steamMe.id64) : null;
        if (!ok()) return;
        $("#acctHead").innerHTML = acctHead(prof);
        if (state.pfp) setGlow(""); else if (steamPic(prof)) setGlow(prof.avatar);
        PAGES.account.draw = () => drawAcct(ok);
        drawAcct(ok);
      },
    },

    // -------------------------------------------------- Apps
    apps: {
      shell: () => {
        const cats = ["All", ...new Set(APPS.map(a => a.cat))];
        return `<div class="ax"><div class="ax-head"><div><div class="large-title">Apps</div><p class="subtitle">${APPS.length} popular Windows apps, straight from their official sites</p></div>
            <label class="mini-search ax-search">${ic("search")}<input id="appSearch" placeholder="Search apps" value="${esc(appQuery)}" spellcheck="false"></label></div>
          <div class="ax-cats" id="axCats">${cats.map(c => { const [col, icn] = c === "All" ? ["var(--accent)", "apps"] : catMeta(c); return `<button class="ax-cat ${appCat === c ? "on" : ""}" style="--c:${col}" data-act="appcat" data-v="${esc(c)}"><span class="ax-ci">${ic(icn)}</span>${esc(c)}</button>`; }).join("")}</div>
          <div id="axBody" class="ax-body"></div></div>`;
      },
      async fill(_, ok) {
        const draw = (animate = false) => {
          const body = $("#axBody");
          if (!body) return;
          const q = appQuery.toLowerCase().trim();
          let html;
          if (appCat === "All" && !q) html = appsHome();
          else {
            const list = APPS.filter(a => (appCat === "All" || a.cat === appCat) && (!q || (a.name + a.dev + a.cat).toLowerCase().includes(q)));
            const [col, icn] = appCat === "All" ? ["var(--accent)", "search"] : catMeta(appCat);
            html = `<div class="ax-banner" style="--c:${col}"><span class="ax-bi big">${ic(icn)}</span><div><small>${q ? "SEARCH" : "CATEGORY"}</small><h2>${q ? `“${esc(appQuery.trim())}”` : esc(appCat)}</h2><p>${list.length} app${list.length === 1 ? "" : "s"}${q && appCat !== "All" ? " in " + esc(appCat) : ""}</p></div></div>
              <div class="app-grid ax-grid">${list.map((a, i) => appRow(a).replace('<div class="app-row"', `<div class="app-row" style="--i:${Math.min(i, 18)}"`)).join("") || '<div class="empty"><b>No apps found</b></div>'}</div>`;
          }
          const after = () => { const h = $("#axHero"); if (h) vividColor(h.dataset.icon).then(c => { if (c && h.isConnected) h.style.setProperty("--c", `rgb(${c.join(",")})`); }); };
          if (!animate || !body.children.length) { body.innerHTML = html; after(); return; }
          clearTimeout(body._swap);
          body.classList.add("swap-out");
          body._swap = setTimeout(() => { body.innerHTML = html; body.classList.remove("swap-out", "swap-in"); void body.offsetWidth; body.classList.add("swap-in"); after(); }, 130);
        };
        PAGES.apps.list = draw;
        draw();
        if (!installedApps) { installedApps = await rpc("installedApps").catch(() => []); if (ok()) draw(); }
      },
    },
    appinfo: {
      shell: name => {
        const a = APPS.find(x => x.name === name);
        if (!a) return "";
        const inst = isInstalled(a), same = APPS.filter(x => x.cat === a.cat && x !== a).slice(0, 6);
        return `<div class="app-hero"><div class="app-icon big">${appIconHtml(a)}</div><div><h1>${esc(a.name)}</h1><div class="dev">${esc(a.dev)}</div>
            <div class="row-btns"><button class="btn accent" data-act="open" data-url="${esc(a.site)}">${inst ? "Open website" : "Get it from " + esc(a.dev)}</button>${discordButton(a.name, appIcon(a), a.site)}${desktopButton(a.name, a.site, [{ url: appIcon(a), label: "App icon" }, { url: `https://icons.duckduckgo.com/ip3/${a.domain.split("/")[0]}.ico`, label: "Site icon" }], true)}</div></div></div>
          <div class="app-facts"><div><small>Category</small><b>${esc(a.cat)}</b></div><div><small>Price</small><b>${esc(a.price)}</b></div><div><small>Developer</small><b>${esc(a.dev)}</b></div><div><small>On this PC</small><b>${installedApps ? (inst ? "Installed" : "Not installed") : "..."}</b></div></div>
          <div class="box"><h3>About</h3><p>${esc(a.about)}</p><p class="muted" style="font-size:13px">Downloads come from ${esc(new URL(a.site).hostname)}, the official site.</p></div>
          ${same.length ? `<div class="sec">${sectionHead("apps", "More " + esc(a.cat))}<div class="app-grid">${same.map(x => appRow(x)).join("")}</div></div>` : ""}`;
      },
      async fill(name, ok) {
        await refreshDesktop();
        if (!installedApps) installedApps = await rpc("installedApps").catch(() => []);
        if (ok()) $("#page").innerHTML = PAGES.appinfo.shell(name);
      },
    },

    // -------------------------------------------------- Library
    library: {
      shell: () => '<div class="lib-hero skeleton"></div><div class="spinner"></div>',
      async fill(_, ok) {
        await Promise.all([loadLibrary(), refreshDesktop()]);
        let lib = libraryGames();
        await matchArt(lib);
        lib = libraryGames();
        await getItems(lib.map(g => g.artId));
        if (!ok()) return;
        lib.sort((a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name));
        const recent = lib.filter(g => g.lastPlayed || g.minutes);
        if (!lib.length) {
          $("#page").innerHTML = `<div class="empty" style="padding-top:140px"><b>No games on this PC yet</b>Install something with Steam or Epic, add a game's .exe, or save games from the Store.<div class="row-btns" style="justify-content:center;margin-top:22px"><button class="btn accent" data-act="addexe">${lineIc("plus")} Add a game</button><button class="btn glass" data-act="go" data-page="store">Browse the Store</button></div></div>`;
          return;
        }
        const sel = lib.find(g => g.key === libSel) || recent[0] || lib[0];
        libSel = sel.key;
        const it = items.get(sel.artId);
        setGlow(it ? heroUrl(it) : "");
        const src = { steam: "Steam", epic: "Epic Games", exe: "Added by you" }[sel.source] || "";
        const show = state.settings.libShow || "all", sort = state.settings.libSort || "recent";
        const favIds = new Set(state.favs.filter(f => f.page === "app").map(f => +f.arg));
        const list = lib.filter(g => !libFilter || g.name.toLowerCase().includes(libFilter.toLowerCase()))
          .filter(g => show === "all" || (show === "installed" ? g.installed : show === "favs" ? favIds.has(g.artId) : !g.installed))
          .sort(sort === "az" ? (a, b) => a.name.localeCompare(b.name) : sort === "played" ? (a, b) => (b.minutes || 0) - (a.minutes || 0) : sort === "size" ? (a, b) => (b.size || 0) - (a.size || 0) : (a, b) => (b.lastPlayed || 0) - (a.lastPlayed || 0) || a.name.localeCompare(b.name));
        const favGames = lib.filter(g => favIds.has(g.artId));
        const cov = (g, sub) => { const ci = items.get(g.artId); return card({ act: "lib", attrs: `data-key="${esc(g.key)}" title="${esc(g.name)}"`, cover: (ci && coverUrl(ci)) || g.cover, wide: ci && headerUrl(ci), name: g.name, sel: g.key === sel.key, sub, badge: g.installed ? "" : '<span class="badge dark">Saved</span>' }); };
        const target = sel.installed ? (sel.source === "steam" ? `steam://rungameid/${sel.appid}` : sel.source === "epic" ? sel.launch : sel.path) : `https://store.steampowered.com/app/${sel.appid}/`;
        $("#page").innerHTML = `<div class="lib-hero">${it && heroUrl(it) ? `<img class="bg" src="${pxe(heroUrl(it))}">` : ""}
          <div class="body">${sel.artId ? `<img class="logo" src="${pxe(logoUrl(sel.artId))}" data-fb="${esc(sel.name)}" data-tag="h1" onerror="imgFail(this)">` : `<h1>${esc(sel.name)}</h1>`}
            <p>${esc(blurb(it) || (sel.installed ? "Installed on this PC." : "Saved from the store. Install it through Steam to play."))}</p>
            <div class="meta"><span>${esc(src)}</span>${sel.size ? `<span>${(sel.size / 1073741824).toFixed(1)} GB</span>` : ""}<span class="acc">${hours(sel.minutes)} played</span><span>${sel.lastPlayed ? "Played " + ago(sel.lastPlayed) : "Not played yet"}</span></div>
            <div class="row-btns">${sel.installed ? `<button class="btn white" data-act="play" data-key="${esc(sel.key)}">${ic("play")} Play</button>` : `<button class="btn white" data-act="open" data-url="steam://install/${sel.appid}">${lineIc("download")} Install</button>`}
              ${discordButton(it && !it.missing && it.name && sel.source !== "epic" ? it.name : sel.name, it ? coverUrl(it) || headerUrl(it) : "", (sel.appid || sel.artId) ? `https://store.steampowered.com/app/${sel.appid || sel.artId}/` : "")}
              ${desktopButton(sel.name, target, it ? [{ url: coverUrl(it), label: "Cover" }, { url: headerUrl(it), label: "Banner" }, { url: heroUrl(it), label: "Artwork" }, { url: sel.artId ? logoUrl(sel.artId) : "", label: "Logo" }] : [])}
              ${sel.appid ? `<button class="btn glass round" data-act="app" data-id="${sel.appid}" title="Store page">${lineIc("ext")}</button>` : ""}
              ${sel.folder ? `<button class="btn glass round" data-act="folder" data-path="${esc(sel.folder)}" title="Open the game's folder">${lineIc("folder")}</button>` : ""}
              <button class="btn glass round" data-act="libmenu" data-key="${esc(sel.key)}" title="More">${lineIc("more")}</button></div></div></div>
          ${favGames.length ? `<div class="sec">${sectionHead("heart", "Favourites", `<span class="sub">${favGames.length}</span>`)}${strip("lf", favGames.map(g => cov(g, hours(g.minutes) + " played")).join(""))}</div>` : ""}
          ${recent.length ? `<div>${sectionHead("clock", "Recently played", `<span class="sub">${recent.length} games</span>`)}${strip("lr", recent.slice(0, 20).map(g => cov(g, hours(g.minutes) + " played")).join(""))}</div>` : ""}
          <div class="sec">${sectionHead("library", "All games", `<span class="sub">${lib.length}</span><div class="grow"></div><button class="btn small glass" data-act="addexe">${lineIc("plus")} Add a game</button><button class="btn small glass" data-act="rescan">${lineIc("refresh")} Rescan</button><label class="mini-search">${ic("search")}<input id="libSearch" placeholder="Search your games" value="${esc(libFilter)}"></label>`)}
            <div class="lib-tools"><div class="seg">${[["all", "All"], ["installed", "Installed"], ["favs", "Favourites"], ["saved", "Saved"]].map(([v, l]) => `<button class="${show === v ? "on" : ""}" data-act="libshow" data-v="${v}">${l}</button>`).join("")}</div>
              <select class="select" data-act="libsort">${[["recent", "Recently played"], ["az", "A to Z"], ["played", "Most played"], ["size", "Size on disk"]].map(([v, l]) => `<option value="${v}" ${sort === v ? "selected" : ""}>${l}</option>`).join("")}</select>
              <div class="grow"></div><button class="btn small glass" data-act="surprise">${lineIc("dice")} Surprise me</button><button class="btn small glass" data-act="stats">${lineIc("stats")} Your stats</button></div>
            <div class="grid">${list.map(g => cov(g, { steam: "Steam", epic: "Epic Games", exe: "Your game" }[g.source] || "")).join("") || '<p class="muted">No matches.</p>'}</div></div>`;
      },
    },

    // -------------------------------------------------- Wallpaper
    wallpaper: {
      shell: () => `<div class="wv"><div class="wv-stage"><img class="wv-reflect" id="wvReflect" alt="" ${wallNow ? `src="${esc(wallNow.src)}"` : ""}>
          <div class="wv-hero" id="wvHero"><div class="wv-layers" id="wvLayers"></div><div class="wv-shade"></div><div class="wv-clock" id="wvClock"><b></b><span></span></div>
            <div class="wv-foot"><div class="wv-name" id="wvName"></div><div class="wv-acts" id="wvActs"></div></div></div></div>
        <div class="wv-panels" id="wvPanels"></div>
        <div class="sec"><div class="wv-library-head"><div><h2 id="wallFolderTitle">Your wallpapers</h2><p id="wallFolderSub"></p></div><label class="mini-search">${ic("search")}<input id="wallSearch" placeholder="Search wallpapers" value="${esc(wallSearch)}"></label><button class="btn small glass" id="wallFolderManage" data-act="wlfoldermanage" hidden>Edit collection</button></div><div class="wv-folders" id="wallFolders"></div><div class="wv-moods" id="wallMoods"></div><div class="wv-grid" id="wallList"></div></div>
        <div id="wvArt"><div class="sec">${sectionHead("library", "From your games")}<div class="wv-row">${'<div class="wv-art sk"></div>'.repeat(5)}</div></div></div></div>`,
      async fill(_, ok) {
        wallClock();
        if (wallNow) { drawWall(); drawWallList(); }
        await checkWall();
        if (!ok()) return;
        applyWall();
        drawWall();
        drawWallList();
        setGlow("");
        drawWallArt();
      },
    },

    // -------------------------------------------------- Deals (reached from Home's sale row)
    deals: {
      shell: () => `<div class="large-title">Deals</div><p class="subtitle">Live discounts on PC games from the official stores, via CheapShark</p>
        <div id="dealWish"></div><div id="dealFree"></div>
        <div class="sec">${sectionHead("deals", "All deals")}</div>
        <div class="deal-tools"><div class="seg">${["Deal Rating", "Savings", "Price", "Metacritic", "Release"].map(s => `<button class="${s === dealSort ? "on" : ""}" data-act="dealsort" data-v="${s}">${s === "Deal Rating" ? "Best" : s}</button>`).join("")}</div>
          <div class="seg">${[["60", "Any price"], ["5", "Under $5"], ["10", "Under $10"], ["20", "Under $20"], ["0", "Free"]].map(([v, l]) => `<button class="${v === dealMax ? "on" : ""}" data-act="dealmax" data-v="${v}">${l}</button>`).join("")}</div></div>
        <div class="deal-grid" id="deals">${skCovers(14)}</div>`,
      async fill(_, ok) {
        const q = new URLSearchParams({ pageSize: 60, sortBy: dealSort, onSale: 1, upperPrice: +dealMax });
        const [deals, stores] = await Promise.all([getJson("https://www.cheapshark.com/api/1.0/deals?" + q, 1800), getJson("https://www.cheapshark.com/api/1.0/stores", 7 * 86400)]);
        const storeName = Object.fromEntries((stores || []).map(s => [s.storeID, s.storeName]));
        wishlistDeals(ok);
        freeGames(ok);
        const seen = new Set(), list = deals.filter(d => !seen.has(d.gameID) && seen.add(d.gameID));
        // Most deals come from stores CheapShark doesn't link to Steam: find each one's Steam page by name for real artwork.
        const simple = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
        await Promise.all(list.filter(d => !+d.steamAppID).slice(0, 30).map(async d => {
          try {
            const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(d.title)}&cc=${cc()}&l=english`, 7 * 86400);
            const hit = (r.items || []).find(x => simple(x.name) === simple(d.title));
            if (hit) d.steamAppID = String(hit.id);
          } catch { }
        }));
        await getItems(list.map(d => +d.steamAppID).filter(Boolean));
        if (!ok()) return;
        $("#deals").innerHTML = list.map(d => {
          const it = items.get(+d.steamAppID), good = it && !it.missing;
          const priceLine = `<span class="price-line"><b>${+d.salePrice === 0 ? "Free" : "$" + esc(d.salePrice)}</b><s>$${esc(d.normalPrice)}</s> · ${esc(storeName[d.storeID] || "")}</span>`;
          return card({ act: "open", attrs: `data-url="https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(decodeURIComponent(d.dealID))}"`, cover: good ? coverUrl(it) : "", wide: (good && headerUrl(it)) || d.thumb, name: d.title, badge: `<span class="badge">-${Math.round(+d.savings)}%</span>`, sub: priceLine });
        }).join("") || '<div class="empty" style="grid-column:1/-1"><b>No deals match</b>Try another price.</div>';
        // A deal whose picture won't load is dropped rather than shown as a blank card.
        $("#deals").addEventListener("error", e => { if (e.target.tagName === "IMG") e.target.closest(".cover")?.remove(); }, true);
      },
    },

    // -------------------------------------------------- Desktop setups
    setups: {
      shell: () => `<div class="ds"><div class="ds-head"><div><div class="large-title">Desktop</div><p class="subtitle">Icons for your games and apps that match your wallpaper, placed where it's calm</p></div>
          <div class="row-btns"><button class="btn glass" data-act="dsshuffle">${lineIc("dice")} Shuffle</button><button class="btn accent" data-act="dsapply">${lineIc("desktop")} Put on my desktop</button></div></div>
        <div class="ds-main"><div class="ds-prev loading" id="dsPrev"></div><div class="ds-build" id="dsBuild"></div></div>
        <div class="sec">${sectionHead("sparkle", "Presets", '<span class="sub">A starting point; Shuffle gives a new mix in the same style</span>')}
          <div class="ds-presets">${DESK_PRESETS.map(p => `<button class="ds-preset ${setupCfg().preset === p.id ? "on" : ""}" style="--c:${p.color}" data-act="dspreset" data-v="${p.id}"><span class="ax-bi">${ic(p.icon)}</span><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></button>`).join("")}</div></div></div>`,
      async fill(_, ok) {
        drawDeskBuild();
        deskInfo = await rpc("desktopSetup").catch(() => null);
        if (!ok()) return;
        if (deskInfo?.wallpaper) {
          deskWall = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = deskInfo.wallpaper; });
          if (deskWall) deskEnergy = wallEnergy(deskWall, deskInfo, deskGrid(deskInfo));
          setGlow("");
        }
        await refreshDesk(true);
      },
    },

    // -------------------------------------------------- Settings
    settings: {
      shell: () => {
        const s = state.settings;
        const cell = (icon, color, title, right, sub = "") => `<div class="cell"><div class="ci" style="background:${color}">${ic(icon)}</div><div class="txt">${title}${sub ? `<small>${sub}</small>` : ""}</div>${right}</div>`;
        return `<div class="settings"><div class="large-title">Settings</div>
          <div class="group-title">Appearance</div><div class="group">
            ${cell("palette", "#ff9f0a", "Accent colour", `<div class="swatches">${Object.entries(ACCENTS).map(([k, v]) => `<button class="${s.accent === k ? "on" : ""}" style="background:${v[0]}" title="${k}" data-act="accent" data-v="${k}"></button>`).join("")}</div>`)}
            ${cell("eye", "#5e5ce6", "Ambient light", `<button class="switch ${s.ambient ? "on" : ""}" data-act="ambient"></button>`, "Tints the background with the game you're looking at")}
            ${cell("stats", "#30d158", "Dynamic Island", `<select class="select" data-act="island">${[["auto", "Music and downloads"], ["stats", "PC stats"], ["off", "Off"]].map(([v, l]) => `<option value="${v}" ${(s.island || "auto") === v ? "selected" : ""}>${l}</option>`).join("")}</select>`, "The pill at the top of the window")}
            ${cell("apps", "#bf5af2", "Hide tabs when scrolling", `<button class="switch ${s.autoHideTop ? "on" : ""}" data-act="autohide"></button>`, "Slides the tab bar away as you scroll down, back when you scroll up")}
            ${cell("wall", "#ff375f", "Background", `<select class="select" data-act="wall">${[["ambient", "Ambient (game colours)"], ["aurora", "Aurora"], ["sunset", "Sunset"], ["ocean", "Ocean"], ["midnight", "Midnight"], ["plain", "Plain black"]].map(([v, l]) => `<option value="${v}" ${(s.wall || "ambient") === v ? "selected" : ""}>${l}</option>`).join("")}</select>`, "The colours behind every page")}
            ${cell("eye", "#64d2ff", "Blur game backgrounds", `<button class="switch ${s.blurHero ? "on" : ""}" data-act="blurhero"></button>`, "Off shows console games' artwork sharp, from their trailer")}
            ${cell("sound", "#30d158", "Interface sounds", `<button class="switch ${s.sounds ? "on" : ""}" data-act="sounds"></button>`, "A soft tick when you click")}
            ${cell("sparkle", "#ff9f0a", "Seasonal themes", `<button class="switch ${s.seasons !== false ? "on" : ""}" data-act="seasons"></button>`, "Snow at Christmas, bats at Halloween, lanterns at Eid and more")}
            ${cell("calendar", "#5e5ce6", "Preview a season", `<select class="select" data-act="seasonpreview"><option value="">By date (${esc(seasonNow()?.name || "none right now")})</option>${SEASONS.map(x => `<option value="${x.id}" ${s.seasonPreview === x.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`, "See what each theme looks like")}
            ${cell("keys", "#8e8e93", "Keyboard shortcuts", '<button class="btn small glass" data-act="keys">Show</button>', "Ctrl+K jumps to anything")}</div>
          <div class="group-title">General</div><div class="group">
            ${cell("home", "#0a84ff", "Open on", `<select class="select" data-act="start">${TABS.slice(0, 6).map(([id, l]) => `<option value="${id}" ${s.start === id ? "selected" : ""}>${l}</option>`).join("")}</select>`)}
            ${cell("bolt", "#30d158", "Open when Windows starts", `<button class="switch" id="startupSw" data-act="startup" aria-label="Open when Windows starts"></button>`, "Waits in your taskbar until you need it")}
            ${cell("region", "#ff375f", "Store region", `<select class="select" data-act="region">${[["gb", "United Kingdom"], ["us", "United States"], ["eu", "Europe"], ["ca", "Canada"], ["au", "Australia"]].map(([v, l]) => `<option value="${v}" ${s.region === v ? "selected" : ""}>${l}</option>`).join("")}</select>`, "For Steam prices")}
            ${cell("eye", "#8e8e93", "Hidden games", `<button class="btn small glass" data-act="unhide" ${state.hidden.length ? "" : "disabled"}>Show all</button>`, state.hidden.length ? state.hidden.length + " hidden" : "None")}
            ${cell("refresh", "#64d2ff", "Store data", '<button class="btn small glass" data-act="clearcache">Refresh</button>', "Pages are kept for a few hours so they open instantly")}</div>
          <div class="group-title">About Rook</div><div class="group">
            ${cell("refresh", "#7b5cff", "Rook " + esc(updInfo?.version || ""), updGo(), `<span id="updText">${esc(updText())}</span>`)}
            ${cell("bolt", "#30d158", "Update automatically", `<button class="switch ${s.autoUpdate !== false ? "on" : ""}" data-act="updauto"></button>`, "Downloads new versions quietly; they start next time you open Rook")}
            ${updInfo?.repo ? cell("globe", "#8e8e93", "Source code", `<button class="btn small glass" data-act="open" data-url="https://github.com/${esc(updInfo.repo)}">GitHub</button>`, "Rook is free and open source") : ""}</div>
          <div class="group-title">Your PC</div><div class="group" id="pcGroup"><div class="cell"><div class="txt muted">Scanning...</div></div></div>
          <p class="foot-note">Used for “Can you run it?” on game pages.</p>
          <div class="group-title">On your desktop</div><div class="group" id="deskGroup"><div class="cell"><div class="txt muted">Loading...</div></div></div>
          <p class="foot-note">Shortcuts made with “Add to Desktop” use the game's or app's artwork as the icon. They open the game when it's installed, otherwise its store page or official site.</p>
</div>`;
      },
      async fill(_, ok) {
        rpc("startup").then(on => $("#startupSw")?.classList.toggle("on", !!on)).catch(() => { });
        await Promise.all([refreshDesktop(), loadSpecs()]);
        if (!ok()) return;
        if (pcSpecs) {
          const row = (icon, color, title, value) => `<div class="cell"><div class="ci" style="background:${color}">${ic(icon)}</div><div class="txt">${title}</div><span class="val">${esc(value)}</span></div>`;
          $("#pcGroup").innerHTML = row("stats", "#30d158", "Graphics", `${pcSpecs.gpu}${pcSpecs.vram ? " · " + pcSpecs.vram + " GB" : ""}`)
            + row("bolt", "#0a84ff", "Processor", `${pcSpecs.cpu} · ${pcSpecs.threads} threads`)
            + row("grid", "#bf5af2", "Memory", pcSpecs.ram + " GB")
            + row("folder", "#ff9f0a", "Free space", pcSpecs.drives.map(x => `${x.name} ${Math.round(x.free)} GB`).join(" · "))
            + row("home", "#8e8e93", "System", pcSpecs.os);
        }
        $("#deskGroup").innerHTML = [...desktopNames].map(n => `<div class="cell"><div class="ci" style="background:#3a3a3c">${ic("desktop")}</div><div class="txt">${esc(n)}</div><button class="btn small danger" data-act="offdesk" data-name="${esc(n)}">Remove</button></div>`).join("") || '<div class="cell"><div class="txt muted">Nothing yet. Use “Add to Desktop” on any game or app.</div></div>';
      },
    },
  };

  const favicon = a => `https://www.google.com/s2/favicons?domain=${encodeURIComponent(a.domain)}&sz=256`;
  const appIcon = a => window.APP_ICONS?.[a.name] || favicon(a);
  // Apps from one company with no logo of their own get a coloured tile with their initials instead of the company's icon.
  const sharedDomain = (() => { const c = {}; for (const a of APPS) { const d = a.domain.split("/")[0]; c[d] = (c[d] || 0) + 1; } return c; })();
  // The app the site is named after (Steam on steampowered.com) keeps the site's icon.
  const needsTile = a => !window.APP_ICONS?.[a.name] && sharedDomain[a.domain.split("/")[0]] > 1 && !a.domain.split("/")[0].replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]/g, "").startsWith(a.name.toLowerCase().replace(/[^a-z0-9]/g, ""));
  const appTile = a => {
    let h = 0; for (const ch of a.name) h = (h * 31 + ch.charCodeAt(0)) % 360;
    const words = a.name.replace(/^(Microsoft|NVIDIA|Adobe|GitHub|JetBrains|Steam)\s+/i, "").split(/\s+/).filter(Boolean);
    const ini = (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
    return `<span class="tile" style="--h:${h}">${esc(ini)}</span>`;
  };
  const appIconHtml = a => needsTile(a) ? appTile(a) : `<img src="${pxe(appIcon(a))}" data-fb2="${esc(px(favicon(a)))}" loading="lazy" onerror="if(this.dataset.fb2&&this.src.indexOf(this.dataset.fb2)<0&&this.getAttribute('src')!==this.dataset.fb2){this.src=this.dataset.fb2}else{this.remove()}">`;
  const isInstalled = a => !!installedApps && installedApps.some(n => a.match.some(m => n.toLowerCase() === m.toLowerCase().trim() || n.toLowerCase().startsWith(m.toLowerCase())));
  const appRow = a => `<div class="app-row"><button class="app-icon" data-act="appinfo" data-v="${esc(a.name)}">${appIconHtml(a)}</button>
    <button class="txt" data-act="appinfo" data-v="${esc(a.name)}" style="text-align:left"><div class="n">${esc(a.name)}</div><div class="d">${esc(a.cat)} · ${esc(a.dev)}</div></button>
    <button class="get ${isInstalled(a) ? "installed" : ""}" data-act="getapp" data-v="${esc(a.name)}">${isInstalled(a) ? "OPEN" : "GET"}</button></div>`;

  function tickCountdowns() {
    for (const el of $$(".countdown[data-at]")) {
      let s = Math.max(0, Math.floor((+el.dataset.at - now()) / 1000));
      const d = Math.floor(s / 86400); s -= d * 86400;
      const h = Math.floor(s / 3600); s -= h * 3600;
      const m = Math.floor(s / 60); s -= m * 60;
      el.innerHTML = [[d, "DAYS"], [h, "HRS"], [m, "MIN"], [s, "SEC"]].map(([v, l]) => `<div><b>${String(v).padStart(2, "0")}</b><span>${l}</span></div>`).join("");
    }
  }
  setInterval(tickCountdowns, 1000);

  // ------------------------------------------------------------------ sheets

  function modal(html) { $("#modal").innerHTML = `<div class="card">${html}</div>`; $("#modal").hidden = false; }
  function closeModal() { $("#modal").hidden = true; $("#modal").innerHTML = ""; $("#modal").className = "modal"; pick = null; peCur = null; }
  $("#modal").addEventListener("mousedown", e => { if (e.target.id === "modal") closeModal(); });

  function libMenu(key) {
    const g = libraryGames().find(x => x.key === key);
    if (!g) return;
    modal(`<h2>${esc(g.name)}</h2><p class="muted" style="margin:0">${esc({ steam: "Installed with Steam", epic: "Installed with Epic Games", exe: g.path || "" }[g.source] || "Saved from the store")}</p>
      <div class="actions">
        ${!g.appid ? `<button data-act="changeart" data-key="${esc(key)}">Change cover art</button>` : ""}
        ${g.source === "steam" && g.installed ? `<button data-act="open" data-url="steam://validate/${g.appid}">Verify game files</button><button data-act="open" data-url="steam://open/screenshots/${g.appid}">Screenshots</button><button data-act="open" data-url="steam://nav/games/details/${g.appid}">Open in Steam</button><button data-act="open" data-url="steam://uninstall/${g.appid}">Uninstall with Steam</button>` : ""}
        ${g.saved ? `<button data-act="save" data-id="${g.appid}">Remove from library</button>` : ""}
        ${g.source === "exe" ? `<button class="red" data-act="removeexe" data-key="${esc(key)}">Remove from library</button>` : `<button class="red" data-act="hide" data-key="${esc(key)}">Hide from library</button>`}
      </div><div class="actions"><button data-act="close" style="text-align:center;font-weight:700">Cancel</button></div>`);
  }
  async function changeArt(key) {
    const g = libraryGames().find(x => x.key === key);
    modal(`<h2>Cover art for ${esc(g.name)}</h2><p class="muted" style="margin:0">Pick the matching game; its Steam artwork is used.</p><label class="mini-search" style="width:100%;margin:14px 0">${ic("search")}<input id="artSearch" value="${esc(g.name)}"></label><div id="artResults"><div class="spinner" style="margin:20px auto"></div></div>`);
    const run = async () => {
      const r = await getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent($("#artSearch").value)}&cc=${cc()}&l=english`, 86400);
      $("#artResults").innerHTML = (r.items || []).map(x => `<button class="pick" data-act="setart" data-key="${esc(key)}" data-id="${x.id}"><img src="${pxe(x.tiny_image)}">${esc(x.name)}</button>`).join("") || '<p class="muted">Nothing found.</p>';
    };
    $("#artSearch").addEventListener("change", run);
    run();
  }
  // Add your own game: choose its folder (or .exe), pick the program, name it, and say which game it is for the artwork.
  let addFlow = null;
  function addExe() {
    modal(`<h2>Add a game</h2><p class="muted" style="margin:0">Any game on your PC, from any store or none. It goes in your library with its artwork.</p>
      <div class="actions"><button data-act="addfolder"><b>Choose the game's folder</b><br><span class="muted" style="font-size:13px">Rook finds the game's .exe inside it</span></button><button data-act="addexefile"><b>Choose the .exe</b><br><span class="muted" style="font-size:13px">If you already know which file it is</span></button></div>
      <div class="actions"><button data-act="close" style="text-align:center;font-weight:700">Cancel</button></div>`);
  }
  async function addFromFolder() {
    let r;
    try { r = await rpc("pickFolder"); } catch (e) { toast("Couldn't read that folder", e.message, "", "bolt"); return; }
    if (!r) return;
    if (!r.exes.length) { toast("No programs in that folder", r.folder, "", "folder"); return; }
    startAdd(r.folder, r.exes, r.exes[0].product && r.exes[0].product.length < 50 ? r.exes[0].product : r.name);
  }
  async function addFromExe() {
    let p;
    try { p = await rpc("pickExe"); } catch (e) { toast("Couldn't add the game", e.message, "", "bolt"); return; }
    if (!p) return;
    startAdd(p.path.replace(/\\[^\\]+$/, ""), [{ path: p.path, file: p.path.split("\\").pop(), mb: 0, product: p.name }], p.name);
  }
  function startAdd(folder, exes, name) {
    addFlow = { folder, exes, sel: 0, name, query: name, match: null, results: null };
    drawAdd();
    findMatches(name);
  }
  async function findMatches(q) {
    if (!addFlow) return;
    addFlow.query = q;
    addFlow.results = null;
    drawAdd();
    try {
      const [steam, wiki] = await Promise.all([
        getJson(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(q)}&cc=${cc()}&l=english`, 86400).then(r => getItems((r.items || []).map(x => x.id), true)).catch(() => []),
        wikiSearch(q).catch(() => []),
      ]);
      if (!addFlow || addFlow.query !== q) return;
      addFlow.results = [
        ...steam.slice(0, 8).map(it => ({ kind: "steam", appid: it.appid, name: it.name, cover: coverUrl(it) || headerUrl(it), sub: "Steam" })),
        ...wiki.slice(0, 6).map(g => ({ kind: "wiki", name: g.title, cover: g.cover, sub: g.platforms || "Console" })),
      ].filter(x => x.cover);
      if (!addFlow.match && addFlow.results[0]) addFlow.match = addFlow.results[0];
    } catch { addFlow.results = []; }
    if (addFlow && !$("#modal").hidden) drawAdd();
  }
  function drawAdd() {
    const a = addFlow;
    modal(`<h2>Add a game</h2><p class="muted" style="margin:0">${esc(a.folder)}</p>
      <div class="pick-head"><span class="label">The game's program</span></div>
      <div class="exe-list">${a.exes.map((x, i) => `<button class="exe ${i === a.sel ? "on" : ""}" data-act="addpickexe" data-v="${i}"><span class="radio"></span><span class="exe-name">${esc(x.file)}</span><span class="muted">${x.product ? esc(x.product) + " · " : ""}${x.mb ? x.mb + " MB" : ""}</span></button>`).join("")}</div>
      <div class="pick-head"><span class="label">Name</span></div>
      <label class="mini-search" style="width:100%"><input id="addName" value="${esc(a.name)}" maxlength="80"></label>
      <div class="pick-head"><span class="label">Which game is it?</span><label class="mini-search" style="width:280px">${ic("search")}<input id="addSearch" value="${esc(a.query)}" placeholder="Search Steam and consoles"></label></div>
      <div class="match-grid">${a.results === null ? '<div class="spinner" style="margin:14px auto"></div>' : a.results.map((m, i) => `<button class="match ${a.match === m ? "on" : ""}" data-act="addmatch" data-v="${i}"><img src="${pxe(m.cover)}"><b>${esc(m.name)}</b><small>${esc(m.sub)}</small></button>`).join("") || '<p class="muted">No matches. It can still be added without artwork.</p>'}</div>
      <div class="pick-foot"><button class="btn small glass" data-act="close">Cancel</button><div class="grow"></div><button class="btn accent small" data-act="addsave">Add to library</button></div>`);
    $("#addName").addEventListener("input", e => (addFlow.name = e.target.value));
    const s = $("#addSearch");
    s.addEventListener("keydown", e => { if (e.key === "Enter") findMatches(s.value.trim()); });
  }
  function saveAdded() {
    const a = addFlow, exe = a.exes[a.sel];
    if (!exe) return;
    const key = "exe:" + exe.path.toLowerCase();
    const entry = { key, name: (a.name || "").trim() || exe.file, path: exe.path, folder: exe.path.replace(/\\[^\\]+$/, ""), minutes: 0, lastPlayed: 0, size: 0 };
    if (a.match?.kind === "steam") state.art[key] = a.match.appid;
    else { state.art[key] = 0; if (a.match?.cover) entry.cover = a.match.cover; }
    state.manual = state.manual.filter(g => g.key !== key).concat(entry);
    libSel = key;
    save();
    closeModal();
    addFlow = null;
    toast("Added to your library", entry.name, a.match?.cover || "", "plus");
    if (page === "library") render(true); else go("library");
  }

  // ------------------------------------------------------------------ events

  document.addEventListener("click", async e => {
    const t = e.target.closest("[data-act]");
    if (!t || t.tagName === "SELECT" || t.tagName === "INPUT" || t.disabled) return;
    const id = +t.dataset.id, key = t.dataset.key, v = t.dataset.v;
    switch (t.dataset.act) {
      case "go": go(t.dataset.page); break;
      case "app": closeModal(); go("app", id); break;
      case "cgame": go("cgame", t.dataset.id); break;
      case "xgame": go("xgame", t.dataset.id); break;
      case "platform": platform = v; allShown = 60; allLetter = ""; page === "consoles" ? render(true) : go("consoles"); break;
      case "conmode": conMode = v; allShown = 60; allLetter = ""; render(true); break;
      case "allmore": allShown += 60; PAGES.consoles.drawAll?.(); break;
      case "allletter": allLetter = allLetter === v ? "" : v; allShown = 60; PAGES.consoles.drawAll?.(); break;
      case "appcat": {
        appCat = v;
        $$(".ax-cat").forEach(b => b.classList.toggle("on", b.dataset.v === v));
        $(`.ax-cat[data-v="${CSS.escape(v)}"]`)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
        if (page !== "apps") { go("apps"); break; }
        PAGES.apps.list?.(true);
        $("#page").scrollTo({ top: 0, behavior: "smooth" });
        break;
      }
      case "appinfo": go("appinfo", v); break;
      case "getapp": { const a = APPS.find(x => x.name === v); if (a) rpc("open", { url: a.site }).catch(err => toast("Couldn't open that", err.message)); break; }
      case "lib": {
        { const g = libraryGames().find(x => x.key === key); if (g?.artId) { libSel = key; go("app", g.artId); break; } }
        if (page !== "library") { libSel = key; go("library"); break; }
        if (libSel === key && e.detail >= 2) { const g = libraryGames().find(x => x.key === key); if (g?.installed) launch(g); break; }
        libSel = key; render(true); $("#page").scrollTo({ top: 0, behavior: "smooth" }); break;
      }
      case "play": { const g = libraryGames().find(x => x.key === key); if (g) { closeModal(); launch(g); } break; }
      case "fav": toggleFav(t); break;
      case "openref": openRef([...state.favs, ...state.viewed].find(f => f.k === t.dataset.k)); break;
      case "libshow": state.settings.libShow = v; save(); render(true); break;
      case "surprise": surprise(); break;
      case "stats": statsSheet(); break;
      case "palette": palette(); break;
      case "keys": keysSheet(); break;
      case "blurhero": state.settings.blurHero = !state.settings.blurHero; save(); t.classList.toggle("on", state.settings.blurHero); break;
      case "accttab": acctTab = DEMO || v === "overview" || v === "friends" ? v : "overview"; if (page !== "account") go("account"); else { $("#page").scrollTo({ top: 0, behavior: "smooth" }); PAGES.account.draw?.(); } break;
      case "friendsrc": friendSrc = v; PAGES.account.draw?.(); break;
      case "lbscope": lbScope = v; PAGES.account.draw?.(); break;
      case "lbsetup": lbSetupSheet(); break;
      case "lbcode": lbCodeSheet(); break;
      case "lbcopy": navigator.clipboard?.writeText($("#lbCode")?.textContent || "").then(() => toast("Copied", "Paste it into the Cloudflare editor", "", "check")); break;
      case "lbtoggle": t.classList.toggle("on"); break;
      case "lbsave": lbSave(); break;
      case "lbremove": {
        if (lbServer()) rpc("lb", { method: "DELETE", url: `${lbServer()}/rig?id=${encodeURIComponent(state.rigId)}` }).then(() => toast("Your rig was removed", "", "", "trash")).catch(err => toast("Couldn't remove it", err.message, "", "bolt"));
        state.settings.lbShare = false; save(); closeModal(); render(true); break;
      }
      case "rigview": {
        const r = PAGES.account.rows?.[+t.dataset.i];
        if (!r) break;
        modal(`<h2>${esc(r.me ? "Your rig" : r.name)}</h2><p class="muted" style="margin:0">${esc([r.gpu, r.cpu, r.ram ? r.ram + " GB RAM" : ""].filter(Boolean).join(" · "))} · score ${r.score}</p><div class="rig-3d modal3d" id="rigModal"><div class="spinner"></div><span class="rig-hint">Drag to turn · scroll to zoom</span></div>`);
        rig3d($("#rigModal"), r);
        break;
      }
      case "startup": rpc("startup", { on: !t.classList.contains("on") }).then(on => t.classList.toggle("on", !!on)).catch(e => toast("Couldn't change that", e.message, "", "bolt")); break;
      case "pfp": pfpPick(); break;
      case "pfpgo": pfpSave(); break;
      case "pfpoff": state.pfp = ""; save(); closeModal(); pfpShow(); toast("Picture removed", "", "", "user"); break;
      case "pfpname": pfpName(); break;
      case "pfpnamego": state.myName = $("#pfpNameIn").value.trim().slice(0, 32); save(); closeModal(); pfpShow(); break;
      case "updcheck": rpc("updateCheck").then(showUpdate).catch(e => toast("Couldn't check", e.message, "", "bolt")); break;
      case "updrestart": rpc("updateRestart"); break;
      case "updauto": state.settings.autoUpdate = state.settings.autoUpdate === false; save(); t.classList.toggle("on", state.settings.autoUpdate); break;
      case "seasons": state.settings.seasons = state.settings.seasons === false; save(); t.classList.toggle("on", state.settings.seasons !== false); applySeason(); break;
      case "sounds": state.settings.sounds = !state.settings.sounds; save(); t.classList.toggle("on", state.settings.sounds); tick(); break;
      case "clearviewed": state.viewed = []; save(); render(true); break;
      case "open": try { await rpc("open", { url: t.dataset.url }); } catch (err) { toast("Couldn't open that", err.message, "", "ext"); } break;
      case "folder": try { await rpc("folder", { path: t.dataset.path }); } catch (err) { toast("Couldn't open the folder", err.message, "", "folder"); } break;
      case "desk": iconPicker(t.dataset.pick); break;
      case "pickicon": pick.selected = t.dataset.url; drawPicker(); autoFit(pick.selected); break;
      case "pickfit": pick.fit = !!v; drawPicker(); break;
      case "pickmine": try { const m = await rpc("pickImage"); if (m && pick) { pick.mine = m; pick.selected = m.data; drawPicker(); } } catch (err) { toast("Couldn't use that picture", err.message, "", "folder"); } break;
      case "pickstand": pick.standIn = !!v; drawPicker(); break;
      case "pickmode": pick.mode = v; drawPicker(); break;
      case "pickdiscord": pick.discord = !pick.discord; drawPicker(); break;
      case "islmusic": rpc("musicCmd", { action: v }).then(() => setTimeout(pollMusic, 250)).catch(() => { }); break;
      case "addfolder": addFromFolder(); break;
      case "addexefile": addFromExe(); break;
      case "addpickexe": addFlow.sel = +v; drawAdd(); break;
      case "addmatch": addFlow.match = addFlow.results[+v]; drawAdd(); break;
      case "addsave": saveAdded(); break;
      case "presence": presenceSheet(t.dataset.name, t.dataset.image, t.dataset.url); break;
      case "presencego": presenceStart(); break;
      case "dsset": { const c = setupCfg(); c[t.dataset.f] = v; c.preset = ""; save(); if (t.dataset.f === "games" || t.dataset.f === "apps") refreshDesk(true); else { refreshDesk(false); } break; }
      case "dstoggle": { const c = setupCfg(), f = t.dataset.f; c[f] = c[f].includes(v) ? c[f].filter(x => x !== v) : [...c[f], v]; c.preset = ""; save(); refreshDesk(true); break; }
      case "dspreset": { const p = DESK_PRESETS.find(x => x.id === v); if (!p) break; Object.assign(setupCfg(), { games: String(p.s.games), genres: [...p.s.genres], apps: String(p.s.apps), kinds: [...p.s.kinds], preset: p.id, seed: Math.floor(Math.random() * 1e9) }); save(); $$(".ds-preset").forEach(b => b.classList.toggle("on", b.dataset.v === v)); $("#page").scrollTo({ top: 0, behavior: "smooth" }); refreshDesk(true); break; }
      case "dsshuffle": setupCfg().seed = Math.floor(Math.random() * 1e9); save(); refreshDesk(true); break;
      case "dsapply": applyDesk(); break;
      case "dsremove": removeDesk(); break;
      case "pe": { const f = t.dataset.f; peCur[f] = f === "type" ? +v : v; drawPE(); break; }
      case "pechip": peCur.state = v; drawPE(); break;
      case "peparty": peCur.party = !peCur.party; drawPE(); break;
      case "pickdedit": pick.view = "discord"; peCur = pick.dcfg; peOpened = 0; drawPicker(); break;
      case "pickdback": pick.view = ""; drawPicker(); break;
      case "presencestop": presenceStop(); break;
      case "consearch": { const q = $("#conSearch").value.trim(); if (q.length >= 2) go("search", q); break; }
      case "discordtest": { const inp = $("#discordId"); if (inp && inp.value.replace(/\D/g, "") !== state.settings.discordId) inp.dispatchEvent(new Event("change", { bubbles: true })); else testDiscord(); break; }
      case "pickgo": {
        const p = pick;
        closeModal();
        // Discord shows the cover from the web, so a picture from this PC falls back to the official artwork.
        const web = u => (/^https:\/\//.test(u || "") ? u : "");
        // Stand-ins always carry the Discord status, so their window can switch it on; "On at start" decides the first state.
        const discord = p.standIn ? { clientId: state.settings.discordId, activity: peClean({ ...p.dcfg, image: web(p.selected) || web(p.choices[0]?.url) }), autoOn: !!p.discord } : null;
        if (p.standIn) peRemember(p.dcfg);
        await toDesktop(p.name, p.target, p.selected, p.fit, p.standIn ? (p.exe.trim() || guessExe(p.name)) : "", p.mode, discord);
        break;
      }
      case "offdesk": offDesktop(t.dataset.name); break;
      case "save": {
        const had = state.saved.includes(id);
        state.saved = had ? state.saved.filter(x => x !== id) : [...state.saved, id];
        save();
        const it = items.get(id);
        toast(had ? "Removed from your library" : "Added to your library", it?.name || "", it ? coverUrl(it) : "", "bookmark");
        closeModal();
        if (page === "store") PAGES.store.showFeat?.(); else render(true);
        break;
      }
      case "feat": featIndex = +v; PAGES.store.showFeat?.(); break;
      case "newpage": newPage += +v; PAGES.store.showNew?.(); break;
      case "genre": genreOn = v; $$(".genre").forEach(b => b.classList.toggle("on", b.dataset.v === v)); PAGES.store.fillGenre(() => page === "store"); break;
      case "scroll": { const s = $("#" + t.dataset.t); s?.scrollBy({ left: +v * (s.clientWidth + 10) }); break; }
      case "media": PAGES.app.showMedia?.(+t.dataset.i); break;
      case "xshot": activePlayer = null; $("#media").classList.remove("player", "paused", "idle"); $("#media").onclick = null; $("#media").innerHTML = `<img src="${pxe(t.dataset.src)}">`; $$(".thumbs button").forEach(b => b.classList.toggle("on", b === t)); break;
      case "libmenu": libMenu(key); break;
      case "changeart": changeArt(key); break;
      case "setart": state.art[key] = id; save(); closeModal(); render(true); break;
      case "hide": state.hidden.push(key); if (libSel === key) libSel = null; save(); closeModal(); render(true); break;
      case "unhide": state.hidden = []; save(); render(true); break;
      case "removeexe": state.manual = state.manual.filter(g => g.key !== key); libSel = null; save(); closeModal(); render(true); break;
      case "addexe": addExe(); break;
      case "rescan": await loadLibrary(true); toast("Library refreshed", installed.length + " games found on this PC", "", "refresh"); render(true); break;
      case "accent": state.settings.accent = v; applySettings(); save(); render(true); break;
      case "stats": state.settings.stats = !state.settings.stats; applySettings(); save(); render(true); break;
      case "walltheme": state.settings.wallTheme = !state.settings.wallTheme; save(); applyWall(); drawWall(); break;
      case "wluse": wallPut(v); break;
      case "wlfav": wallFav(v); break;
      case "wlname": wallRename(v); break;
      case "wlnamego": { const name = $("#wvRename")?.value.trim(), folder = $("#wvMoveFolder .on")?.dataset.v; if (name) wallDo(async () => { await rpc("wallpaperEdit", { wall: v, name, folder }); closeModal(); }); break; }
      case "wlmove": $$("#wvMoveFolder button").forEach(b => b.classList.toggle("on", b === t)); break;
      case "wlfolder": wallFolder = v; wallMood = "all"; drawWallList(); break;
      case "wlfoldernew": wallFolderDialog(true); break;
      case "wlfoldermanage": wallFolderDialog(); break;
      case "wlfoldersave": wallFolderSave(v); break;
      case "wlfolderdelete": wallFolderDelete(v); break;
      case "wlprev": wallStep(-1); break;
      case "wlnext": wallStep(1); break;
      case "wlshuffle": wallRandom(); break;
      case "wlmood": wallMood = v; drawWallList(); break;
      case "wlpick": if (wallNow) { state.wallPick = { ...(state.wallPick || {}), [wallNow.id]: v }; if (!v) delete state.wallPick[wallNow.id]; save(); applyWall(); drawWall(); } break;
      case "wlrotate": state.settings.wallRotate = +v; state.settings.wallRotAt = now(); save(); drawWall(); break;
      case "wlshow": wallLook(t.dataset.kind, +v); break;
      case "wllook": if (wallShow) wallLook(wallShow.kind, wallShow.i + +v); break;
      case "wllookclose": wallLookClose(); break;
      case "wlsave": case "wlset": { const x = wallShow && wallArt?.[wallShow.kind]?.[wallShow.i]; if (x) wallTake(x, t.dataset.act === "wlset"); break; }
      case "wlforget": wallDo(() => rpc("wallpaperForget", { wall: v })); break;
      case "wladd": wallDo(async () => { const k = await rpc("wallpaperAdd"); if (k) { if (wallFolder !== "all") await rpc("wallpaperEdit", { wall: k, folder: wallFolder }); await rpc("wallpaperUse", { wall: k }); } }); break;
      case "wlcopy": navigator.clipboard.writeText(v).then(() => toast("Copied " + v, "Colour from your wallpaper"), () => toast("Couldn't copy " + v)); break;
      case "ambient": state.settings.ambient = !state.settings.ambient; save(); render(true); break;
      case "autohide": state.settings.autoHideTop = !state.settings.autoHideTop; save(); t.classList.toggle("on", state.settings.autoHideTop); break;
      case "trailertoggle": activePlayer?.toggle(); setTimeout(pollMusic, 300); break;
      case "dealsort": dealSort = v; render(true); break;
      case "dealmax": dealMax = v; render(true); break;
      case "clearcache": await rpc("clearCache"); items.clear(); featuredCache = null; wikiGames.clear(); xboxCache.clear(); toast("Store data refreshed", "", "", "refresh"); break;
      case "close": closeModal(); break;
    }
  });
  document.addEventListener("change", e => {
    const t = e.target;
    if (t.dataset.act === "start") { state.settings.start = t.value; save(); }
    if (t.dataset.act === "libsort") { state.settings.libSort = t.value; save(); render(true); }
    if (t.dataset.act === "seasonpreview") { state.settings.seasonPreview = t.value; save(); applySeason(); }
    if (t.dataset.act === "wall") { state.settings.wall = t.value; save(); applySettings(); }
    if (t.dataset.act === "island") { state.settings.island = t.value; save(); drawIsland(); if (t.value === "auto") { pollMusic(); pollDownloads(); } }
    if (t.id === "discordId") {
      const id = t.value.replace(/\D/g, "");
      t.value = id;
      // Application IDs are 17-20 digits; anything else (a public key, a user ID typo...) would be rejected by Discord.
      if (id && (id.length < 17 || id.length > 20)) { toast("That isn't an application ID", "They're 17 to 20 digits. Copy “Application ID” from the General Information page.", "", "bolt"); return; }
      state.settings.discordId = id;
      save();
      if (id) testDiscord(); else toast("Discord application ID removed", "", "", "check");
    }
    if (t.dataset.act === "region") { state.settings.region = t.value; items.clear(); featuredCache = null; save(); }
  });
  let typeTimer = 0;
  document.addEventListener("input", e => {
    const t = e.target;
    if (t.id === "storeSearch") {
      clearTimeout(typeTimer);
      typeTimer = setTimeout(() => {
        query = t.value.trim();
        if (query.length >= 2) { if (page === "search") { pageArg = query; render(true); } else go("search", query); }
        else if (!query && page === "search") goBack();
      }, 350);
    }
    if (t.id === "libSearch") {
      libFilter = t.value;
      clearTimeout(typeTimer);
      typeTimer = setTimeout(() => render(true).then(() => { const s = $("#libSearch"); if (s) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); } }), 200);
    }
    if (t.id === "appSearch") { appQuery = t.value; PAGES.apps.list?.(); }
    if (t.id === "allSearch") { allQuery = t.value; allShown = 60; PAGES.consoles.drawAll?.(); }
  });

  function applySettings() {
    applyWall();
    if (!state.settings.island) state.settings.island = state.settings.stats === false ? "off" : "auto";
    document.body.dataset.wall = state.settings.wall || "ambient";
    drawIsland();
  }
  for (const el of [$("#drag1"), $("#drag2")]) {
    el.addEventListener("mousedown", e => { if (e.button === 0 && e.detail === 1) host?.postMessage("drag"); });
    el.addEventListener("dblclick", () => host?.postMessage("maximise"));
  }
  $$("[data-win]").forEach(b => b.addEventListener("click", () => host?.postMessage(b.dataset.win)));

  // ------------------------------------------------------------------ keyboard and controller

  let focusIndex = -1;
  const targets = () => $$(!$("#modal").hidden ? "#modal button" : "#page [data-nav], #page .btn, #page .genre, #page .app-row .txt").filter(el => el.offsetParent);
  function move(dx, dy) {
    document.body.classList.add("pad");
    const list = targets();
    if (!list.length) return;
    const cur = list[focusIndex]?.isConnected ? list[focusIndex] : null;
    if (!cur) { focusIndex = 0; mark(list[0]); return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = -1, score = Infinity;
    list.forEach((el, i) => {
      if (el === cur) return;
      const b = el.getBoundingClientRect(), x = b.left + b.width / 2 - ax, y = b.top + b.height / 2 - ay;
      if (dx && (Math.sign(x) !== dx || Math.abs(x) < 4)) return;
      if (dy && (Math.sign(y) !== dy || Math.abs(y) < 4)) return;
      const sc = dx ? Math.abs(x) + Math.abs(y) * 3 : Math.abs(y) + Math.abs(x) * 3;
      if (sc < score) { score = sc; best = i; }
    });
    if (best >= 0) { focusIndex = best; mark(list[best]); }
  }
  function mark(el) { $$(".focus").forEach(x => x.classList.remove("focus")); el.classList.add("focus"); el.focus({ preventScroll: true }); el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" }); }
  const activate = () => targets()[focusIndex]?.click();
  document.addEventListener("keydown", e => {
    const typing = /INPUT|SELECT/.test(document.activeElement?.tagName);
    if (e.ctrlKey && e.key.toLowerCase() === "k") { e.preventDefault(); palette(); return; }
    if (!typing && e.key === "?") { keysSheet(); return; }
    if (!typing && activePlayer?.box.isConnected && $("#modal").hidden) {
      const k = e.key.toLowerCase();
      if (k === " ") { e.preventDefault(); activePlayer.toggle(); return; }
      if (k === "m") { activePlayer.mute(); return; }
      if (k === "f") { activePlayer.full(); return; }
    }
    if (e.ctrlKey && e.key.toLowerCase() === "f") { e.preventDefault(); if (page !== "store" && page !== "search") go("store"); setTimeout(() => $("#storeSearch")?.focus(), 60); return; }
    if (e.key === "F11") { e.preventDefault(); host?.postMessage("fullscreen"); return; }
    if (e.key === "Escape" && document.body.classList.contains("fs") && !typing && $("#modal").hidden && !document.fullscreenElement) { host?.postMessage("fullscreen-off"); return; }
    if (e.key === "Escape") { if (typing) document.activeElement.blur(); else goBack(); return; }
    if (e.altKey && e.key === "ArrowLeft") { goBack(); return; }
    if (typing) return;
    const k = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (k) { e.preventDefault(); move(...k); }
    if (e.key === "Enter" && focusIndex >= 0) { e.preventDefault(); activate(); }
  });
  document.addEventListener("mousemove", () => { if (document.body.classList.contains("pad")) { document.body.classList.remove("pad"); $$(".focus").forEach(x => x.classList.remove("focus")); } });
  document.addEventListener("mouseup", e => { if (e.button === 3) goBack(); });
  const padWas = {};
  let stickAt = 0;
  (function poll() {
    for (const pad of navigator.getGamepads?.() || []) {
      if (!pad) continue;
      const edge = i => { const p = pad.buttons[i]?.pressed, w = padWas[pad.index + ":" + i]; padWas[pad.index + ":" + i] = p; return p && !w; };
      if (edge(12)) move(0, -1); if (edge(13)) move(0, 1); if (edge(14)) move(-1, 0); if (edge(15)) move(1, 0);
      if (edge(0)) activate(); if (edge(1)) goBack();
      if (edge(4) || edge(5)) { const order = TABS.map(t => t[0]); const i = order.indexOf(tabOf(page)); go(order[((i < 0 ? 0 : i) + (pad.buttons[5]?.pressed ? 1 : -1) + order.length) % order.length]); }
      const [x, y] = pad.axes;
      if ((Math.abs(x) > .6 || Math.abs(y) > .6) && now() - stickAt > 220) { stickAt = now(); Math.abs(x) > Math.abs(y) ? move(Math.sign(x), 0) : move(0, Math.sign(y)); }
    }
    requestAnimationFrame(poll);
  })();

  // ------------------------------------------------------------------ updates
  let updInfo = null;
  function showUpdate(d) {
    const fresh = d.ready && updInfo?.ready !== d.ready;
    updInfo = d;
    $("#updBtn").hidden = !d.ready;
    if (fresh) toast("Rook " + d.ready + " is ready", "It takes over next time you open it", "logo.png");
    const el = $("#updText"); if (el) { el.textContent = updText(); $("#updGo").outerHTML = updGo(); }
  }
  const updText = () => {
    const d = updInfo; if (!d) return "";
    if (d.ready) return "Version " + d.ready + " is ready";
    if (!d.installed) return "This copy isn't installed, so it doesn't update itself";
    if (!d.enabled) return "Updates aren't set up in this build";
    const [what, ...rest] = d.state.split(" ");
    return { checking: "Checking...", downloading: "Downloading " + rest[0] + "%", latest: "You have the latest version", error: rest.join(" ") }[what] || (state.settings.autoUpdate === false ? "Automatic updates are off" : "Updates itself in the background");
  };
  const updGo = () => updInfo?.ready ? '<button class="btn small accent" id="updGo" data-act="updrestart">Restart</button>' : `<button class="btn small glass" id="updGo" data-act="updcheck" ${updInfo?.enabled ? "" : "disabled"}>Check now</button>`;
  rpc("updateInfo").then(d => { showUpdate(d); const look = () => { if (state.settings.autoUpdate !== false && updInfo?.enabled && !updInfo.ready) rpc("updateCheck").then(showUpdate).catch(() => { }); }; setTimeout(look, 15000); setInterval(look, 4 * 3600000); }).catch(() => { });

  // ------------------------------------------------------------------ start

  applySettings();
  loadLibrary();
  pollMusic();
  pollDownloads();
  pollPresence();
  document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "conSearch") { const q = e.target.value.trim(); if (q.length >= 2) go("search", q); } });
  // While the first page shows, fetch the store's lists in the background so the other tabs open instantly.
  setTimeout(async () => {
    try {
      const f = await featured();
      const chart = getJson("https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/", 6 * 3600);
      const fresh = searchList({ filter: "popularnew" }, 70);
      const ids = [...(f.top_sellers?.items || []), ...(f.specials?.items || [])].map(x => x.id).concat(((await chart).response?.ranks || []).slice(0, 30).map(r => r.appid), await fresh);
      const list = await getItems(ids);
      warm(list.map(coverUrl));
      // Every console tab, one after another, so they open instantly later.
      for (const p of PLATFORMS) {
        try { const g = p.gamepass ? await gamePass() : await consoleList(p); warm(g.slice(0, 24).map(x => x.cover)); } catch { }
        await new Promise(r => setTimeout(r, 400));
      }
    } catch { }
  }, 1500);
  setTimeout(saleAlerts, 8000);
  applySeason();
  addEventListener("seasontest", () => { applySeason(); if (page === "home") render(true); });
  initAccount();
  // Wallpaper took the Deals tab's place.
  if (state.settings.start === "deals") { state.settings.start = "home"; save(); }
  go(state.settings.start || "home", null, false);
  if (state.settings.wallTheme) checkWall().then(() => { applyWall(); if ($("#glowImg").hidden) setGlow(""); });
  setTimeout(tabs, 300);

  return { seedSnow: () => Winter.seed(), seasonNow: () => seasonNow()?.name || null, go, openApp: id => go("app", id), search: q => { query = q; go("search", q); }, genre: n => { genreOn = n; render(); }, platform: p => { platform = p; go("consoles"); }, appInfo: n => go("appinfo", n), state, testAdd: (folder, exes, name) => startAdd(folder, exes, name), testIsland: () => ({ music, downloads, island: $("#stats").className }) };
})();
