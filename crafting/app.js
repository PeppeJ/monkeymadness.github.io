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
    // Saving needed before we say "craft it", and the extra cost before we say "buy it".
    craftAt: 0.10, buyAt: 0.05,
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
  const prices = { map: new Map(), at: 0, ready: false };
  const prefs = Object.assign({ prof: "All", worth: false, sort: "save" }, store.get(CONFIG.prefsKey, {}));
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
    r.verdict = r.pct >= CONFIG.craftAt ? "craft" : r.pct <= -CONFIG.buyAt ? "buy" : "even";
    return r;
  }

  function verdictHtml(r) {
    switch (r.verdict) {
      case "craft": return `<span class="verdict craft"><b>Craft it</b><small>save ${esc(moneyText(r.saving))} each · ${Math.round(r.pct * 100)}%</small></span>`;
      case "buy": return `<span class="verdict buy"><b>Buy it</b><small>crafting costs ${esc(moneyText(-r.saving))} more</small></span>`;
      case "even": return `<span class="verdict even"><b>About the same</b><small>${r.saving >= 0 ? "save" : "lose"} ${esc(moneyText(Math.abs(r.saving)))} each</small></span>`;
      case "craft-only": return `<span class="verdict craft"><b>Craft it</b><small>none on the AH right now</small></span>`;
      case "buy-missing": return `<span class="verdict even"><b>Buy it</b><small>some reagents aren't listed</small></span>`;
      case "unknown": return `<span class="verdict none"><b>No prices</b><small>nothing listed right now</small></span>`;
      default: return `<span class="verdict none"><b>Can't craft</b><small>${esc(r.origin)}</small></span>`;
    }
  }

  // ------------------------------------------------------------------ rendering
  function rowHtml(r) {
    const c = r.craftInfo;
    const makes = r.craft ? (r.craft.min === r.craft.max ? `makes ${r.craft.min}` : `makes ${r.craft.min}–${r.craft.max}`) : "";
    const meta = c
      ? `<span class="prof-tag">${img(CONFIG.profIcons[r.prof] || "inv_misc_questionmark", 16)}${esc(r.prof)}${c.at ? ` ${c.at}` : ""}</span>${makes ? ` · ${makes}` : ""}`
      : `<span class="prof-tag none">${esc(r.origin)}</span>`;
    const ahCell = r.ah
      ? `<a class="price-link" href="${CONFIG.ah(r.id)}" target="_blank" rel="noopener" title="${esc(r.name)} on the ${esc(CONFIG.prices.label)}. Opens the live price page."><span class="pl-amt">${moneyHtml(r.ah)}</span><span class="pl-ah" aria-hidden="true">AH<i>↗</i></span></a>`
      : r.vendor
        ? `<span class="cell-note">Vendor ${moneyHtml(r.vendor)}</span>`
        : `<a class="price-link empty" href="${CONFIG.ah(r.id)}" target="_blank" rel="noopener" title="No listing right now. Opens the live price page."><span class="pl-amt">no listing</span><span class="pl-ah" aria-hidden="true">AH<i>↗</i></span></a>`;
    const craftCell = !r.craft ? '<span class="cell-note">—</span>'
      : r.craft.complete ? `<span class="craft-cost">${moneyHtml(r.craft.perItem)}</span>`
      : '<span class="cell-note">missing prices</span>';
    return `<li class="crow v-${r.verdict}" tabindex="0" data-id="${r.id}" aria-label="${esc(r.name)}">
      <a class="cicon" href="${CONFIG.wowhead(r.id)}" target="_blank" rel="noopener" tabindex="-1">${img(r.icon, 36)}</a>
      <div class="cname"><a class="wh" href="${CONFIG.wowhead(r.id)}" target="_blank" rel="noopener">${esc(r.name)}</a><div class="cmeta">${meta}</div></div>
      <div class="cah" data-label="Auction house">${ahCell}</div>
      <div class="ccraft" data-label="Craft cost">${craftCell}</div>
      <div class="cverdict">${verdictHtml(r)}</div>
      ${r.craft ? breakdownHtml(r) : ""}
    </li>`;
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
      <div class="bd-head">${img(CONFIG.profIcons[r.prof] || "inv_misc_questionmark", 22)}<b>${esc(r.prof)}</b>${c.at ? `<span>skill ${c.at}</span>` : ""}<span>${k.min === k.max ? `makes ${k.min}` : `makes ${k.min}–${k.max}`} per craft</span></div>
      <table class="bd-table"><thead><tr><th>Reagent</th><th></th><th>Each</th><th>Total</th></tr></thead>
        <tbody>${lines}</tbody>
        <tfoot><tr class="bd-total"><td colspan="3">One craft</td><td class="bd-sum">${k.complete ? moneyHtml(k.perCraft) : "—"}</td></tr>${perItem}</tfoot>
      </table>
      ${compare}
      ${recipe}
    </div>`;
  }

  function render() {
    const list = $("[data-list]");
    const rows = data.list.map(analyse).filter((r) => {
      if (prefs.prof !== "All" && r.prof !== prefs.prof) return false;
      if (prefs.worth && !(r.verdict === "craft" || r.verdict === "craft-only")) return false;
      if (query && !r.name.toLowerCase().includes(query)) return false;
      return true;
    });
    const order = ["Alchemy", "Cooking", "Engineering", "Blacksmithing", "Leatherworking", "Tailoring", "Enchanting", "First Aid"];
    const groups = new Map();
    for (const r of rows) { if (!groups.has(r.prof)) groups.set(r.prof, []); groups.get(r.prof).push(r); }
    const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 90) - (order.indexOf(b) + 1 || 90) || (a === "Not craftable") - (b === "Not craftable"));
    const rank = { craft: 0, "craft-only": 1, even: 2, buy: 3, "buy-missing": 4, unknown: 5, none: 6 };
    const sorter = prefs.sort === "name"
      ? (a, b) => a.name.localeCompare(b.name)
      : (a, b) => rank[a.verdict] - rank[b.verdict] || b.pct - a.pct || a.name.localeCompare(b.name);
    if (!rows.length) { list.innerHTML = '<p class="raids-empty">Nothing matches. Clear the search or pick another profession.</p>'; return; }
    list.innerHTML = keys.map((k) => {
      const g = groups.get(k).sort(sorter);
      const worth = g.filter((r) => r.verdict === "craft" || r.verdict === "craft-only").length;
      return `<section class="craft-group">
        <h2 class="craft-group-head">${img(CONFIG.profIcons[k] || "inv_misc_bag_10", 26)}<span>${esc(k)}</span>
          <small>${g.length} item${g.length === 1 ? "" : "s"}${k !== "Not craftable" ? ` · ${worth} worth crafting` : ""}</small></h2>
        <div class="crow-head" aria-hidden="true"><span></span><span>Item</span><span>Auction house</span><span>Craft cost</span><span>Verdict</span></div>
        <ul class="craft-list">${g.map(rowHtml).join("")}</ul>
      </section>`;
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
    $("[data-footer]").innerHTML = `<p>Item icons and tooltips: <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>. Prices: ${esc(CONFIG.prices.label)}, <a href="https://umbralmarket.com/forever" target="_blank" rel="noopener">Data by Umbral Market</a>. "Craft it" means at least ${Math.round(CONFIG.craftAt * 100)}% cheaper than buying.</p>`;
  }

  // ------------------------------------------------------------------ events
  function bind() {
    $("[data-chips]").addEventListener("click", (e) => {
      const b = e.target.closest("[data-prof]"); if (!b) return;
      prefs.prof = b.dataset.prof; store.set(CONFIG.prefsKey, prefs); renderChips(); render();
    });
    const worth = $("[data-worth]"); worth.checked = prefs.worth;
    worth.addEventListener("change", () => { prefs.worth = worth.checked; store.set(CONFIG.prefsKey, prefs); render(); });
    const sort = $("[data-sort]"); sort.value = prefs.sort;
    sort.addEventListener("change", () => { prefs.sort = sort.value; store.set(CONFIG.prefsKey, prefs); render(); });
    $("[data-search]").addEventListener("input", (e) => { query = e.target.value.trim().toLowerCase(); render(); });
    // Tap or click a row (not a link) to pin its breakdown open; that's how phones see it.
    $("[data-list]").addEventListener("click", (e) => {
      if (e.target.closest("a")) return;
      const row = e.target.closest(".crow"); if (!row || !row.querySelector(".bd")) return;
      const open = !row.classList.contains("open");
      document.querySelectorAll(".crow.open").forEach((r) => r.classList.remove("open"));
      row.classList.toggle("open", open);
    });
    $("[data-list]").addEventListener("keydown", (e) => {
      if ((e.key === "Enter" || e.key === " ") && e.target.classList.contains("crow")) { e.preventDefault(); e.target.click(); }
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
    renderChips(); bind();
    render(); // without prices first, so the list shows straight away
    await loadPrices(Object.keys(data.items).map(Number));
    renderMeta(); render();
  }
  start();
})();
