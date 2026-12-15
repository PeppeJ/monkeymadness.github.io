/* Raid Consumables for WoW Forever.
 * Reads the guild's Google Sheet (tabs "Guild List" and "Guild Items"), falls back to data/snapshot.json,
 * and renders one page per role with Minimum / Recommended / Extra tiers.
 * Checkbox state lives in this browser only (localStorage).
 */
(() => {
  "use strict";

  // ------------------------------------------------------------------ settings
  const CONFIG = {
    guild: "Monkey Madness",                // shown above the title; set to "" to hide
    sheetId: "1hnTiqvFfyibjPcZAKCAZOb4QpB_LOfpgzJ2drLHuQkY",
    listTab: "Guild List",
    itemsTab: "Guild Items",
    snapshotUrl: "data/snapshot.json",
    essentials: "Role essentials",          // section name shared by everyone in a role
    raidWideRole: "Raid-wide",              // role whose sections appear at the bottom of every page
    tiers: ["Minimum", "Recommended", "Extra"],
    tierHints: {
      Minimum: "Bring these every raid",
      Recommended: "Bring these if you can",
      Extra: "Nice to have, or for specific fights",
    },
    defaultStack: 20,
    // Auction house prices: Umbral Market, WoW Forever, EU, PvE realm type ("B"), Alliance.
    prices: {
      enabled: true,
      region: "eu",
      set: "B",            // realm type: see https://umbralmarket.com/api/forever/v1/houses?region=eu
      faction: "alliance",
      label: "Alliance AH, EU PvE",
      cacheMinutes: 60,
    },
    wowhead: (id) => `https://www.wowhead.com/forever/item=${id}`,
    ah: (id) => `https://umbralmarket.com/forever/item/${id}`,
    icon: (name) => `https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`,
    roleIcons: [
      [/tank/i, "ability_warrior_defensivestance"],
      [/heal/i, "spell_holy_flashheal"],
      [/melee/i, "ability_dualwield"],
      [/caster/i, "spell_fire_flamebolt"],
      [/ranged|hunter/i, "ability_marksmanship"],
      [/raid|everyone/i, "spell_holy_prayerofhealing"],
    ],
    classColors: [
      [/warrior/i, "#C69B6D"], [/paladin/i, "#F48CBA"], [/hunter/i, "#AAD372"], [/rogue/i, "#FFF468"],
      [/priest/i, "#E8E8E8"], [/shaman/i, "#0070DD"], [/mage/i, "#3FC7EB"], [/warlock/i, "#8788EE"],
      [/druid/i, "#FF7C0A"],
    ],
    storageKey: "raid-consumables:checked:v1",
    priceKey: "raid-consumables:prices:v1",
  };

  // ------------------------------------------------------------------ helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const slug = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const toInt = (v) => { const n = parseInt(String(v ?? "").replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : null; };
  const classColor = (name) => (CONFIG.classColors.find(([re]) => re.test(name)) || [])[1] || "";
  const roleIcon = (name) => CONFIG.icon((CONFIG.roleIcons.find(([re]) => re.test(name)) || [, "inv_misc_questionmark"])[1]);
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode etc. */ } },
  };

  function parseCsv(text) {
    const rows = []; let row = [], field = "", q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field !== "" || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  function toObjects(rows) {
    if (!rows || rows.length < 2) return [];
    const head = rows[0].map(norm);
    return rows.slice(1)
      .map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])))
      .filter((o) => Object.values(o).some(Boolean));
  }

  // ------------------------------------------------------------------ data
  async function fetchTab(tab, range) {
    const url = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/gviz/tq?tqx=out:csv&headers=1`
      + `&sheet=${encodeURIComponent(tab)}&range=${range}&_=${Date.now()}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      if (/^\s*</.test(text)) throw new Error("sheet is not shared publicly");
      return parseCsv(text);
    } finally { clearTimeout(timer); }
  }

  async function loadData() {
    try {
      const [list, items] = await Promise.all([fetchTab(CONFIG.listTab, "A:F"), fetchTab(CONFIG.itemsTab, "A:D")]);
      const ok = (rows, col) => rows.length > 1 && rows[0].map(norm).includes(col);
      if (!ok(list, "role") || !ok(items, "item id")) throw new Error("unexpected columns");
      return { list, items, source: "live" };
    } catch (err) {
      console.info("Using the saved snapshot (Google Sheet not reachable):", err.message);
      const snap = await (await fetch(CONFIG.snapshotUrl, { cache: "no-cache" })).json();
      return { list: snap.list, items: snap.items, source: "snapshot", generated: snap.generated };
    }
  }

  function resolveQty(raw, alts) {
    const s = String(raw ?? "").trim();
    const m = s.match(/^(\d+)?\s*(?:x\s*)?stacks?$/i);
    if (m) {
      const n = m[1] ? +m[1] : 1;
      const stack = alts.map((a) => a.stack).find(Boolean) || CONFIG.defaultStack;
      return { n: n * stack, label: n === 1 ? "1 stack" : `${n} stacks` };
    }
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? { n, label: "" } : null;
  }

  function buildModel(listRows, itemRows) {
    const items = new Map();
    for (const o of toObjects(itemRows)) {
      if (!o.item) continue;
      items.set(norm(o.item), {
        name: o.item,
        id: toInt(o["item id"]),
        icon: (o.icon || "").replace(/^.*\//, "").replace(/\.(jpg|png)$/i, ""),
        stack: toInt(o["max stack"]),
      });
    }

    const roles = []; const byRole = new Map(); let raid = null;
    const getRole = (name) => {
      const k = norm(name);
      if (!byRole.has(k)) {
        const r = { name: name.trim(), slug: slug(name), intro: "", sections: [], bySec: new Map(), raidWide: k === norm(CONFIG.raidWideRole) };
        byRole.set(k, r);
        if (r.raidWide) raid = r; else roles.push(r);
      }
      return byRole.get(k);
    };
    const getSection = (r, name) => {
      const k = norm(name);
      if (!r.bySec.has(k)) {
        const s = { name: name.trim(), slug: slug(name), essentials: k === norm(CONFIG.essentials), desc: "", role: r,
          tiers: Object.fromEntries(CONFIG.tiers.map((t) => [t, []])) };
        r.bySec.set(k, s); r.sections.push(s);
      }
      return r.bySec.get(k);
    };

    for (const o of toObjects(listRows)) {
      if (!o.role) continue;
      const r = getRole(o.role);
      if (!o.item) {
        if (!o.section) { if (o.note) r.intro = o.note; }
        else { const s = getSection(r, o.section); if (o.note && !o.tier) s.desc = o.note; }
        continue;
      }
      const s = getSection(r, o.section || CONFIG.essentials);
      const t = norm(o.tier);
      const tier = CONFIG.tiers.find((x) => norm(x) === t) || CONFIG.tiers.find((x) => t && norm(x).startsWith(t)) || CONFIG.tiers[1];
      const alts = o.item.split(/\s+or\s+/i).map((n) => n.trim()).filter(Boolean)
        .map((n) => items.get(norm(n)) || { name: n, id: null, icon: "", stack: null, missing: true });
      s.tiers[tier].push({ alts, qty: resolveQty(o.qty, alts), note: o.note, key: `${r.slug}/${s.slug}/${slug(o.item)}` });
    }
    for (const r of [...roles, raid].filter(Boolean)) r.sections.sort((a, b) => b.essentials - a.essentials);
    return { roles, raid, items };
  }

  // ------------------------------------------------------------------ prices (Umbral Market)
  const prices = { map: new Map(), ready: false };

  function formatMoney(copper) {
    if (!Number.isFinite(copper)) return "";
    const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = Math.round(copper % 100);
    if (g >= 100) return `${g.toLocaleString("en-US")}g`;
    if (g) return s ? `${g}g ${s}s` : `${g}g`;
    if (s) return c ? `${s}s ${c}c` : `${s}s`;
    return `${c}c`;
  }

  async function loadPrices(ids) {
    const P = CONFIG.prices;
    if (!P.enabled || !ids.length) return;
    const cacheId = `${P.region}/${P.set}/${P.faction}`;
    const cached = store.get(CONFIG.priceKey);
    if (cached && cached.id === cacheId && Date.now() - cached.at < P.cacheMinutes * 60000) {
      prices.map = new Map(cached.rows); prices.at = cached.at; prices.ready = true; return;
    }
    try {
      const url = `https://umbralmarket.com/api/forever/v1/items?region=${P.region}&set=${P.set}&faction=${P.faction}`;
      const data = await (await fetch(url)).json();
      const want = new Set(ids);
      const fields = Array.isArray(data.fields) ? data.fields : null;
      const get = (row, key) => (fields && Array.isArray(row) ? row[fields.indexOf(key)] : row[key]);
      const rows = [];
      for (const row of data.rows || []) {
        const id = +get(row, "id");
        if (!want.has(id)) continue;
        const value = +(get(row, "mkt") || get(row, "minp"));
        if (value > 0) rows.push([id, { value, min: +get(row, "minp") || null, qty: +get(row, "qty") || 0 }]);
      }
      prices.map = new Map(rows); prices.at = Date.now(); prices.ready = true;
      store.set(CONFIG.priceKey, { id: cacheId, at: prices.at, rows });
    } catch (err) {
      console.info("Auction house prices unavailable:", err.message);
      if (cached && cached.id === cacheId) { prices.map = new Map(cached.rows); prices.at = cached.at; prices.ready = true; }
    }
  }

  function paintPrices() {
    if (!prices.ready) return;
    for (const el of $$("[data-price-id]")) {
      const p = prices.map.get(+el.dataset.priceId);
      el.textContent = p ? formatMoney(p.value) : "AH";
      el.classList.toggle("has-price", !!p);
      el.title = p
        ? `${CONFIG.prices.label}: about ${formatMoney(p.value)} each${p.qty ? `, ${p.qty} listed` : ""}. Opens the live price page.`
        : `No ${CONFIG.prices.label} listing right now. Opens the price page.`;
    }
    for (const el of $$("[data-price-total]")) {
      const [id, n] = el.dataset.priceTotal.split("x").map(Number);
      const p = prices.map.get(id);
      el.textContent = p && n > 1 ? `≈ ${formatMoney(p.value * n)}` : "";
    }
    for (const el of $$("[data-price-stamp]")) {
      el.textContent = prices.at ? `updated ${new Date(prices.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
    }
  }

  // ------------------------------------------------------------------ state
  const state = { model: null, source: "", generated: "", checked: new Set(store.get(CONFIG.storageKey) || []), open: new Set() };
  const saveChecked = () => store.set(CONFIG.storageKey, [...state.checked]);

  // ------------------------------------------------------------------ rendering
  const route = () => {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    return { role: parts[0] || "", sec: parts[1] || "" };
  };

  function itemHtml(it) {
    const first = it.alts[0];
    const checked = state.checked.has(it.key);
    const iconSrc = CONFIG.icon(first.icon || "inv_misc_questionmark");
    const img = `<img src="${esc(iconSrc)}" alt="" loading="lazy" width="38" height="38" onerror="this.onerror=null;this.src='${esc(CONFIG.icon("inv_misc_questionmark"))}'">`;
    const icon = first.id
      ? `<a class="icon" href="${CONFIG.wowhead(first.id)}" target="_blank" rel="noopener" tabindex="-1">${img}</a>`
      : `<span class="icon">${img}</span>`;
    const names = it.alts.map((a) => {
      const name = a.id
        ? `<a class="wh" href="${CONFIG.wowhead(a.id)}" target="_blank" rel="noopener">${esc(a.name)}</a>`
        : `<span class="missing" title="Add this item to the Guild Items tab">${esc(a.name)}</span>`;
      const ah = a.id
        ? `<a class="ah" href="${CONFIG.ah(a.id)}" target="_blank" rel="noopener" data-price-id="${a.id}" title="Live auction house price">AH</a>`
        : "";
      return `<span class="alt">${name}${ah}</span>`;
    }).join('<span class="or">or</span>');
    const total = it.qty && first.id ? `<small class="total" data-price-total="${first.id}x${it.qty.n}"></small>` : "";
    const qty = it.qty
      ? `<div class="qty" title="Keep this many in your bags"><b>×${it.qty.n}</b>${it.qty.label ? `<small>${esc(it.qty.label)}</small>` : ""}${total}</div>`
      : '<div class="qty"></div>';
    const label = it.alts.map((a) => a.name).join(" or ");
    return `<li class="item${checked ? " checked" : ""}" data-key="${esc(it.key)}">
      <input type="checkbox"${checked ? " checked" : ""} aria-label="Packed: ${esc(label)}">
      ${icon}
      <div class="body"><div class="names">${names}</div>${it.note ? `<div class="note">${esc(it.note)}</div>` : ""}</div>
      ${qty}
    </li>`;
  }

  function sectionHtml(s, { kicker = "", id }) {
    const c = classColor(s.name);
    const tiers = CONFIG.tiers.filter((t) => s.tiers[t].length).map((t) => `
      <div class="tier tier-${slug(t)}">
        <h3><span class="badge">${esc(t)}</span><span class="hint">${esc(CONFIG.tierHints[t] || "")}</span></h3>
        <ul class="items">${s.tiers[t].map(itemHtml).join("")}</ul>
      </div>`).join("");
    const title = s.essentials ? `${CONFIG.essentials}` : s.name;
    return `<section class="section" id="${id}" data-section ${c ? `style="--c:${c}"` : ""}>
      ${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ""}
      <div class="section-head"><h2>${esc(title)}</h2><span class="count" data-count></span></div>
      ${s.desc ? `<p class="desc">${esc(s.desc)}</p>` : ""}
      ${tiers || (s.desc ? "" : '<p class="empty">Nothing listed yet.</p>')}
    </section>`;
  }

  function renderSidebar(active) {
    const { roles } = state.model;
    const filter = norm($("[data-filter]").value);
    let html = `<a class="node${!active.role ? " active" : ""}" href="#/">Overview</a><div class="tree-label">Roles</div>`;
    for (const r of roles) {
      const specs = r.sections.filter((s) => !s.essentials);
      const isActive = active.role === r.slug;
      const open = isActive || state.open.has(r.slug) || !!filter;
      const roleMatch = !filter || norm(r.name).includes(filter);
      const specHits = specs.filter((s) => !filter || roleMatch || norm(s.name).includes(filter));
      if (filter && !roleMatch && !specHits.length) continue;
      html += `<div class="group${open ? " open" : ""}" data-group="${r.slug}">
        <div class="role-row">
          <button class="twisty" type="button" aria-label="Show ${esc(r.name)} specs" aria-expanded="${open}" data-twisty="${r.slug}">
            <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M6 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <a class="node${isActive && !active.sec ? " active" : ""}" href="#/${r.slug}">
            <img class="role-ico" src="${esc(roleIcon(r.name))}" alt="">${esc(r.name)}
          </a>
        </div>
        <div class="children">${specHits.map((s) => `<a class="node${isActive && active.sec === s.slug ? " active" : ""}" href="#/${r.slug}/${s.slug}">
            <span class="dot" style="--c:${classColor(s.name) || "var(--text-3)"}"></span>${esc(s.name)}</a>`).join("")}</div>
      </div>`;
    }
    $("[data-tree]").innerHTML = html;
  }

  function renderHome() {
    const { roles } = state.model;
    document.title = "Raid Consumables · WoW Forever";
    const cards = roles.map((r) => {
      const specs = r.sections.filter((s) => !s.essentials);
      return `<a class="card" href="#/${r.slug}">
        <div class="card-head"><img src="${esc(roleIcon(r.name))}" alt="">${esc(r.name)}</div>
        <ul>${specs.map((s) => `<li><span class="dot" style="--c:${classColor(s.name) || "var(--text-3)"}"></span>${esc(s.name)}</li>`).join("")}</ul>
      </a>`;
    }).join("");
    $("[data-content]").innerHTML = `
      <div class="crumbs"><span>Raid Consumables</span></div>
      <h1>What to bring to raid</h1>
      <p class="lede">Pick your role. Each page starts with what everyone in that role brings, then a section for each class or spec, then raid-wide items.</p>
      <div class="cards">${cards}</div>
      <div class="howto">
        <h2>How it works</h2>
        <div class="legend">
          ${CONFIG.tiers.map((t) => `<div><span class="tier-${slug(t)}"><span class="badge">${esc(t)}</span></span>${esc(
            t === "Minimum" ? "A flask, two elixirs, food and a weapon oil or stone. Turn up with these every raid."
            : t === "Recommended" ? "The next step up: potions, runes, extra buffs."
            : "Situational or optional: resistance potions, explosives, backups.")}</div>`).join("")}
        </div>
        <ul>
          <li>Tick items as you pack them. Ticks are saved in this browser only, so nobody else sees them.</li>
          <li><b>Reset checkboxes</b> in the top bar clears every tick before the next raid.</li>
          <li>Hover an item for its in-game tooltip. Click the name to open it on Wowhead.</li>
          <li>The <b>AH</b> button shows the current ${esc(CONFIG.prices.label)} price and opens the item's live price page.</li>
          <li>Quantities are what to keep in your bags. "1 stack" means one full stack of that item.</li>
        </ul>
      </div>`;
    $("[data-toc]").innerHTML = "";
  }

  function renderRole(r, secSlug) {
    const { raid } = state.model;
    const focus = r.sections.find((s) => s.slug === secSlug && !s.essentials) || null;
    const specs = r.sections.filter((s) => !s.essentials);
    const essentials = r.sections.find((s) => s.essentials);
    const shown = [essentials, ...(focus ? [focus] : specs)].filter(Boolean);
    const raidSecs = raid ? raid.sections : [];
    document.title = `${focus ? focus.name + " · " : ""}${r.name} · Raid Consumables`;

    const chips = specs.length ? `<div class="chips" role="navigation" aria-label="Show one spec">
        <a class="chip${!focus ? " active" : ""}" href="#/${r.slug}">All specs</a>
        ${specs.map((s) => `<a class="chip${focus === s ? " active" : ""}" href="#/${r.slug}/${s.slug}"><span class="dot" style="--c:${classColor(s.name) || "var(--text-3)"}"></span>${esc(s.name)}</a>`).join("")}
      </div>
      <p class="focus-note">${focus ? `Showing ${esc(focus.name)} only, with the role essentials and raid-wide items.` : "Pick your spec to hide the others."}</p>` : "";

    const priceNote = CONFIG.prices.enabled
      ? `<span class="price-note">Prices: ${esc(CONFIG.prices.label)} <span data-price-stamp></span> · <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a></span>`
      : "";

    $("[data-content]").innerHTML = `
      <div class="crumbs"><a href="#/">Raid Consumables</a><span class="sep">/</span>${focus ? `<a href="#/${r.slug}">${esc(r.name)}</a><span class="sep">/</span><span>${esc(focus.name)}</span>` : `<span>${esc(r.name)}</span>`}</div>
      <h1><img class="role-ico" src="${esc(roleIcon(r.name))}" alt="">${esc(focus ? focus.name : r.name)}</h1>
      ${r.intro ? `<p class="lede">${esc(r.intro)}</p>` : ""}
      <div class="progress" data-progress>
        <span>Packed <b data-p-done>0</b> of <b data-p-total>0</b></span>
        <span class="bar"><span data-p-bar></span></span>
        <span class="min-state" data-p-min></span>
      </div>
      ${priceNote ? `<p class="price-line">${priceNote}</p>` : ""}
      ${chips}
      ${shown.map((s) => sectionHtml(s, { id: `sec-${s.slug}`, kicker: s.essentials ? r.name : "" })).join("")}
      ${raidSecs.map((s) => sectionHtml(s, { id: `raid-${s.slug}`, kicker: CONFIG.raidWideRole })).join("")}`;

    const tocLinks = [
      ...shown.map((s) => [`sec-${s.slug}`, s.essentials ? CONFIG.essentials : s.name]),
    ];
    $("[data-toc]").innerHTML = `<h4>On this page</h4>
      ${tocLinks.map(([id, n]) => `<a href="#/${r.slug}${focus ? "/" + focus.slug : ""}" data-scroll="${id}">${esc(n)}</a>`).join("")}
      ${raidSecs.length ? `<div class="toc-sub">${esc(CONFIG.raidWideRole)}</div>${raidSecs.map((s) => `<a href="#/${r.slug}" data-scroll="raid-${s.slug}">${esc(s.name)}</a>`).join("")}` : ""}`;
  }

  function renderFooter() {
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/edit`;
    const source = state.source === "live"
      ? "List loaded live from the guild's Google Sheet."
      : `Showing the saved copy of the list${state.generated ? ` from ${esc(state.generated)}` : ""}. The live Google Sheet couldn't be reached.`;
    $("[data-footer]").innerHTML = `
      <p>${source} <a href="${sheetUrl}" target="_blank" rel="noopener">Officers: edit the list</a></p>
      <p>Tooltips and item data: <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>.
        Auction house prices: <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a>.
        Picks and notes adapted from Joardee and Hands' Raid Consumable Prep Sheet.</p>`;
  }

  function render() {
    const active = route();
    const r = state.model.roles.find((x) => x.slug === active.role);
    if (active.role && !r) { location.hash = "#/"; return; }
    renderSidebar(active);
    if (!r) renderHome(); else renderRole(r, active.sec);
    updateCounts();
    paintPrices();
    observeSections();
    if (window.$WowheadPower && typeof window.$WowheadPower.refreshLinks === "function") {
      try { window.$WowheadPower.refreshLinks(); } catch { /* ignore */ }
    }
    document.body.classList.remove("nav-open");
    $(".nav-toggle").setAttribute("aria-expanded", "false");
  }

  // ------------------------------------------------------------------ counts, checks
  function updateCounts() {
    for (const sec of $$("[data-section]")) {
      const all = $$(".item", sec), done = all.filter((li) => li.classList.contains("checked"));
      const el = $("[data-count]", sec);
      if (el) { el.textContent = all.length ? `${done.length} / ${all.length}` : ""; el.classList.toggle("done", all.length > 0 && done.length === all.length); }
    }
    const prog = $("[data-progress]");
    if (!prog) return;
    const all = $$(".item"), done = all.filter((li) => li.classList.contains("checked"));
    const mins = $$(".tier-minimum .item"), minDone = mins.filter((li) => li.classList.contains("checked"));
    $("[data-p-done]").textContent = done.length;
    $("[data-p-total]").textContent = all.length;
    $("[data-p-bar]").style.width = all.length ? `${(done.length / all.length) * 100}%` : "0";
    prog.classList.toggle("complete", all.length > 0 && done.length === all.length);
    const m = $("[data-p-min]");
    m.textContent = mins.length ? (minDone.length === mins.length ? "Minimum packed ✓" : `Minimum ${minDone.length} / ${mins.length}`) : "";
    m.classList.toggle("ok", mins.length > 0 && minDone.length === mins.length);
  }

  function applyChecks() {
    for (const li of $$(".item")) {
      const on = state.checked.has(li.dataset.key);
      li.classList.toggle("checked", on);
      const box = $("input", li); if (box) box.checked = on;
    }
    updateCounts();
  }

  let toastTimer;
  function toast(msg, action, onAction) {
    const el = $("[data-toast]");
    el.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action)}</button>` : ""}`;
    if (action) $("button", el).onclick = () => { onAction(); el.classList.remove("show"); };
    el.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("show"), action ? 6000 : 2500);
  }

  function resetAll() {
    if (!state.checked.size) { toast("Nothing is ticked."); return; }
    const before = new Set(state.checked);
    state.checked.clear(); saveChecked(); applyChecks();
    toast(`Cleared ${before.size} checkbox${before.size === 1 ? "" : "es"}.`, "Undo", () => { state.checked = before; saveChecked(); applyChecks(); });
  }

  // ------------------------------------------------------------------ "on this page" highlight
  let observer;
  function observeSections() {
    if (observer) observer.disconnect();
    const links = new Map($$("[data-toc] a[data-scroll]").map((a) => [a.dataset.scroll, a]));
    if (!links.size || !("IntersectionObserver" in window)) return;
    const visible = new Set();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id);
      const first = $$("[data-section]").find((s) => visible.has(s.id));
      links.forEach((a, id) => a.classList.toggle("active", first && id === first.id));
    }, { rootMargin: "-70px 0px -55% 0px" });
    $$("[data-section]").forEach((s) => observer.observe(s));
  }

  // ------------------------------------------------------------------ events
  function bindEvents() {
    window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });

    document.addEventListener("change", (e) => {
      const box = e.target.closest(".item input[type=checkbox]");
      if (!box) return;
      const li = box.closest(".item");
      if (box.checked) state.checked.add(li.dataset.key); else state.checked.delete(li.dataset.key);
      saveChecked();
      // the same item can appear twice (e.g. raid-wide), keep every copy in sync
      for (const other of $$(`.item[data-key="${CSS.escape(li.dataset.key)}"]`)) {
        other.classList.toggle("checked", box.checked); $("input", other).checked = box.checked;
      }
      updateCounts();
    });

    document.addEventListener("click", (e) => {
      const li = e.target.closest(".item");
      if (li && !e.target.closest("a, input, button")) { $("input", li).click(); return; }

      const tw = e.target.closest("[data-twisty]");
      if (tw) {
        const g = tw.closest(".group"); const open = !g.classList.contains("open");
        g.classList.toggle("open", open); tw.setAttribute("aria-expanded", open);
        open ? state.open.add(tw.dataset.twisty) : state.open.delete(tw.dataset.twisty);
        return;
      }
      const sc = e.target.closest("[data-scroll]");
      if (sc) {
        e.preventDefault();
        const target = document.getElementById(sc.dataset.scroll);
        if (target) { target.scrollIntoView({ behavior: "smooth", block: "start" }); target.classList.remove("flash"); void target.offsetWidth; target.classList.add("flash"); }
        return;
      }
      if (e.target.closest("[data-reset]")) { resetAll(); return; }
      if (e.target.closest(".nav-toggle")) {
        const open = document.body.classList.toggle("nav-open");
        $(".nav-toggle").setAttribute("aria-expanded", String(open));
        return;
      }
      if (e.target.closest("[data-scrim]")) document.body.classList.remove("nav-open");
    });

    $("[data-filter]").addEventListener("input", () => renderSidebar(route()));

    // keep ticks in sync between open tabs
    window.addEventListener("storage", (e) => {
      if (e.key === CONFIG.storageKey) { state.checked = new Set(store.get(CONFIG.storageKey) || []); applyChecks(); }
    });
  }

  // ------------------------------------------------------------------ start
  async function start() {
    $("[data-guild]").textContent = CONFIG.guild;
    bindEvents();
    try {
      const data = await loadData();
      state.model = buildModel(data.list, data.items);
      state.source = data.source; state.generated = data.generated || "";
    } catch (err) {
      console.error(err);
      $("[data-content]").innerHTML = '<p class="error">The list could not be loaded. Try reloading the page.</p>';
      return;
    }
    renderFooter();
    render();
    const ids = [...new Set([...state.model.items.values()].map((i) => i.id).filter(Boolean))];
    loadPrices(ids).then(paintPrices);
  }

  start();
})();
