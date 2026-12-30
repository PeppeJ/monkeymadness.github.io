/* Raid Consumables for WoW Forever.
 * Reads the guild's Google Sheet (tabs "Guild List" and "Guild Items"), falls back to snapshot.json,
 * and shows one spec at a time: that spec + its role's essentials + raid-wide items, in Mandatory / Recommended / Extra tiers.
 * Checkbox state and the picked spec live in this browser only (localStorage).
 */
(() => {
  "use strict";

  // ------------------------------------------------------------------ settings
  const CONFIG = {
    guild: "Monkey Madness",
    sheetId: "1hnTiqvFfyibjPcZAKCAZOb4QpB_LOfpgzJ2drLHuQkY",
    listTab: "Guild List",
    itemsTab: "Guild Items",
    snapshotUrl: "snapshot.json",
    essentials: "Role essentials",          // section shared by everyone in a role
    raidWideRole: "Raid-wide",              // sections shown at the bottom of every spec page
    engineeringSection: /engineer/i,        // raid-wide sections only shown when "I have Engineering" is ticked
    tiers: ["Mandatory", "Recommended", "Extra"],
    tierAlias: { minimum: "Mandatory" },    // older name still accepted in the sheet's Tier column
    tierHints: {
      Mandatory: "Bring these every raid",
      Recommended: "Bring these if you can",
      Extra: "Nice to have, or for specific fights",
    },
    defaultStack: 20,
    // Buffs lost when you die, for the "Rebuff per death" estimate (one of each is counted). From the "Persists
    // through death" flag on Wowhead's WoW Forever spell pages: flasks and Well Fed have it, these don't. Oils,
    // stones and staff scrolls are on the weapon, so they stay. Potions are used per fight and aren't rebuffs.
    // `one`: only one buff of that kind can be active, so only the first on the list is counted.
    lostOnDeath: [
      { re: /\belixir\b|\bfirewater$|^juju |^gift of arthas$|^dragonbreath chili$|^scroll of cat familiar$/i },
      { re: /^(r\.o\.i\.d\.s\.|ground scorpok assay|cerebral cortex compound|gizzard gum|lung juice cocktail)$/i, one: "Blasted Lands" },
      { re: /^(rumsey rum|kreeg's stout)/i, one: "alcohol" },
    ],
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
    // Spec icons, matched against the section name in the sheet (first match wins).
    specIcons: [
      [/protection.*warrior|warrior.*prot/i, "ability_warrior_defensivestance"],
      [/arms|fury/i, "ability_warrior_innerrage"],
      [/bear/i, "ability_racial_bearform"],
      [/cat|feral/i, "ability_druid_catform"],
      [/balance/i, "spell_nature_starfall"],
      [/restoration.*druid|druid.*resto/i, "spell_nature_healingtouch"],
      [/protection.*paladin|paladin.*prot/i, "spell_holy_devotionaura"],
      [/holy.*paladin/i, "spell_holy_holybolt"],
      [/retribution/i, "spell_holy_auraoflight"],
      [/shadow.*priest/i, "spell_shadow_shadowwordpain"],
      [/priest/i, "spell_holy_powerwordshield"],
      [/enhancement/i, "spell_nature_lightningshield"],
      [/elemental/i, "spell_nature_lightning"],
      [/restoration.*shaman|shaman.*resto/i, "spell_nature_magicimmunity"],
      [/survival/i, "ability_hunter_swiftstrike"],
      [/beast|marks|hunter/i, "ability_hunter_beasttaming"],
      [/rogue/i, "classicon_rogue"],
      [/mage/i, "classicon_mage"],
      [/warlock/i, "classicon_warlock"],
      [/warrior/i, "classicon_warrior"],
      [/paladin/i, "classicon_paladin"],
      [/druid/i, "classicon_druid"],
      [/shaman/i, "classicon_shaman"],
    ],
    classColors: [
      [/warrior/i, "#C69B6D"], [/paladin/i, "#F48CBA"], [/hunter/i, "#AAD372"], [/rogue/i, "#FFF468"],
      [/priest/i, "#E8E8E8"], [/shaman/i, "#0070DD"], [/mage/i, "#3FC7EB"], [/warlock/i, "#8788EE"],
      [/druid/i, "#FF7C0A"],
    ],
    keys: {
      checked: "raid-consumables:checked:v1",
      prices: "raid-consumables:prices:v2",
      spec: "raid-consumables:spec:v1",          // last picked spec ("role/spec")
      roleSpec: "raid-consumables:role-spec:v1", // last picked spec per role
      engineer: "raid-consumables:engineer:v1",
      howto: "raid-consumables:howto-open:v1",
      folded: "raid-consumables:folded:v1",
      hidePacked: "raid-consumables:hide-packed:v1",      // collapsed tiers and groups ("recommended", "recommended/everyone")
    },
  };

  // ------------------------------------------------------------------ helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const slug = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const toInt = (v) => { const n = parseInt(String(v ?? "").replace(/[^\d]/g, ""), 10); return Number.isFinite(n) ? n : null; };
  const pick = (list, name, fallback = "") => (list.find(([re]) => re.test(name)) || [, fallback])[1];
  const classColor = (name) => pick(CONFIG.classColors, name);
  const roleIcon = (name) => CONFIG.icon(pick(CONFIG.roleIcons, name, "inv_misc_questionmark"));
  const specIcon = (sec) => CONFIG.icon(pick(CONFIG.specIcons, sec.name, "") || pick(CONFIG.roleIcons, sec.role.name, "inv_misc_questionmark"));
  const QMARK = CONFIG.icon("inv_misc_questionmark");
  const imgFallback = `onerror="this.onerror=null;this.src='${QMARK}'"`;
  const store = {
    get(k, d = null) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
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
      const [list, items] = await Promise.all([fetchTab(CONFIG.listTab, "A:H"), fetchTab(CONFIG.itemsTab, "A:G")]);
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

  /**
   * Guild Items "Turn in" column: "3 Snickerfang Jowl (8391), 1 Scorpok Pincer (8393)" → [{ n, name, id }].
   * A quest that gives more than one ends in "→ 3" ("3 Winterfall E'ko (12431) → 3"): stored as list.gives.
   */
  function parseTurnIn(raw) {
    let text = String(raw || "");
    const g = text.match(/\s*(?:→|->|=)\s*(\d+)\s*$/);
    if (g) text = text.slice(0, g.index);
    const list = text.split(",").map((part) => {
      const m = part.trim().match(/^(\d+)\s*[x×]?\s+(.+?)\s*(?:\((\d+)\))?$/i);
      return m ? { n: +m[1], name: m[2], id: m[3] ? +m[3] : null } : null;
    }).filter(Boolean);
    list.gives = g ? Math.max(1, +g[1]) : 1;
    return list;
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
        get: o["how to get"] || "",                        // e.g. "Blasted Lands quest, Bloodmage Lynnore"
        getUrl: /^https?:\/\//i.test(o["get it link"] || "") ? o["get it link"] : "",
        turnIn: parseTurnIn(o["turn in"]),                 // quest items: "3 Snickerfang Jowl (8391), 2 Blasted Boar Lung (8392)"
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

    const listObjs = toObjects(listRows);
    const altCols = listRows.length ? listRows[0].map(norm).filter((h) => /^(or|alternative)\b/.test(h)) : [];
    for (const o of listObjs) {
      const names = [o.item, ...altCols.map((c) => o[c])].filter(Boolean)
        .flatMap((n) => n.split(/\s+or\s+/i)).map((n) => n.trim()).filter(Boolean);
      o.item = [...new Set(names)].join(" OR ");
    }
    for (const o of listObjs) {
      if (!o.role) continue;
      const r = getRole(o.role);
      if (!o.item) {
        if (!o.section) { if (o.note) r.intro = o.note; }
        else { const s = getSection(r, o.section); if (o.note && !o.tier) s.desc = o.note; }
        continue;
      }
      const s = getSection(r, o.section || CONFIG.essentials);
      const t = norm(CONFIG.tierAlias[norm(o.tier)] || o.tier);
      const tier = CONFIG.tiers.find((x) => norm(x) === t) || CONFIG.tiers.find((x) => t && norm(x).startsWith(t)) || CONFIG.tiers[1];
      const alts = o.item.split(/\s+or\s+/i).map((n) => n.trim()).filter(Boolean)
        .map((n) => items.get(norm(n)) || { name: n, id: null, icon: "", stack: null, missing: true });
      s.tiers[tier].push({ alts, qty: resolveQty(o.qty, alts), note: o.note, tier, key: `${r.slug}/${s.slug}/${slug(o.item)}` });
    }
    for (const r of [...roles, raid].filter(Boolean)) r.sections.sort((a, b) => b.essentials - a.essentials);
    // A role without spec sections still gets one entry to pick: the role itself.
    for (const r of roles) {
      r.specs = r.sections.filter((s) => !s.essentials);
      r.essentials = r.sections.find((s) => s.essentials) || null;
    }
    return { roles, raid, items };
  }

  // ------------------------------------------------------------------ money
  // Every coin from the largest one down, zeros included ("5g 0s 0c", "65g 8s 0c"), like the game shows it.
  function moneyHtml(copper, { short = false } = {}) {
    if (!Number.isFinite(copper) || copper <= 0) return "";
    copper = Math.round(copper);
    const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = copper % 100;
    const parts = [];
    if (g) parts.push(`<span class="coin gold">${g.toLocaleString("en-US")}</span>`);
    if (short && g >= 100) return `<span class="money">${parts.join("")}</span>`; // rounded totals in the cost estimate
    if (g || s) parts.push(`<span class="coin silver">${s}</span>`);
    if (!(short && g >= 1)) parts.push(`<span class="coin copper">${c}</span>`);
    return `<span class="money">${parts.join("")}</span>`;
  }
  const moneyText = (copper) => {
    if (!Number.isFinite(copper) || copper <= 0) return "0c";
    copper = Math.round(copper);
    const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = copper % 100;
    return g ? `${g.toLocaleString("en-US")}g ${s}s ${c}c` : s ? `${s}s ${c}c` : `${c}c`;
  };

  // ------------------------------------------------------------------ prices (Umbral Market)
  const prices = { map: new Map(), ready: false, at: 0 };

  async function loadPrices(ids) {
    const P = CONFIG.prices;
    if (!P.enabled || !ids.length) return;
    const cacheId = `${P.region}/${P.set}/${P.faction}`;
    const cached = store.get(CONFIG.keys.prices);
    const fresh = cached && cached.id === cacheId && Date.now() - cached.at < P.cacheMinutes * 60000;
    if (fresh && ids.every((id) => cached.ids?.includes(id))) {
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
        if (value > 0) rows.push([id, { value, qty: +get(row, "qty") || 0 }]);
      }
      prices.map = new Map(rows); prices.at = Date.now(); prices.ready = true;
      store.set(CONFIG.keys.prices, { id: cacheId, at: prices.at, ids, rows });
    } catch (err) {
      console.info("Auction house prices unavailable:", err.message);
      if (cached && cached.id === cacheId) { prices.map = new Map(cached.rows); prices.at = cached.at; prices.ready = true; }
    }
  }

  /** Cheapest listed alternative for an item row: { alt, value } or null. */
  /**
   * What buying one costs. Anything every vendor sells (reagents, seeds, runes) is always shown and counted at the
   * vendor price, even when a few AH listings undercut it by a copper or two; the AH price goes in the tooltip.
   */
  function buyPrice(a) {
    if (!a.id) return null;
    const ah = prices.map.get(a.id) || null;
    const vendor = craftCalc && craftCalc.trustedVendor(a.id) ? craftCalc.vendorPrice(a.id) : 0;
    if (vendor) return { value: vendor, qty: 0, vendor: true, ah: ah?.value || 0 };
    return ah;
  }

  function cheapest(it) {
    let best = null;
    for (const a of it.alts) {
      const p = buyPrice(a);
      if (p && (!best || p.value < best.value)) best = { alt: a, value: p.value, qty: p.qty };
    }
    return best;
  }

  // ------------------------------------------------------------------ crafting (shared with Craft or Buy)
  let craftCalc = null; // MMCraft.calc(recipes.json, AH price) once both have loaded
  let guild = null;     // MMGuild data: who in the guild knows which recipe
  const HAMMER = '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M6.1 1.3 9.3 4.5l-1.1 1.1 1.4 1.4-1.1 1.1-1.4-1.4-5 5a.9.9 0 0 1-1.3-1.3l5-5L4.4 4l1.1-1.1-.6-.6zM9 8.4l5.6 5.6a.9.9 0 0 1-1.3 1.3L7.7 9.7z"/></svg>';

  const AH_ICON = "inv_misc_coin_02";      // auction house
  const CRAFT_ICON = "trade_engineering";  // crafting: the same gear as the Professions card on Home
  const SOURCE_ICON = "inv_misc_map_01";   // not on the AH: how to get it (quest, drop, vendor)
  const optionNames = (it) => it.alts.filter((a) => a.id).map((a) => a.name);

  /** Who in the guild can craft it: each crafter with Copy /w, and every option on Professions. */
  function crafterListHtml(it, craft) {
    const who = guild?.crafters.get(craft.alt.id) || [];
    const names = optionNames(it);
    if (!who.length) {
      const href = names.length > 1 ? `../crafting/?q=${encodeURIComponent(names.join(", "))}` : `../crafting/#item-${craft.alt.id}`;
      return `<span class="cr-crafters"><span class="cc-h">Guild crafters</span>
        <span class="cc-none"><span class="no-crafter" title="Nobody in the guild has shared this recipe yet">No guild crafter</span>
        <a href="${href}" title="Opens Craft or Buy">See Craft or Buy →</a></span></span>`;
    }
    const color = (c) => window.MMGuild.CLASS_COLORS[c.member?.classSlug] || "var(--line-strong)";
    return `<span class="cr-crafters"><span class="cc-h">Guild crafters</span>
      ${who.map((c) => `<span class="cc-p" style="--cc:${color(c)}"><b>${esc(c.name)}</b><small>${c.skill || ""}</small>
        <button type="button" class="cc-copy" data-copy="/w ${esc(c.name)} " title="Copy “/w ${esc(c.name)}” to whisper them in game">Copy /w</button></span>`).join("")}
      <a class="cc-all" href="../professions/?q=${encodeURIComponent(names.join(", "))}">See on Professions →</a></span>`;
  }

  /** Reagents for the amount you need, each with where it's cheapest and what it costs, then the total. */
  function reagentListHtml(craft, p, n) {
    const c = craft.craft, crafts = n / c.makes;
    const qty = (count) => { const q = count * crafts; return Number.isInteger(q) ? String(q) : `≈${Math.round(q * 10) / 10}`; };
    const lines = c.lines.map((l) => {
      const it = craftCalc.item(l.id);
      return `<span class="rg-ic">${imgIcon(it.i)}</span><span class="rg-n"><b>${qty(l.count)}×</b> ${esc(it.n)}</span>
        <span class="rg-src">${MMCraft.srcTag(l.how)}</span><span class="rg-v">${moneyHtml(Math.round(l.unit * l.count * crafts))}</span>`;
    }).join("");
    const saving = p ? (p.value - craft.value) * n : 0; // p: this option's AH price, if listed
    return `<span class="cc-h">Reagents${n > 1 ? ` for ${n}` : ""}${c.makes !== 1 ? `<small>${c.min === c.max ? c.min : `${c.min}–${c.max}`} per craft</small>` : ""}</span>
      <span class="rg-list">${lines}
        <span class="rg-tot">Total</span><span class="rg-v rg-sum">${moneyHtml(Math.round(craft.value * n))}</span></span>
      ${saving > 0 ? `<span class="rg-note">${moneyText(saving)} less than buying</span>` : ""}`;
  }

  /**
   * Green "save 12% · Name" chip after an option's AH price, shown when crafting that option is cheaper than
   * buying it (or it has no listing). Hover (mouse) or tap (touch) opens the reagents and the guild crafters.
   */
  function craftChipHtml(it, o, n, win) {
    const { a, p, craft } = o;
    const who = guild?.crafters.get(a.id) || [];
    const pct = p ? Math.max(1, Math.round((1 - craft.value / p.value) * 100)) : 0;
    const whoTxt = who.length === 1 ? who[0].name : who.length ? `${who.length} crafters` : "";
    const aria = `Crafting ${a.name} costs ${moneyText(craft.value * n)}${p ? `, ${pct}% less than buying` : ""}. Show reagents and crafters`;
    return `<span class="crw" data-pop>
      <button type="button" class="cr-chip${win ? " win" : ""}" data-pop-btn aria-expanded="false" aria-haspopup="true" aria-label="${esc(aria)}">${win ? '<span class="cr-tick" aria-hidden="true">✓</span>' : ""}${imgIcon(CRAFT_ICON)}<span class="cr-save">${p ? `save ${pct}%` : "craft"}</span>${whoTxt ? `<span class="cr-who">· ${esc(whoTxt)}</span>` : '<span class="cr-who none">· no guild crafter</span>'}</button>
      <span class="cr-card pop-card" role="group" aria-label="Crafting ${esc(a.name)}">
        ${it.alts.length > 1 ? `<span class="cr-name">${esc(a.name)}</span>` : ""}${reagentListHtml(craft, p, n)}${crafterListHtml(it, craft)}
      </span>
    </span>`;
  }

  /**
   * A quest reward's "how to get" link (it opens the quest) with the items you turn in: hover (mouse) or tap (touch)
   * shows them with their icons and, when listed, what they cost on the auction house for the amount you need.
   */
  function turnInHtml(a, n, label) {
    const gives = a.turnIn.gives || 1;
    const runs = Math.max(1, Math.ceil(n / gives)); // how many turn-ins for the amount you need
    let total = 0, priced = 0;
    const lines = a.turnIn.map((t) => {
      const known = t.id && craftCalc ? craftCalc.item(t.id) : null;
      const name = known && !/^Item \d+$/.test(known.n) ? known.n : t.name;
      const icon = known && known.i !== "inv_misc_questionmark" ? known.i : "inv_misc_questionmark";
      const count = t.n * runs;
      const p = t.id ? prices.map.get(t.id) : null;
      if (p) { total += p.value * count; priced++; }
      const nameHtml = t.id ? `<a href="${CONFIG.wowhead(t.id)}" target="_blank" rel="noopener">${esc(name)}</a>` : esc(name);
      return `<span class="rg-ic">${imgIcon(icon)}</span><span class="rg-n"><b>${count}×</b> ${nameHtml}</span>
        <span class="rg-src">${p ? MMCraft.srcTag("AH") : MMCraft.srcTag("")}</span>
        <span class="rg-v">${p ? (t.id ? `<a href="${CONFIG.ah(t.id)}" target="_blank" rel="noopener" title="${esc(`${p.qty || "Some"} listed. Opens the live price page.`)}">${moneyHtml(Math.round(p.value * count))}</a>` : "") : ""}</span>`;
    }).join("");
    const all = priced === a.turnIn.length;
    const aria = `Turn-in items for ${a.name}`;
    const head = `Turn in${runs > 1 || gives > 1 ? `<small>${runs} turn-in${runs > 1 ? "s" : ""} for ${runs * gives}, ${gives} each</small>` : ""}`;
    return `<span class="crw qw" data-pop>
      ${a.getUrl ? `<a class="pt-get" href="${esc(a.getUrl)}" target="_blank" rel="noopener" data-pop-btn aria-expanded="false" aria-haspopup="true" aria-label="${esc(`${a.get}. ${aria}`)}">${label}</a>`
        : `<button type="button" class="pt-get" data-pop-btn aria-expanded="false" aria-haspopup="true">${label}</button>`}
      <span class="cr-card qw-card pop-card" role="group" aria-label="${esc(aria)}">
        <span class="cc-h">${head}</span>
        <span class="rg-list">${lines}
          ${priced ? `<span class="rg-tot">${all ? "Total" : "Listed items"}</span><span class="rg-v rg-sum">${moneyHtml(Math.round(total))}</span>` : ""}</span>
        ${a.getUrl ? `<a class="cc-all" href="${esc(a.getUrl)}" target="_blank" rel="noopener">See the quest on Wowhead →</a>` : ""}
      </span>
    </span>`;
  }

  /**
   * Price table: one line per option, level with its name: icon (coins, or the option's own icon for either/or
   * items) | AH amount | craft chip. The cheapest way across all of it is marked: a green highlighted amount when
   * that's buying, a ✓ inside the chip when it's crafting. Craft costs that don't beat buying stay on Craft or Buy.
   */
  function priceTableHtml(it, n) {
    const multi = it.alts.length > 1;
    const label = CONFIG.prices.label;
    const opts = it.alts.map((a) => {
      if (!a.id) return { a, p: null, craft: null };
      const p = buyPrice(a);
      const c = craftCalc ? craftCalc.compare(a.id) : null;
      const craft = c?.craft?.complete ? { alt: a, value: c.craft.perItem, craft: c.craft } : null;
      return { a, p, craft, chip: !!craft && (!p || craft.value < p.value) };
    });
    if (!opts.some((o) => o.a.id || o.a.get)) return '<span class="no-price">no price</span>';
    // Not bought or crafted (or no listing right now): say how to get it, when the Guild Items tab knows.
    const getLine = (a) => {
      const label = `${esc(a.get)}${a.getUrl ? ' <span aria-hidden="true">↗</span>' : ""}`;
      const title = esc(`${a.id ? `No ${CONFIG.prices.label} listing right now. ` : ""}How to get ${a.name}: ${a.get}.`);
      const icon = `<span class="pt-k" title="How to get it">${imgIcon(multi ? a.icon : SOURCE_ICON)}</span>`;
      if (a.turnIn?.length) return `${icon}${turnInHtml(a, n, label)}`;
      return `${icon}
        ${a.getUrl ? `<a class="pt-get" href="${esc(a.getUrl)}" target="_blank" rel="noopener" title="${title}">${label}</a>` : `<span class="pt-get" title="${title}">${label}</span>`}`;
    };
    // The single cheapest way to get it, buying or crafting any of the options
    let win = null;
    for (const o of opts) {
      if (o.p && (!win || o.p.value < win.value)) win = { o, how: "ah", value: o.p.value };
      if (o.chip && (!win || o.craft.value < win.value)) win = { o, how: "craft", value: o.craft.value };
    }
    const compared = multi || opts.some((o) => o.chip); // only mark the cheapest when there was a choice
    const lines = opts.map((o) => {
      const { a, p } = o;
      if (!p && !o.chip && a.get) return getLine(a);
      if (!a.id) return '<span class="pt-k"></span><span class="pt-v empty">not listed</span><span class="pt-x"></span>';
      const ahWin = compared && win?.o === o && win.how === "ah";
      const crWin = compared && win?.o === o && win.how === "craft";
      if (p?.vendor) {
        const vTitle = `${a.name} from a vendor: ${moneyText(p.value * n)}${n > 1 ? ` for ${n} (${moneyText(p.value)} each)` : ""}.${p.ah ? ` Auction house right now: ${moneyText(p.ah * n)}.` : ""} Opens Wowhead's list of vendors.`;
        return `<span class="pt-k" title="${esc(multi ? `${a.name} from a vendor` : "Vendor")}">${imgIcon(multi ? a.icon : AH_ICON)}</span>
          <a class="pt-v${ahWin ? " win" : ""}" href="${CONFIG.wowhead(a.id)}#sold-by" target="_blank" rel="noopener" title="${esc(vTitle)}">${moneyHtml(p.value * n)}</a>
          <span class="pt-x">${MMCraft.srcTag("Vendor", "Sold by vendors in every city")}${o.chip ? craftChipHtml(it, o, n, crWin) : ""}</span>`;
      }
      const ahTitle = p
        ? `${a.name} on the ${label}: about ${moneyText(p.value * n)}${n > 1 ? ` for ${n} (${moneyText(p.value)} each)` : ""}${p.qty ? `, ${p.qty} listed` : ""}. Opens the live price page.`
        : `${a.name}: no ${label} listing right now. Opens the live price page.`;
      return `<span class="pt-k" title="${esc(multi ? `${a.name} on the auction house` : "Auction house")}">${imgIcon(multi ? a.icon : AH_ICON)}</span>
        <a class="pt-v${ahWin ? " win" : ""}${p ? "" : " empty"}" href="${CONFIG.ah(a.id)}" target="_blank" rel="noopener" title="${esc(ahTitle)}">${p ? moneyHtml(p.value * n) : "no listing"}</a>
        <span class="pt-x">${o.chip ? craftChipHtml(it, o, n, crWin) : ""}</span>`;
    }).join("");
    return `<div class="ptab${multi ? " multi" : ""}">${lines}</div>`;
  }
  const imgIcon = (name) => `<img src="${esc(CONFIG.icon(name || "inv_misc_questionmark"))}" alt="" width="18" height="18" loading="lazy" ${imgFallback}>`;

  function closePops(except) {
    for (const w of $$("[data-pop].open")) if (w !== except) { w.classList.remove("open"); $("[data-pop-btn]", w).setAttribute("aria-expanded", "false"); }
  }

  // ------------------------------------------------------------------ state
  const state = {
    model: null, source: "", generated: "",
    checked: new Set(store.get(CONFIG.keys.checked, [])),
    roleSpec: store.get(CONFIG.keys.roleSpec, {}),
    engineer: !!store.get(CONFIG.keys.engineer, false),
    hidePacked: !!store.get(CONFIG.keys.hidePacked, false),
    page: null, // { role, spec, items: [...] } for the current spec page
  };
  const saveChecked = () => store.set(CONFIG.keys.checked, [...state.checked]);

  // ------------------------------------------------------------------ routing
  const route = () => {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    return { role: parts[0] || "", sec: parts[1] || "" };
  };
  const specHref = (r, s) => `#/${r.slug}/${s ? s.slug : "all"}`;
  const findSpec = (r, secSlug) => (secSlug === "all" && !r.specs.length) ? null : r.specs.find((s) => s.slug === secSlug);

  function rememberSpec(r, s) {
    state.roleSpec[r.slug] = s ? s.slug : "all";
    store.set(CONFIG.keys.roleSpec, state.roleSpec);
    store.set(CONFIG.keys.spec, `${r.slug}/${s ? s.slug : "all"}`);
  }
  /** Icon shown next to a role: the spec picked last in that role, else the role's own icon. */
  function roleIconFor(r) {
    const s = r.specs.find((x) => x.slug === state.roleSpec[r.slug]);
    return s ? specIcon(s) : roleIcon(r.name);
  }

  // ------------------------------------------------------------------ rendering: shared bits
  function itemHtml(it) {
    const first = it.alts[0];
    const checked = state.checked.has(it.key);
    const imgOf = (a, size) => `<img src="${esc(CONFIG.icon(a.icon || "inv_misc_questionmark"))}" alt="" loading="lazy" width="${size}" height="${size}" ${imgFallback}>`;
    const multi = it.alts.length > 1;
    // One icon, or for either/or items one small icon per option, each level with its name (like the price lines).
    const icon = multi
      ? `<span class="icon stack">${it.alts.map((a) => a.id
          ? `<a href="${CONFIG.wowhead(a.id)}" target="_blank" rel="noopener" tabindex="-1">${imgOf(a, 22)}</a>`
          : `<span>${imgOf(a, 22)}</span>`).join("")}</span>`
      : first.id
        ? `<a class="icon" href="${CONFIG.wowhead(first.id)}" target="_blank" rel="noopener" tabindex="-1">${imgOf(first, 40)}</a>`
        : `<span class="icon">${imgOf(first, 40)}</span>`;
    // Alternatives: one per line, every line but the last ending in an OR label.
    // Spec-specific items get a small spec icon instead of a text tag
    const src = it.from ? (it.fromIcon
      ? `<img class="src" src="${esc(it.fromIcon)}" alt="${esc(it.from)} only" title="For ${esc(it.from)}" width="16" height="16" ${imgFallback}>`
      : `<span class="src" title="For ${esc(it.from)}">${esc(it.from)}</span>`) : "";
    const names = it.alts.map((a, i) => {
      const name = a.id
        ? `<a class="wh" href="${CONFIG.wowhead(a.id)}" target="_blank" rel="noopener">${esc(a.name)}</a>`
        : a.missing ? `<span class="missing" title="Add this item to the Guild Items tab">${esc(a.name)}</span>` : `<span class="plain">${esc(a.name)}</span>`;
      // On phones a long name can wrap, so there the option's icon sits inline before its name instead of in the stack
      const ico = multi ? imgOf(a, 20).replace("<img ", '<img class="alt-ico" ') : "";
      return `<span class="alt"${a.id ? ` data-alt="${a.id}"` : ""}>${ico}${name}${multi && i === 0 ? src : ""}${i < it.alts.length - 1 ? '<span class="or">or</span>' : ""}</span>`;
    }).join("");
    const qty = it.qty
      ? `<div class="qty" title="Keep this many in your bags"><b>×${it.qty.n}</b>${it.qty.label ? `<small>${esc(it.qty.label)}</small>` : ""}</div>`
      : '<div class="qty"></div>';
    const label = it.alts.map((a) => a.name).join(" or ");
    return `<li class="item${checked ? " checked" : ""}${multi ? " opts" : ""}" data-key="${esc(it.key)}"${multi ? ` style="--opts:${it.alts.length}"` : ""}>
      <input type="checkbox"${checked ? " checked" : ""} aria-label="Packed: ${esc(label)}">
      ${icon}
      <div class="body"><div class="names${multi ? " multi" : ""}">${names}${multi ? "" : src}</div>${it.note ? `<div class="note">${esc(it.note)}</div>` : ""}</div>
      <div class="price" data-price-key="${esc(it.key)}"></div>
      ${qty}
    </li>`;
  }

  function sectionHtml(s, { kicker = "", id, title, icon, head = true }) {
    const c = classColor(s.name) || classColor(title || "");
    const tiers = CONFIG.tiers.filter((t) => s.tiers[t].length).map((t) => `
      <div class="tier tier-${slug(t)}">
        <h3><span class="tier-name">${esc(t)}</span><span class="hint">${esc(CONFIG.tierHints[t] || "")}</span><span class="tier-count" data-tier-count></span></h3>
        <ul class="items">${s.tiers[t].map(itemHtml).join("")}</ul>
      </div>`).join("");
    return `<section class="section${head ? "" : " no-head"}" id="${id}" data-section ${c ? `style="--c:${c}"` : ""}>
      ${head ? `<div class="section-head">
        ${icon ? `<img class="section-ico" src="${esc(icon)}" alt="" ${imgFallback}>` : ""}
        <div class="section-title">
          ${kicker ? `<div class="kicker">${esc(kicker)}</div>` : ""}
          <h2>${esc(title || s.name)}</h2>
        </div>
        <span class="count" data-count></span>
      </div>` : ""}
      ${s.desc ? `<p class="desc">${esc(s.desc)}</p>` : ""}
      ${tiers || (s.desc ? "" : '<p class="empty">Nothing listed yet.</p>')}
    </section>`;
  }

  // ------------------------------------------------------------------ pages
  function specButton(r, s) {
    const icon = s ? specIcon(s) : roleIcon(r.name);
    const name = s ? s.name : r.name;
    const c = s ? classColor(s.name) : "";
    return `<a class="spec-btn" href="${specHref(r, s)}" ${c ? `style="--c:${c}"` : ""}>
      <img src="${esc(icon)}" alt="" ${imgFallback}><span>${esc(name)}</span></a>`;
  }

  function renderPicker(onlyRole) {
    const { roles } = state.model;
    const last = store.get(CONFIG.keys.spec);
    let lastLink = "";
    if (last && !onlyRole) {
      const [rs, ss] = last.split("/");
      const r = roles.find((x) => x.slug === rs);
      const s = r && r.specs.find((x) => x.slug === ss);
      if (r && (s || !r.specs.length)) {
        lastLink = `<a class="continue" href="${specHref(r, s)}"><img src="${esc(s ? specIcon(s) : roleIcon(r.name))}" alt="" ${imgFallback}>
          <span><small>Continue as</small><b>${esc(s ? s.name : r.name)}</b></span><span class="arrow">→</span></a>`;
      }
    }
    const list = onlyRole ? [onlyRole] : roles;
    document.title = `${onlyRole ? onlyRole.name + " · " : ""}Raid Consumables`;
    $("[data-content]").innerHTML = `
      <div class="crumbs"><a href="../">Home</a><span class="sep">/</span>${onlyRole
        ? `<a href="#/">Raid Consumables</a><span class="sep">/</span><span>${esc(onlyRole.name)}</span>`
        : "<span>Raid Consumables</span>"}</div>
      <h1>${onlyRole ? `<img class="role-ico" src="${esc(roleIcon(onlyRole.name))}" alt="">${esc(onlyRole.name)}: pick your spec` : "Pick your spec"}</h1>
      <p class="lede">${onlyRole ? esc(onlyRole.intro || "") : "Your list is built for one spec: what everyone in your role brings, what your spec adds, and the raid-wide items. You can switch specs at any time."}</p>
      ${onlyRole ? "" : howToHtml()}
      ${lastLink}
      <div class="picker">${list.map((r) => `
        <div class="picker-role">
          <h2><img src="${esc(roleIcon(r.name))}" alt="">${esc(r.name)}</h2>
          <div class="spec-grid">${r.specs.length ? r.specs.map((s) => specButton(r, s)).join("") : specButton(r, null)}</div>
        </div>`).join("")}
      </div>
      `;
    $("[data-toc]").innerHTML = "";
    state.page = null;
  }

  function howToHtml() {
    const open = store.get(CONFIG.keys.howto, true) !== false;
    return `<details class="howto" data-howto${open ? " open" : ""}>
      <summary><h2>How it works</h2></summary>
      <div class="legend">
        ${CONFIG.tiers.map((t) => `<div><span class="tier-pill tier-${slug(t)}">${esc(t)}</span>${esc(
          t === "Mandatory" ? "Your core buffs and class reagents: flasks, elixirs, food, weapon oils or stones. Turn up with these every raid."
          : t === "Recommended" ? "The next step up: potions, runes and extra buffs."
          : "Situational or optional: resistance potions, explosives, backups.")}</div>`).join("")}
      </div>
      <ul>
        <li>Tick items as you pack them. Ticks are saved in this browser only.</li>
        <li><b>Reset checkboxes</b> in the options bar clears every tick before the next raid.</li>
        <li>Hover an item for its in-game tooltip. Click the name to open it on Wowhead.</li>
        <li>Prices are the current ${esc(CONFIG.prices.label)} market value. Click a price to open the item's live auction house page.</li>
        <li>A green <b>save %</b> chip means it’s cheaper to craft. Hover or tap it for the reagents and who in the guild can make it. A ✓ in the chip, or a green price, marks the cheapest way to get it.</li>
        <li>Reagents show the vendor price. Items with no auction house listing link to how to get them instead (quest, drop, vendor).</li>
      </ul>
    </details>`;
  }

  /**
   * The spec list: one collapsible block per tier (its header shows how many items are ticked; no "tick all" box),
   * and inside it the items grouped by audience (spec, role, raid), shown as one unified list (no labels, no rails). Only the tiers fold.
   */
  function listHtml(groups) {
    const folded = new Set(store.get(CONFIG.keys.folded, []));
    const chev = '<span class="fold-chev" aria-hidden="true"></span>';
    return CONFIG.tiers.map((t) => {
      const subs = groups.map((g) => ({ g, items: g.sec.tiers[t] })).filter((x) => x.items.length);
      if (!subs.length) return "";
      const tid = slug(t);
      return `<details class="tier tier-${tid}" id="tier-${tid}" data-fold="${tid}"${folded.has(tid) ? "" : " open"}>
        <summary><h3>${chev}<span class="tier-name">${esc(t)}</span><span class="tier-count" data-tier-count title="Ticked in this tier"><span class="sub-bar" aria-hidden="true"><i></i></span><b></b></span><span class="hint">${esc(CONFIG.tierHints[t] || "")}</span></h3></summary>
        ${subs.map(({ g, items }) => {
          return `<div class="sub sub-${g.key}" role="group" aria-label="${esc(g.label)}">
            <ul class="items">${items.map(itemHtml).join("")}</ul>
          </div>`;
        }).join("")}
      </details>`;
    }).join("");
  }

  function renderSpec(r, s) {
    const { raid, roles } = state.model;
    rememberSpec(r, s);
    const title = s ? s.name : r.name;
    const raidSecs = (raid ? raid.sections : []).filter((x) => state.engineer || !CONFIG.engineeringSection.test(x.name));
    const hasEngSection = raid && raid.sections.some((x) => CONFIG.engineeringSection.test(x.name));
    // One list, tier by tier; inside each tier the items are grouped by who they're for:
    // this spec, everyone in the role, everyone in the raid (and engineers, when ticked).
    const groups = [
      s && { key: "spec", label: s.name, icon: specIcon(s), color: classColor(s.name), sec: s },
      r.essentials && { key: "role", label: s ? `All ${r.name.toLowerCase()}` : r.name, icon: roleIcon(r.name), sec: r.essentials },
      ...raidSecs.map((x) => CONFIG.engineeringSection.test(x.name)
        ? { key: slug(x.name), label: x.name, icon: CONFIG.icon("trade_engineering"), sec: x }
        : { key: slug(x.name), label: /everyone/i.test(x.name) ? "Everyone in the raid" : x.name, icon: roleIcon(CONFIG.raidWideRole), sec: x }),
    ].filter(Boolean);
    const desc = s && s.desc && !/^nothing extra|^your class reagents/i.test(s.desc) ? s.desc : "";
    document.title = `${title} · Raid Consumables`;

    // Spec switcher: a dropdown with each spec's icon (a native <select> can't show images).
    const opt = (rr, ss) => {
      const on = rr === r && ss === s;
      return `<a class="sp-opt${on ? " on" : ""}" href="${specHref(rr, ss)}"${on ? ' aria-current="page"' : ""}>
        <img src="${esc(ss ? specIcon(ss) : roleIcon(rr.name))}" alt="" ${imgFallback}><span>${esc(ss ? ss.name : rr.name)}</span></a>`;
    };
    const switcher = `<div class="switcher">
        <span id="sp-label">Switch spec</span>
        <div class="spec-pick" data-specpick>
          <button type="button" class="sp-btn" data-sp-btn aria-haspopup="true" aria-expanded="false" aria-labelledby="sp-label sp-cur">
            <img src="${esc(s ? specIcon(s) : roleIcon(r.name))}" alt="" ${imgFallback}><span id="sp-cur">${esc(title)}</span>
            <svg class="sp-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <div class="sp-menu" data-sp-menu hidden>
            ${roles.map((rr) => `<div class="sp-group" role="group" aria-label="${esc(rr.name)}"><div class="sp-group-label">${esc(rr.name)}</div>
              ${(rr.specs.length ? rr.specs : [null]).map((ss) => opt(rr, ss)).join("")}</div>`).join("")}
          </div>
        </div>
      </div>`;
    const siblings = r.specs.length > 1 ? `<div class="chips" aria-label="Other ${esc(r.name)} specs">
        <span class="chips-label">Other ${esc(r.name.toLowerCase())}:</span>
        ${r.specs.filter((x) => x !== s).map((x) => `<a class="chip" href="${specHref(r, x)}"><img src="${esc(specIcon(x))}" alt="" ${imgFallback}>${esc(x.name)}</a>`).join("")}
      </div>` : "";

    $("[data-content]").innerHTML = `
      <div class="crumbs"><a href="../">Home</a><span class="sep">/</span><a href="#/">Raid Consumables</a><span class="sep">/</span><a href="#/${r.slug}">${esc(r.name)}</a>${s ? `<span class="sep">/</span><span>${esc(s.name)}</span>` : ""}</div>
      <div class="spec-head" ${s && classColor(s.name) ? `style="--c:${classColor(s.name)}"` : ""}>
        <img class="spec-head-ico" src="${esc(s ? specIcon(s) : roleIcon(r.name))}" alt="" ${imgFallback}>
        <div class="spec-head-text"><div class="kicker">${esc(r.name)}</div><h1>${esc(title)}</h1></div>
        ${switcher}
      </div>
      ${siblings}
      <div class="summary" data-summary></div>
      <div class="options" role="group" aria-label="Options">
        <span class="opt-label">Options</span>
        ${hasEngSection ? `<label class="toggle-chip" title="Show sappers, dynamite, target dummies and the repair bot in the list, and count them in the cost estimate"><input type="checkbox" data-engineer${state.engineer ? " checked" : ""}><span>I have Engineering</span></label>` : ""}
        <label class="toggle-chip" title="Hide items you've already ticked, so only what's left to pack shows"><input type="checkbox" data-hidepacked${state.hidePacked ? " checked" : ""}><span>Hide packed</span></label>
        <span class="opt-spacer"></span>
        <button type="button" class="opt-btn" data-foldall>Collapse all</button>
        <button type="button" class="opt-btn opt-reset" data-reset title="Untick every checkbox on every spec page">
          <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
          Reset checkboxes</button>
      </div>
      <div class="progress" data-progress>
        <div class="progress-title">Packed</div>
        ${[["mandatory", "Mandatory"], ["recommended", "Recommended"], ["total", "Total"]].map(([k, label]) => `
          <div class="p-row p-${k}" data-p="${k}">
            <span class="p-label">${label}</span>
            <span class="bar"><span data-p-bar></span></span>
            <span class="p-count"><b data-p-done>0</b> / <span data-p-total>0</span></span>
          </div>`).join("")}
      </div>
      <section class="section no-head" id="sec-your-list" data-section>
        ${desc ? `<p class="desc">${esc(desc)}</p>` : ""}
        ${listHtml(groups)}
      </section>
`;

    const items = groups.flatMap((g) => CONFIG.tiers.flatMap((t) => g.sec.tiers[t]));
    state.page = { role: r, spec: s, items };

    $("[data-toc]").innerHTML = `<h4>On this page</h4>
      <a href="#" data-scroll="summary-top">Cost summary</a>
      ${CONFIG.tiers.filter((t) => $(`#tier-${slug(t)}`)).map((t) => `<a href="#" data-scroll="tier-${slug(t)}">${esc(t)}</a>`).join("")}`;
    $("[data-summary]").id = "summary-top";
  }

  function renderFooter() {
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/edit`;
    const source = state.source === "live"
      ? "List loaded live from the guild's Google Sheet."
      : `Showing the saved copy of the list${state.generated ? ` from ${esc(state.generated)}` : ""}. The live Google Sheet couldn't be reached.`;
    $("[data-footer]").innerHTML = `
      <p>${source} <a href="${sheetUrl}" target="_blank" rel="noopener">Officers: edit the list</a></p>
      <p>Tooltips and item data: <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>.
        Prices: ${esc(CONFIG.prices.label)}, <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a>.
        Picks and notes adapted from Joardee and Hands' Raid Consumable Prep Sheet.</p>`;
  }

  function render() {
    const active = route();
    const r = state.model.roles.find((x) => x.slug === active.role);
    if (active.role && !r) { location.hash = "#/"; return; }
    if (!r) renderPicker(null);
    else if (!active.sec) renderPicker(r);
    else {
      const s = findSpec(r, active.sec);
      if (!s && r.specs.length) { location.hash = `#/${r.slug}`; return; }
      renderSpec(r, s || null);
    }
    document.body.classList.toggle("hide-packed", state.hidePacked);
    syncFoldAll();
    updateCounts();
    paintPrices();
    observeSections();
    if (window.$WowheadPower && typeof window.$WowheadPower.refreshLinks === "function") {
      try { window.$WowheadPower.refreshLinks(); } catch { /* ignore */ }
    }
  }

  // ------------------------------------------------------------------ prices, summary, counts
  function paintPrices() {
    const page = state.page;
    if (!page) return;
    const byKey = new Map(page.items.map((it) => [it.key, it]));
    for (const el of $$("[data-price-key]")) {
      const it = byKey.get(el.dataset.priceKey);
      if (!it) continue;
      if (!prices.ready) { el.innerHTML = '<span class="price-wait">…</span>'; continue; }
      const best = cheapest(it);
      const n = it.qty ? it.qty.n : 1;
      const listed = it.alts.filter((a) => a.id);
      // Mark the cheapest alternative's name (used by tooltips and screen readers).
      const row = el.closest(".item");
      for (const alt of row ? row.querySelectorAll(".alt[data-alt]") : []) {
        alt.classList.toggle("best", listed.length > 1 && !!best && best.alt.id === Number(alt.dataset.alt));
      }
      // Buy or craft? Every AH price shows; a green chip marks options that are cheaper to craft.
      el.innerHTML = priceTableHtml(it, n);
    }
    paintSummary();
  }

  /** The Mandatory and Recommended buffs you lose when you die, one of each, with what replacing them costs. */
  function rebuffs(items) {
    const seen = new Set(), out = [];
    for (const tier of ["Mandatory", "Recommended"]) {
      for (const it of items) {
        if (it.tier !== tier) continue;
        const rule = CONFIG.lostOnDeath.find((r) => r.re.test(it.alts[0].name));
        if (!rule || (rule.one && seen.has(rule.one))) continue;
        if (rule.one) seen.add(rule.one);
        out.push({ it, tier, best: cheapest(it) });
      }
    }
    return out;
  }

  function rebuffHtml(items) {
    const list = rebuffs(items);
    if (!list.length) return "";
    const sum = (tier) => list.reduce((t, b) => t + (b.tier === tier && b.best ? b.best.value : 0), 0);
    const min = sum("Mandatory"), rec = sum("Recommended");
    const amount = (label, v) => `<span class="rb-sum"><small>${label}</small><b>${v ? moneyHtml(v, { short: true }) : "–"}</b></span>`;
    const icons = list.map(({ it, best }) => {
      const a = best ? best.alt : it.alts[0];
      const title = `${a.name}: ${best ? moneyText(best.value) : "no listing right now, not included"}`;
      return `<a class="${best ? "" : "none"}" href="${CONFIG.wowhead(a.id)}" target="_blank" rel="noopener" aria-label="${esc(title)}"><img src="${esc(CONFIG.icon(a.icon || "inv_misc_questionmark"))}" alt="" title="${esc(title)}" width="22" height="22" loading="lazy" ${imgFallback}></a>`;
    }).join("");
    const none = list.filter((b) => !b.best).length;
    return `<div class="rebuff">
        <div class="rb-head"><span>Rebuff per death</span><span class="rb-icons">${icons}</span></div>
        <div class="rb-sums">${amount("Mandatory", min)}${amount("Mandatory + Recommended", min + rec)}</div>
        <p>One of each buff you lose when you die. Flasks, food, and weapon oils and stones stay on, and potions aren't counted.${none ? ` ${none} dimmed item${none === 1 ? " has" : "s have"} no listing right now and ${none === 1 ? "isn't" : "aren't"} included.` : ""}</p>
      </div>`;
  }

  function paintSummary() {
    const el = $("[data-summary]");
    const page = state.page;
    if (!el || !page) return;
    const sum = (tier, onlyUnticked) => {
      let total = 0, missing = 0;
      for (const it of page.items) {
        if (it.tier !== tier || (onlyUnticked && state.checked.has(it.key))) continue;
        const best = cheapest(it);
        if (best) total += best.value * (it.qty ? it.qty.n : 1); else if (it.alts.some((a) => a.id)) missing++;
      }
      return { total, missing };
    };
    const head = `<div class="summary-head"><h2>Cost estimate</h2><span>${esc(CONFIG.prices.label)}${prices.at ? `, updated ${new Date(prices.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""} · <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a></span></div>`;
    if (!prices.ready) { el.innerHTML = `${head}<p class="summary-wait">Loading auction house prices…</p>`; return; }
    const min = sum("Mandatory"), rec = sum("Recommended");
    const minLeft = sum("Mandatory", true), recLeft = sum("Recommended", true);
    const missing = min.missing + rec.missing;
    const cell = (label, value, cls = "") => `<div class="sum-cell ${cls}"><span>${label}</span><b>${value ? moneyHtml(value, { short: true }) : "–"}</b></div>`;
    el.innerHTML = `${head}
      <div class="sum-grid">
        ${cell('<span class="tier-pill tier-mandatory">Mandatory</span>', min.total)}
        ${cell('<span class="tier-pill tier-recommended">Recommended</span>', rec.total)}
        ${cell("Mandatory + Recommended", min.total + rec.total, "sum-total")}
        ${cell("Still to buy <small>(unticked)</small>", minLeft.total + recLeft.total, "sum-left")}
      </div>
      ${rebuffHtml(page.items)}
      <p class="sum-note">For the quantities listed, using the cheapest option where there's a choice. Extra items aren't counted${state.engineer ? "" : ", and engineering items only count if you tick I have Engineering"}.${missing ? ` ${missing} item${missing === 1 ? " has" : "s have"} no listing right now and ${missing === 1 ? "isn't" : "aren't"} included.` : ""}</p>`;
  }

  function updateCounts() {
    for (const sec of $$("[data-section]")) {
      const all = $$(".item", sec), done = all.filter((li) => li.classList.contains("checked"));
      const el = $("[data-count]", sec);
      if (el) { el.textContent = all.length ? `${done.length} / ${all.length} packed` : ""; el.classList.toggle("done", all.length > 0 && done.length === all.length); }
      for (const block of $$(".tier", sec)) {
        const ti = $$(".item", block), td = ti.filter((li) => li.classList.contains("checked"));
        const tc = $(":scope > summary [data-tier-count]", block);
        if (tc) {
          const text = `${td.length} / ${ti.length}`;
          const b = $("b", tc), bar = $(".sub-bar i", tc);
          if (b) b.textContent = text; else tc.textContent = text;
          if (bar) bar.style.width = ti.length ? `${(td.length / ti.length) * 100}%` : "0";
          tc.classList.toggle("done", ti.length > 0 && td.length === ti.length);
        }
      }
    }
    const prog = $("[data-progress]");
    if (prog) {
      const sets = {
        mandatory: $$(".tier-mandatory .item"),
        recommended: $$(".tier-recommended .item"),
        total: $$(".item"),
      };
      for (const [k, items] of Object.entries(sets)) {
        const row = $(`[data-p="${k}"]`, prog);
        if (!row) continue;
        const done = items.filter((li) => li.classList.contains("checked")).length;
        row.hidden = !items.length;
        $("[data-p-done]", row).textContent = done;
        $("[data-p-total]", row).textContent = items.length;
        $("[data-p-bar]", row).style.width = items.length ? `${(done / items.length) * 100}%` : "0";
        row.classList.toggle("complete", items.length > 0 && done === items.length);
      }
    }
    paintSummary();
  }

  /** "Collapse all" while any tier is open, "Expand all" once every tier is folded. */
  function syncFoldAll() {
    const btn = $("[data-foldall]");
    if (btn) btn.textContent = $$("details.tier").some((d) => d.open) ? "Collapse all" : "Expand all";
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
    const targets = $$("details.tier, #summary-top");
    const visible = new Set();
    observer = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? visible.add(e.target.id) : visible.delete(e.target.id);
      const first = targets.find((s) => visible.has(s.id));
      links.forEach((a, id) => a.classList.toggle("active", !!first && id === first.id));
    }, { rootMargin: "-70px 0px -55% 0px" });
    targets.forEach((s) => observer.observe(s));
  }

  // ------------------------------------------------------------------ events
  function bindEvents() {
    window.addEventListener("hashchange", () => { render(); window.scrollTo(0, 0); });
    // Remember which tiers and groups are folded ("toggle" doesn't bubble, so listen while capturing).
    document.addEventListener("toggle", (e) => {
      const d = e.target;
      if (!(d instanceof HTMLDetailsElement) || !d.dataset.fold) return;
      const folded = new Set(store.get(CONFIG.keys.folded, []));
      if (d.open) folded.delete(d.dataset.fold); else folded.add(d.dataset.fold);
      store.set(CONFIG.keys.folded, [...folded]);
      syncFoldAll();
    }, true);

    document.addEventListener("change", (e) => {
      if (e.target.matches("[data-hidepacked]")) {
        state.hidePacked = e.target.checked; store.set(CONFIG.keys.hidePacked, state.hidePacked);
        document.body.classList.toggle("hide-packed", state.hidePacked); return;
      }
      if (e.target.matches("[data-engineer]")) {
        state.engineer = e.target.checked; store.set(CONFIG.keys.engineer, state.engineer);
        const y = window.scrollY; render(); window.scrollTo(0, y); return;
      }
      const box = e.target.closest(".item input[type=checkbox]");
      if (!box) return;
      const li = box.closest(".item");
      if (box.checked) state.checked.add(li.dataset.key); else state.checked.delete(li.dataset.key);
      saveChecked();
      for (const other of $$(`.item[data-key="${CSS.escape(li.dataset.key)}"]`)) {
        other.classList.toggle("checked", box.checked); $("input", other).checked = box.checked;
      }
      updateCounts();
    });

    document.addEventListener("click", (e) => {
      const li = e.target.closest(".item");
      const cp = e.target.closest("[data-copy]");
      if (cp) { window.MMGuild.copyFrom(cp); return; }
      // Popovers (crafter card, reagent list): hover shows them with a mouse; on touch a tap opens one, a tap elsewhere closes it.
      const pop = e.target.closest("[data-pop]");
      closePops(pop);
      if (pop && e.target.closest("[data-pop-btn]") && !matchMedia("(hover: hover) and (pointer: fine)").matches) {
        if (e.target.closest("a[data-pop-btn]")) e.preventDefault(); // first tap on a link shows its card; the card links on
        const open = pop.classList.toggle("open");
        $("[data-pop-btn]", pop).setAttribute("aria-expanded", String(open));
      }
      if (pop) return;
      if (li && !e.target.closest("a, input, button")) { $("input", li).click(); return; }

      const sc = e.target.closest("[data-scroll]");
      if (sc) {
        e.preventDefault();
        const target = document.getElementById(sc.dataset.scroll);
        if (target && target.tagName === "DETAILS") target.open = true;
        if (target) { target.scrollIntoView({ behavior: "smooth", block: "start" }); target.classList.remove("flash"); void target.offsetWidth; target.classList.add("flash"); }
        return;
      }
      if (e.target.closest("[data-reset]")) { resetAll(); return; }
      if (e.target.closest("[data-foldall]")) {
        const tiers = $$("details.tier");
        const open = !tiers.some((d) => d.open); // all folded → open them all, otherwise fold them all
        tiers.forEach((d) => { d.open = open; });
        return;
      }
    });

    // Spec switcher: open/close, arrow keys between specs, Escape or a click elsewhere closes it.
    const menu = () => $("[data-sp-menu]");
    const setMenu = (open, focus) => {
      const m = menu(), btn = $("[data-sp-btn]");
      if (!m || !btn) return;
      m.hidden = !open; btn.setAttribute("aria-expanded", String(open));
      if (open && focus) (m.querySelector(".sp-opt.on") || m.querySelector(".sp-opt")).focus();
      if (open) m.querySelector(".sp-opt.on")?.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-sp-btn]")) { setMenu(menu().hidden, false); return; }
      if (!e.target.closest("[data-specpick]")) setMenu(false);
    });
    document.addEventListener("keydown", (e) => {
      const m = menu();
      if (!m) return;
      const inPick = e.target.closest?.("[data-specpick]");
      if (e.key === "Escape") closePops();
      if (e.key === "Escape" && !m.hidden) { setMenu(false); $("[data-sp-btn]").focus(); return; }
      if (!inPick) return;
      if (e.target.matches("[data-sp-btn]") && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setMenu(true, true); return; }
      if (e.target.matches(".sp-opt") && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const opts = [...m.querySelectorAll(".sp-opt")], i = opts.indexOf(e.target);
        opts[(i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length].focus();
      }
      if (e.key === "Tab" && !m.hidden) setMenu(false);
    });
    document.addEventListener("toggle", (e) => {
      if (e.target.matches && e.target.matches("[data-howto]")) store.set(CONFIG.keys.howto, e.target.open);
    }, true);

    window.addEventListener("storage", (e) => {
      if (e.key === CONFIG.keys.checked) { state.checked = new Set(store.get(CONFIG.keys.checked, [])); applyChecks(); }
    });
  }

  // ------------------------------------------------------------------ start
  async function start() {
    $("[data-guild]").textContent = CONFIG.guild;
    bindEvents();
    try {
      let data = await loadData();
      let model = buildModel(data.list, data.items);
      if (!model.roles.length && data.source === "live") {
        console.warn("The live sheet had no usable rows; using the saved snapshot.");
        const snap = await (await fetch(CONFIG.snapshotUrl, { cache: "no-cache" })).json();
        data = { list: snap.list, items: snap.items, source: "snapshot", generated: snap.generated };
        model = buildModel(data.list, data.items);
      }
      state.model = model;
      state.source = data.source; state.generated = data.generated || "";
    } catch (err) {
      console.error(err);
      $("[data-content]").innerHTML = '<p class="error">The list could not be loaded. Try reloading the page.</p>';
      return;
    }
    renderFooter();
    render();
    const [recipes, g] = await Promise.all([
      window.MMCraft ? window.MMCraft.load("../").catch(() => null) : null,
      window.MMGuild ? window.MMGuild.load("../") : null,
    ]);
    guild = g;
    const ids = [...new Set([...state.model.items.values()].map((i) => i.id).filter(Boolean)
      .concat(recipes ? Object.keys(recipes.items).map(Number) : []))];
    await loadPrices(ids);
    if (recipes) craftCalc = window.MMCraft.calc(recipes, (id) => prices.map.get(+id)?.value || 0);
    paintPrices();
  }

  start();
})();
