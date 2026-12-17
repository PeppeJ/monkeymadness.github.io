// Craft or Buy: every consumable on the guild list with its auction house price and its crafting cost.
// Recipes come from data/recipes.json (rebuilt weekly from Wowhead by .github/workflows/recipes.yml).
// Prices come live from Umbral Market, the same source and cache time as the consumables page.
(() => {
  "use strict";

  const CONFIG = {
    recipesUrl: "../data/recipes.json",
    prices: {
      region: "eu", set: "B", faction: "alliance",   // WoW Forever, EU, PvE realm type, Alliance
      label: "Alliance AH, EU PvE",
      cacheMinutes: 60,
    },
    storeKey: "raid-crafting:prices:v1",
    prefsKey: "raid-crafting:prefs:v1",
    ah: (id) => `https://umbralmarket.com/forever/item/${id}`,
    wowhead: (id) => `https://www.wowhead.com/forever/item=${id}`,
    spell: (id) => `https://www.wowhead.com/forever/spell=${id}`,
    icon: (name) => `https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`,
    profIcons: {
      Alchemy: "trade_alchemy", Cooking: "inv_misc_food_15", Engineering: "trade_engineering",
      Blacksmithing: "trade_blacksmithing", Leatherworking: "inv_misc_armorkit_17", Tailoring: "trade_tailoring",
      Enchanting: "trade_engraving", "First Aid": "spell_holy_sealofsacrifice", Mining: "trade_mining",
    },
  };

  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d = null) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const QMARK = CONFIG.icon("inv_misc_questionmark");
  const img = (icon, size) => `<img src="${esc(CONFIG.icon(icon || "inv_misc_questionmark"))}" alt="" width="${size}" height="${size}" loading="lazy" onerror="this.onerror=null;this.src='${QMARK}'">`;

  // ------------------------------------------------------------------ money
  function moneyHtml(copper) {
    if (!Number.isFinite(copper) || copper <= 0) return "";
    copper = Math.round(copper);
    const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = copper % 100;
    const parts = [];
    if (g) parts.push(`<span class="coin gold">${g.toLocaleString("en-US")}</span>`);
    if (s) parts.push(`<span class="coin silver">${s}</span>`);
    if (c && g < 10) parts.push(`<span class="coin copper">${c}</span>`);
    if (!parts.length) parts.push(`<span class="coin copper">0</span>`);
    return `<span class="money">${parts.join("")}</span>`;
  }
  const moneyText = (copper) => {
    if (!Number.isFinite(copper) || copper <= 0) return "0c";
    const g = Math.floor(copper / 10000), s = Math.floor((copper % 10000) / 100), c = Math.round(copper % 100);
    return [g && `${g}g`, s && `${s}s`, !g && c && `${c}c`].filter(Boolean).join(" ") || "0c";
  };

  // ------------------------------------------------------------------ data
  let data = null;               // recipes.json
  let guild = null;              // MMGuild data: who in the guild knows which recipe
  const prices = { map: new Map(), at: 0, ready: false };
  const prefs = Object.assign({ prof: "All", worth: false, sort: "name", closed: [] }, store.get(CONFIG.prefsKey, {}));
  if (!prefs.sortPicked) prefs.sort = "name"; // Name is the default unless the visitor picked a sort themselves
  let query = "";

  async function loadRecipes() {
    const bucket = Math.floor(Date.now() / 600000); // Pages caches for 10 minutes
    const res = await fetch(`${CONFIG.recipesUrl}?b=${bucket}`, { cache: "no-cache" });
    if (!res.ok) throw new Error(`recipes.json: HTTP ${res.status}`);
    return res.json();
  }

  async function loadPrices(ids) {
    const P = CONFIG.prices;
    const cacheId = `${P.region}/${P.set}/${P.faction}`;
    const cached = store.get(CONFIG.storeKey);
    const want = new Set(ids);
    const fresh = cached && cached.id === cacheId && Date.now() - cached.at < P.cacheMinutes * 60000;
    if (fresh && ids.every((id) => cached.ids?.includes(id))) {
      prices.map = new Map(cached.rows); prices.at = cached.at; prices.ready = true; return;
    }
    try {
      const url = `https://umbralmarket.com/api/forever/v1/items?region=${P.region}&set=${P.set}&faction=${P.faction}`;
      const json = await (await fetch(url)).json();
      const fields = Array.isArray(json.fields) ? json.fields : null;
      const get = (row, key) => (fields && Array.isArray(row) ? row[fields.indexOf(key)] : row[key]);
      const rows = [];
      for (const row of json.rows || []) {
        const id = +get(row, "id");
        if (!want.has(id)) continue;
        const value = +(get(row, "mkt") || get(row, "minp"));
        if (value > 0) rows.push([id, { value, qty: +get(row, "qty") || 0 }]);
      }
      prices.map = new Map(rows); prices.at = Date.now(); prices.ready = true;
      store.set(CONFIG.storeKey, { id: cacheId, at: prices.at, ids, rows });
    } catch (err) {
      console.info("Auction house prices unavailable:", err.message);
      if (cached && cached.id === cacheId) { prices.map = new Map(cached.rows); prices.at = cached.at; }
      prices.ready = true;
    }
  }

  // ------------------------------------------------------------------ pricing
  const item = (id) => data.items[id] || { n: `Item ${id}`, i: "inv_misc_questionmark", src: [], buy: 0, sp: [] };
  // Wowhead lists a vendor for some herbs and drops that only a limited-stock NPC sells (or that
  // nobody really sells), so a vendor price only counts as "always available" for items that come
  // from vendors and aren't also dropped, gathered, mined or skinned (vials, spices, water...).
  const vendorPrice = (id) => { const it = item(id); return it.src?.includes(5) && it.buy > 0 ? it.buy : 0; };
  const trustedVendor = (id) => { const s = item(id).src || []; return s.includes(5) && ![2, 17, 19, 23].some((x) => s.includes(x)); };
  const ahPrice = (id) => prices.map.get(+id)?.value || 0;

  /** Cheapest way to get one of a reagent: AH, vendor, or (if neither) crafting it. */
  function unitCost(id, depth = 0) {
    const ah = ahPrice(id), vendor = vendorPrice(id);
    if (vendor && trustedVendor(id) && (!ah || vendor <= ah)) return { value: vendor, how: "Vendor" };
    if (ah) return { value: ah, how: "AH" };
    if (vendor) return { value: vendor, how: "Vendor" }; // limited-stock vendor, only when the AH has none
    const sp = item(id).sp?.[0];
    if (sp && depth < 3) {
      const c = craftCost(sp[3], sp[1], sp[2], depth + 1);
      if (c.complete) return { value: c.perItem, how: "Crafted", sub: c };
    }
    return { value: 0, how: "none" };
  }

  function craftCost(reagents, min, max, depth = 0) {
    const lines = reagents.map(([id, count]) => {
      const u = unitCost(id, depth);
      return { id, count, unit: u.value, how: u.how, total: u.value * count };
    });
    const perCraft = lines.reduce((s, l) => s + l.total, 0);
    const makes = ((min || 1) + (max || min || 1)) / 2;
    return { lines, perCraft, makes, min: min || 1, max: max || min || 1, perItem: perCraft / makes, complete: lines.every((l) => l.unit > 0) };
  }

  function recipeCost(recipeId) {
    if (!recipeId) return null;
    const it = item(recipeId), ah = ahPrice(recipeId);
    const vendor = vendorPrice(recipeId);
    let how = "Rare";
    if (vendor) how = "Vendor";
    else if (it.src?.includes(2)) how = "Drop";
    else if (it.src?.includes(4)) how = "Quest";
    // Same rule as reagents: a vendor price counts when the recipe is a plain vendor recipe, or when the AH has none.
    const value = vendor && (trustedVendor(recipeId) || !ah) && (!ah || vendor <= ah) ? vendor : ah;
    return { id: recipeId, name: it.n, icon: it.i, q: it.q, how, value, vendor, ah, skill: it.rr };
  }

  /** Everything the row and breakdown need for one consumable. */
  function analyse(id) {
    const it = item(id);
    const craft = data.crafts[id];
    const ah = ahPrice(id);
    const r = { id, name: it.n, icon: it.i, q: it.q, ah, craft: null, prof: "Not craftable", verdict: "none", saving: 0, pct: 0 };
    if (!craft) {
      r.vendor = trustedVendor(id) ? vendorPrice(id) : 0;
      r.origin = it.src?.includes(5) ? "Sold by vendors" : it.src?.includes(4) ? "Quest reward" : it.src?.includes(2) ? "Drops in the world" : "Can't be crafted";
      return r;
    }
    r.prof = data.professions[craft.skill] || "Other";
    r.craftInfo = craft;
    r.craft = craftCost(craft.reagents, craft.min, craft.max);
    r.recipe = recipeCost(craft.recipe);
    if (!r.craft.complete) { r.verdict = ah ? "buy-missing" : "unknown"; return r; }
    if (!ah) { r.verdict = "craft-only"; return r; }
    r.saving = ah - r.craft.perItem;
    r.pct = r.saving / ah;
    r.verdict = r.saving > 0 ? "craft" : "buy";
    return r;
  }

  /** The "cheaper by" line under whichever price wins. */
  function diffHtml(r, side) {
    if (side === "craft" && r.verdict === "craft-only") return '<span class="cdiff">not on the AH right now</span>';
    if (side === "ah" && r.verdict === "buy-missing") return "<span class=\"cdiff muted\">some reagents aren't listed</span>";
    if (!(r.verdict === "craft" && side === "craft") && !(r.verdict === "buy" && side === "ah")) return "";
    const diff = Math.abs(r.saving), pct = Math.round(Math.abs(r.saving) / (side === "craft" ? r.ah : r.craft.perItem) * 100);
    return `<span class="cdiff">${esc(moneyText(diff))} cheaper · ${pct}%</span>`;
  }

  // ------------------------------------------------------------------ rendering
  function rowHtml(r) {
    const c = r.craftInfo;
    const makes = r.craft ? (r.craft.min === r.craft.max ? `makes ${r.craft.min}` : `makes ${r.craft.min}–${r.craft.max}`) : "";
    const meta = c
      ? `<span class="prof-tag">${img(CONFIG.profIcons[r.prof] || "inv_misc_questionmark", 16)}${esc(r.prof)}${c.at ? ` ${c.at}` : ""}</span>${makes ? ` · ${makes}` : ""}`
      : `<span class="prof-tag none">${esc(r.origin)}</span>`;
    const who = crafterList(r.id);
    const guildCell = who.length
      ? `<div class="cguild has" data-label="Guild crafters"><span class="gc-badge">${HAMMER}${who.length} guild crafter${who.length === 1 ? "" : "s"}</span>
          <div class="gc-names">${who.slice(0, 2).map(copyBtn).join("")}${who.length > 2
            ? `<a class="gc-more" href="../professions/?q=${encodeURIComponent(r.name)}" title="${esc(who.slice(2).map((c) => c.name).join(", "))}">+${who.length - 2} more</a>` : ""}</div></div>`
      : `<div class="cguild" data-label="Guild crafters"><span class="gc-none">${r.craft ? "None in the guild yet" : "—"}</span></div>`;
    const ahWins = r.verdict === "buy" || r.verdict === "buy-missing";
    const craftWins = r.verdict === "craft" || r.verdict === "craft-only";
    const ahPrice = r.ah
      ? `<a class="price-link" href="${CONFIG.ah(r.id)}" target="_blank" rel="noopener" title="${esc(r.name)} on the ${esc(CONFIG.prices.label)}. Opens the live price page."><span class="pl-amt">${moneyHtml(r.ah)}</span><span class="pl-ah" aria-hidden="true">AH<i>↗</i></span></a>`
      : r.vendor
        ? `<span class="cell-note">Vendor ${moneyHtml(r.vendor)}</span>`
        : `<a class="price-link empty" href="${CONFIG.ah(r.id)}" target="_blank" rel="noopener" title="No listing right now. Opens the live price page."><span class="pl-amt">no listing</span><span class="pl-ah" aria-hidden="true">AH<i>↗</i></span></a>`;
    const craftPrice = !r.craft ? `<span class="cell-note">${esc(r.origin)}</span>`
      : r.craft.complete ? `<span class="craft-cost">${moneyHtml(r.craft.perItem)}</span>`
      : '<span class="cell-note">missing reagent prices</span>';
    return `<li class="crow v-${r.verdict}${who.length ? " has-crafters" : ""}" tabindex="0" data-id="${r.id}" aria-label="${esc(r.name)}">
      <a class="cicon" href="${CONFIG.wowhead(r.id)}" target="_blank" rel="noopener" tabindex="-1">${img(r.icon, 36)}</a>
      <div class="cname"><a class="wh" href="${CONFIG.wowhead(r.id)}" target="_blank" rel="noopener">${esc(r.name)}</a><div class="cmeta">${meta}</div></div>
      ${guildCell}
      <div class="cah${ahWins && r.verdict === "buy" ? " wins" : ""}" data-label="Auction house">${ahWins && r.verdict === "buy" ? '<span class="win-tag">Buy</span>' : ""}${ahPrice}${diffHtml(r, "ah")}</div>
      <div class="ccraft${craftWins ? " wins" : ""}" data-label="Craft cost">${craftWins ? '<span class="win-tag">Craft</span>' : ""}${craftPrice}${diffHtml(r, "craft")}</div>
      ${r.craft ? breakdownHtml(r) : ""}
    </li>`;
  }

  const crafterList = (id) => guild?.crafters.get(+id) || [];
  const HAMMER = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M6.1 1.3 9.3 4.5l-1.1 1.1 1.4 1.4-1.1 1.1-1.4-1.4-5 5a.9.9 0 0 1-1.3-1.3l5-5L4.4 4l1.1-1.1-.6-.6zM9 8.4l5.6 5.6a.9.9 0 0 1-1.3 1.3L7.7 9.7z"/></svg>';
  // A crafter's name as a button that copies it, ready for /w in game
  const copyBtn = (c) => `<button type="button" class="who gc-name" data-copy="/w ${esc(c.name)} " title="Copy “/w ${esc(c.name)}” to whisper them in game${c.skill ? ` (${esc(c.prof)} ${c.skill})` : ""}" style="--cc:${window.MMGuild.CLASS_COLORS[c.member?.classSlug] || "var(--line-strong)"}">${esc(c.name)}${c.skill ? ` <small>${c.skill}</small>` : ""}</button>`;
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const t = Object.assign(document.createElement("textarea"), { value: text }); t.style.cssText = "position:fixed;opacity:0";
      document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand("copy"); } catch {} t.remove(); return ok;
    }
  }

  function craftersHtml(r) {
    const who = crafterList(r.id);
    if (!who.length) return guild ? `<div class="bd-crafters"><span class="bd-label">Guild crafters</span><span class="bd-hint">Nobody has shared this recipe yet (Recipe Registry addon).</span></div>` : "";
    return `<div class="bd-crafters"><span class="bd-label">Guild crafters</span>${who.map(copyBtn).join("")}
      <a class="gc-more" href="../professions/?q=${encodeURIComponent(r.name)}">See on Professions ↗</a><span class="bd-hint">Click a name to copy a whisper to them.</span></div>`;
  }

  function breakdownHtml(r) {
    const k = r.craft, c = r.craftInfo;
    const lines = k.lines.map((l) => {
      const it = item(l.id);
      const how = l.how === "none" ? '<span class="src-tag none">no listing</span>' : `<span class="src-tag ${l.how.toLowerCase()}">${l.how}</span>`;
      return `<tr>
        <td class="bd-item"><a class="wh" href="${CONFIG.wowhead(l.id)}" target="_blank" rel="noopener">${img(it.i, 20)}<span>${esc(it.n)}</span></a></td>
        <td class="bd-n">×${l.count}</td>
        <td class="bd-unit">${l.unit ? moneyHtml(l.unit) : ""} ${how}</td>
        <td class="bd-sum">${l.unit ? moneyHtml(l.total) : "—"}</td>
      </tr>`;
    }).join("");
    const perItem = k.makes !== 1
      ? `<tr class="bd-total"><td colspan="3">Per item (one craft makes ${k.min === k.max ? k.min : `${k.min}–${k.max}, about ${k.makes}`})</td><td class="bd-sum">${k.complete ? moneyHtml(k.perItem) : "—"}</td></tr>` : "";
    let compare = "";
    if (k.complete && r.ah) {
      compare = r.saving >= 0
        ? `<p class="bd-compare good">Crafting saves <b>${esc(moneyText(r.saving))}</b> per item compared with the auction house (${moneyHtml(r.ah)}).</p>`
        : `<p class="bd-compare bad">Crafting costs <b>${esc(moneyText(-r.saving))}</b> more per item than buying it (${moneyHtml(r.ah)}).</p>`;
    } else if (!k.complete) {
      compare = '<p class="bd-compare">Some reagents have no auction house listing right now, so the craft cost is incomplete.</p>';
    }
    // Recipe
    const rc = r.recipe;
    let recipe;
    if (rc) {
      const price = rc.value
        ? `${moneyHtml(rc.value)} <span class="src-tag ${rc.value === rc.vendor ? "vendor" : "ah"}">${rc.value === rc.vendor ? "Vendor" : "AH"}</span>`
        : `<span class="src-tag none">${rc.how === "Drop" ? "drop, none on the AH" : rc.how === "Quest" ? "quest reward" : "no listing"}</span>`;
      const perCraftSaving = r.saving * k.makes;
      const payback = rc.value && k.complete && r.ah && perCraftSaving > 0
        ? `<span class="bd-payback">Pays for itself after ${Math.ceil(rc.value / perCraftSaving)} craft${Math.ceil(rc.value / perCraftSaving) === 1 ? "" : "s"}.</span>` : "";
      recipe = `<div class="bd-recipe"><span class="bd-label">Recipe</span>
        <a class="wh recipe-link${rc.q >= 2 ? " uncommon" : ""}" href="${CONFIG.wowhead(rc.id)}" target="_blank" rel="noopener">${img(rc.icon, 20)}<span>${esc(rc.name)}</span></a>
        <span class="bd-recipe-price">${price}</span>${rc.how === "Drop" && rc.value !== rc.vendor ? ' <span class="bd-hint">drops in the world</span>' : ""}${payback}</div>`;
    } else {
      recipe = `<div class="bd-recipe"><span class="bd-label">Recipe</span><span>${c.trainer ? "Learned from a profession trainer" : "No recipe item needed"}</span>
        <a class="bd-spell" href="${CONFIG.spell(c.spell)}" target="_blank" rel="noopener">Spell on Wowhead ↗</a></div>`;
    }
    return `<div class="bd" role="note">
      <button type="button" class="bd-close" aria-label="Close" data-close>×</button>
      <div class="bd-head">${img(CONFIG.profIcons[r.prof] || "inv_misc_questionmark", 22)}<b>${esc(r.prof)}</b>${c.at ? `<span>skill ${c.at}</span>` : ""}<span>${k.min === k.max ? `makes ${k.min}` : `makes ${k.min}–${k.max}`} per craft</span></div>
      <table class="bd-table"><thead><tr><th>Reagent</th><th></th><th>Each</th><th>Total</th></tr></thead>
        <tbody>${lines}</tbody>
        <tfoot><tr class="bd-total"><td colspan="3">One craft</td><td class="bd-sum">${k.complete ? moneyHtml(k.perCraft) : "—"}</td></tr>${perItem}</tfoot>
      </table>
      ${compare}
      ${recipe}
      ${craftersHtml(r)}
    </div>`;
  }

  // Sub-groups: Wowhead's item class/subclass, with a name-based fallback for older data.
  const TYPES = {
    "0:1": "Potions", "0:2": "Elixirs", "0:3": "Flasks", "0:4": "Scrolls", "0:5": "Food & Drink",
    "0:6": "Weapon enhancements", "0:-3": "Weapon enhancements", "0:7": "Bandages", "0:14": "Explosives & Devices",
    "7:2": "Explosives & Devices", "7:3": "Explosives & Devices",
  };   // anything else (plain consumables, quest items, trade goods) is sorted by name below
  const TYPE_ORDER = ["Flasks", "Elixirs", "Potions", "Runes", "Food & Drink", "Weapon enhancements", "Explosives & Devices", "Scrolls", "Bandages", "Other"];
  function typeOf(r) {
    const it = item(r.id);
    const t = it.c != null && TYPES[`${it.c}:${it.sc}`];
    if (t) return t;
    const n = r.name;
    if (/^Flask/.test(n)) return "Flasks";
    if (/Elixir/.test(n)) return "Elixirs";
    if (/Potion/.test(n)) return "Potions";
    if (/Rune$/.test(n)) return "Runes";
    if (/(Oil|Sharpening Stone|Weightstone)$/.test(n)) return "Weapon enhancements";
    if (/Dummy|Dynamite|Grenade|Bomb|Sapper|Charge/.test(n)) return "Explosives & Devices";
    if (/^Scroll/.test(n)) return "Scrolls";
    if (r.prof === "Cooking" || /Tea|Stew|Steak|Rum|Chili|Gum|Tuber|Firewater|Cocktail|Hachee|Pamplona|Bruscitti|Beatdown/.test(n)) return "Food & Drink";
    return "Other";
  }

  function render() {
    const list = $("[data-list]");
    const rows = data.list.map(analyse).filter((r) => {
      if (prefs.prof !== "All" && r.prof !== prefs.prof) return false;
      if (prefs.worth && !(r.verdict === "craft" || r.verdict === "craft-only")) return false; // cheaper to craft
      if (query && !r.name.toLowerCase().includes(query)) return false;
      if (prefs.guild && !crafterList(r.id).length) return false;
      return true;
    });
    const order = ["Alchemy", "Cooking", "Engineering", "Blacksmithing", "Leatherworking", "Tailoring", "Enchanting", "First Aid"];
    const groups = new Map();
    for (const r of rows) { if (!groups.has(r.prof)) groups.set(r.prof, []); groups.get(r.prof).push(r); }
    const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 90) - (order.indexOf(b) + 1 || 90) || (a === "Not craftable") - (b === "Not craftable"));
    const rank = { craft: 0, "craft-only": 1, buy: 2, "buy-missing": 3, unknown: 4, none: 5 };
    const sorter = prefs.sort === "name"
      ? (a, b) => a.name.localeCompare(b.name)
      : (a, b) => rank[a.verdict] - rank[b.verdict] || b.pct - a.pct || a.name.localeCompare(b.name);
    if (!rows.length) { list.innerHTML = '<p class="raids-empty">Nothing matches. Clear the search or pick another profession.</p>'; return; }
    const closed = new Set(query ? [] : prefs.closed); // a search opens everything
    const cheaper = (g) => g.filter((r) => r.verdict === "craft" || r.verdict === "craft-only").length;
    const count = (g, k) => `${g.length} item${g.length === 1 ? "" : "s"}${k !== "Not craftable" ? ` · ${cheaper(g)} cheaper to craft` : ""}`;
    list.innerHTML = keys.map((k) => {
      const g = groups.get(k);
      const types = new Map();
      for (const r of g) { const t = typeOf(r); if (!types.has(t)) types.set(t, []); types.get(t).push(r); }
      const tkeys = [...types.keys()].sort((a, b) => TYPE_ORDER.indexOf(a) - TYPE_ORDER.indexOf(b));
      const pk = `p:${k}`;
      return `<details class="craft-group" data-key="${esc(pk)}"${closed.has(pk) ? "" : " open"}>
        <summary class="craft-group-head"><span class="chev" aria-hidden="true"></span>${img(CONFIG.profIcons[k] || "inv_misc_bag_10", 26)}<span>${esc(k)}</span><small>${count(g, k)}</small></summary>
        <div class="crow-head" aria-hidden="true"><span></span><span>Item</span><span>Guild crafters</span><span>Auction house</span><span>Craft cost</span></div>
        ${tkeys.map((t) => {
          const sub = types.get(t).sort(sorter), sk = `${pk}/${t}`;
          return `<details class="craft-sub" data-key="${esc(sk)}"${closed.has(sk) ? "" : " open"}>
            <summary class="craft-sub-head"><span class="chev" aria-hidden="true"></span><span>${esc(t)}</span><small>${count(sub, k)}</small></summary>
            <ul class="craft-list">${sub.map(rowHtml).join("")}</ul>
          </details>`;
        }).join("")}
      </details>`;
    }).join("");
    if (window.$WowheadPower) window.$WowheadPower.refreshLinks();
  }

  function renderChips() {
    const profs = ["All", ...new Set(data.list.map((id) => {
      const c = data.crafts[id]; return c ? data.professions[c.skill] || "Other" : "Not craftable";
    }))].sort((a, b) => (a === "All" ? -1 : b === "All" ? 1 : a === "Not craftable" ? 1 : b === "Not craftable" ? -1 : a.localeCompare(b)));
    if (!profs.includes(prefs.prof)) prefs.prof = "All";
    $("[data-chips]").innerHTML = profs.map((p) => `<button type="button" class="chip${p === prefs.prof ? " on" : ""}" data-prof="${esc(p)}" aria-pressed="${p === prefs.prof}">${p !== "All" ? img(CONFIG.profIcons[p] || "inv_misc_bag_10", 16) : ""}${esc(p)}</button>`).join("");
  }

  function renderMeta() {
    const updated = prices.at ? new Date(prices.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    const recipes = data.updated ? new Date(data.updated).toLocaleDateString([], { day: "numeric", month: "short" }) : "";
    $("[data-meta]").innerHTML = `${prices.map.size ? `Prices: ${esc(CONFIG.prices.label)}${updated ? `, updated ${updated}` : ""}` : "Auction house prices couldn't be loaded right now"} · <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a>
      · Recipes from <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>${recipes ? `, ${esc(recipes)}` : ""}.
      Reagents use the cheaper of the auction house and a vendor. Recipe costs aren't included in the craft cost.`;
    $("[data-footer]").innerHTML = `<p>Item icons and tooltips: <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>. Prices: ${esc(CONFIG.prices.label)}, <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a>. The cheaper of buying and crafting is highlighted green.</p>`;
  }

  // ------------------------------------------------------------------ events
  function bind() {
    $("[data-chips]").addEventListener("click", (e) => {
      const b = e.target.closest("[data-prof]"); if (!b) return;
      prefs.prof = b.dataset.prof; store.set(CONFIG.prefsKey, prefs); renderChips(); render();
    });
    // Remember which professions and sub-groups are folded.
    $("[data-list]").addEventListener("toggle", (e) => {
      const d = e.target; if (!d.matches?.("details[data-key]") || query) return;
      const set = new Set(prefs.closed);
      d.open ? set.delete(d.dataset.key) : set.add(d.dataset.key);
      prefs.closed = [...set]; store.set(CONFIG.prefsKey, prefs);
    }, true);
    const gbox = $("[data-guildcraft]"); gbox.checked = !!prefs.guild;
    gbox.addEventListener("change", () => { prefs.guild = gbox.checked; store.set(CONFIG.prefsKey, prefs); render(); });
    const worth = $("[data-worth]"); worth.checked = prefs.worth;
    worth.addEventListener("change", () => { prefs.worth = worth.checked; store.set(CONFIG.prefsKey, prefs); render(); });
    const sort = $("[data-sort]"); sort.value = prefs.sort;
    sort.addEventListener("change", () => { prefs.sort = sort.value; prefs.sortPicked = true; store.set(CONFIG.prefsKey, prefs); render(); });
    $("[data-search]").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); render(); });
    // Mouse: the breakdown shows on hover, so clicks don't pin it.
    // Touch: tap a row to open it, tap it again, the ×, or anywhere else to close it.
    const hoverable = window.matchMedia("(hover: hover) and (pointer: fine)");
    const closeAll = () => document.querySelectorAll(".crow.open").forEach((r) => r.classList.remove("open"));
    document.addEventListener("click", (e) => {
      const cp = e.target.closest("[data-copy]");
      if (cp) {
        copyText(cp.dataset.copy).then((ok) => {
          cp.dataset.copied = ok ? "Copied!" : "Couldn't copy";
          cp.classList.add("copied"); clearTimeout(cp._t); cp._t = setTimeout(() => cp.classList.remove("copied"), 1400);
        });
        return;
      }
      if (e.target.closest("[data-close]")) { e.stopPropagation(); closeAll(); return; }
      const row = e.target.closest(".crow");
      if (!row) { closeAll(); return; }
      if (e.target.closest("a") || e.target.closest(".bd") || hoverable.matches) return;
      if (!row.querySelector(".bd")) return;
      const open = !row.classList.contains("open");
      closeAll();
      row.classList.toggle("open", open);
    });
    $("[data-list]").addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("crow")) {
        e.preventDefault();
        const open = !e.target.classList.contains("open");
        document.querySelectorAll(".crow.open").forEach((r) => r.classList.remove("open"));
        e.target.classList.toggle("open", open);
      }
      if (e.key === "Escape") document.querySelectorAll(".crow.open").forEach((r) => r.classList.remove("open"));
    });
  }

  async function start() {
    try {
      data = await loadRecipes();
    } catch (err) {
      $("[data-list]").innerHTML = `<p class="raids-empty">The recipe list couldn't be loaded (${esc(err.message)}). Try again in a minute.</p>`;
      return;
    }
    if (window.MMGuild) guild = await window.MMGuild.load("../");
    renderChips(); bind();
    render(); // without prices first, so the list shows straight away
    await loadPrices(Object.keys(data.items).map(Number));
    renderMeta(); render();
    revealHash();
    window.addEventListener("hashchange", revealHash);
  }

  // #item-<id> (from the Professions page): open its groups, scroll to the row and highlight it
  function revealHash() {
    const id = (location.hash.match(/^#item-(\d+)$/) || [])[1];
    if (!id) return;
    let row = document.querySelector(`.crow[data-id="${id}"]`);
    if (!row) { // hidden by a filter or the search: show everything for this visit
      query = ""; $("[data-search]").value = ""; prefs.prof = "All"; prefs.worth = false; prefs.guild = false;
      $("[data-worth]").checked = false; $("[data-guildcraft]").checked = false; renderChips(); render();
      row = document.querySelector(`.crow[data-id="${id}"]`);
    }
    if (!row) return;
    for (let d = row.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
    row.scrollIntoView({ block: "center" });
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
  }
  start();
})();
