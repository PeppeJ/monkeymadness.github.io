// Shared crafting maths for Craft or Buy and Raid Consumables, so both pages agree on what is cheaper.
//   data/recipes.json – recipes, reagents and vendor prices (rebuilt weekly from Wowhead by .github/workflows/recipes.yml)
// Prices come from the page (Umbral Market): pass a function that returns the AH price in copper for an item id.
window.MMCraft = (() => {
  "use strict";

  let loading = null;
  /** recipes.json, fetched once per page (Pages caches for 10 minutes, so the URL changes every 10). */
  function load(base = "../") {
    const bucket = Math.floor(Date.now() / 600000);
    loading ||= fetch(`${base}data/recipes.json?b=${bucket}`, { cache: "no-cache" })
      .then((r) => { if (!r.ok) throw new Error(`recipes.json: HTTP ${r.status}`); return r.json(); });
    return loading;
  }

  // Sold in unlimited supply by ordinary vendors even though Wowhead also lists them as drops:
  // Flash Powder (poison vendors), Refreshing Spring Water and Morning Glory Dew (food and drink vendors).
  const ALWAYS_SOLD = new Set([5140, 159, 8766]);

  /**
   * The one source tag used on every page: where a price comes from, as a small coloured uppercase pill.
   * how: "Vendor", "AH", "Crafted" (what unitCost returns), or "none".
   */
  function srcTag(how, title) {
    const key = { Vendor: "vendor", AH: "ah", Crafted: "crafted" }[how] || "none";
    const text = { vendor: "Vendor", ah: "AH", crafted: "Crafted", none: "No listing" }[key];
    return `<span class="src-tag ${key}"${title ? ` title="${String(title).replace(/"/g, "&quot;")}"` : ""}>${text}</span>`;
  }

  /** Pricing helpers bound to one recipes.json and one AH price lookup. */
  function calc(data, ahPrice) {
    const item = (id) => data.items[id] || { n: `Item ${id}`, i: "inv_misc_questionmark", src: [], buy: 0, sp: [] };
    // Wowhead lists a vendor for some herbs and drops that only a limited-stock NPC sells (or that
    // nobody really sells), so a vendor price only counts as "always available" for items that come
    // from vendors and aren't also dropped, gathered, mined or skinned (vials, spices, water...).
    const vendorPrice = (id) => { const it = item(id); return it.src?.includes(5) && it.buy > 0 ? it.buy : 0; };
    // A few of those also drop from mobs but are on every reagent, poison or food vendor all the same.
    const trustedVendor = (id) => { const s = item(id).src || []; return s.includes(5) && (ALWAYS_SOLD.has(+id) || ![2, 17, 19, 23].some((x) => s.includes(x))); };

    /**
     * How to get one of a reagent: anything every vendor sells always counts as Vendor (a dependable price, even if
     * a few AH listings undercut it), otherwise the AH, a limited-stock vendor, or (if none) crafting it.
     */
    function unitCost(id, depth = 0) {
      const ah = ahPrice(id), vendor = vendorPrice(id);
      if (vendor && trustedVendor(id)) return { value: vendor, how: "Vendor" };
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

    /**
     * Buy or craft one of this consumable?
     * verdict: "craft" (cheaper to craft), "buy" (cheaper on the AH), "craft-only" (not on the AH),
     *          "buy-missing" (some reagents have no price), "unknown" (neither), "none" (not craftable).
     */
    function compare(id) {
      const info = data.crafts[id] || null;
      const ah = ahPrice(id);
      const out = { id: +id, ah, info, craft: null, prof: "Not craftable", verdict: "none", saving: 0, pct: 0 };
      if (!info) return out;
      out.prof = data.professions[info.skill] || "Other";
      out.craft = craftCost(info.reagents, info.min, info.max);
      if (!out.craft.complete) { out.verdict = ah ? "buy-missing" : "unknown"; return out; }
      if (!ah) { out.verdict = "craft-only"; return out; }
      out.saving = ah - out.craft.perItem;
      out.pct = out.saving / ah;
      out.verdict = out.saving > 0 ? "craft" : "buy";
      return out;
    }

    return { item, vendorPrice, trustedVendor, unitCost, craftCost, compare };
  }

  return { load, calc, srcTag };
})();
