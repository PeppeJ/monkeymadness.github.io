// Shared guild data for the Professions, Craft or Buy and Raid Consumables pages.
//   data/guild.json          – roster and profession levels from the armory (Guild workflow, daily)
//   data/known-recipes.json  – who knows which recipe, from the Recipe Registry addon (Recipe Registry workflow)
//   data/recipe-names.json   – names and icons for those recipes
window.MMGuild = (() => {
  "use strict";

  const PROF_ICONS = {
    Alchemy: "trade_alchemy", Blacksmithing: "trade_blacksmithing", Cooking: "inv_misc_food_15",
    Enchanting: "trade_engraving", Engineering: "trade_engineering", "First Aid": "spell_holy_sealofsacrifice",
    Fishing: "trade_fishing", Herbalism: "spell_nature_naturetouchgrow", Leatherworking: "inv_misc_armorkit_17",
    Mining: "trade_mining", Skinning: "inv_misc_pelt_wolf_01", Tailoring: "trade_tailoring",
  };
  const CRAFTING = ["Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Leatherworking", "Tailoring", "Cooking", "First Aid"];
  const CLASS_COLORS = {
    warrior: "#C69B6D", paladin: "#F48CBA", hunter: "#AAD372", rogue: "#FFF468", priest: "#E8E8E8",
    shaman: "#0070DD", mage: "#3FC7EB", warlock: "#8788EE", druid: "#FF7C0A",
  };
  const RANKS = ["Guild Master", "Officer", "Member", "Member", "Initiate"];
  const MIN_SKILL = 225; // the Professions page lists people at or above this in a profession

  const bucket = () => Math.floor(Date.now() / 600000); // Pages caches for 10 minutes
  const get = (path) => fetch(`${path}?b=${bucket()}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);

  let loading = null;
  function load(base = "../") {
    loading ||= Promise.all([get(`${base}data/guild.json`), get(`${base}data/known-recipes.json`), get(`${base}data/recipe-names.json`)])
      .then(([guild, known, names]) => {
        guild ||= { members: [] }; known ||= { members: {} }; names ||= {};
        const bySlugName = new Map(guild.members.map((m) => [m.name.toLowerCase(), m]));
        // recipe id -> [{ name, prof, skill, member }]
        const crafters = new Map();
        for (const [name, profs] of Object.entries(known.members || {})) {
          const member = bySlugName.get(name.toLowerCase()) || null;
          for (const [prof, p] of Object.entries(profs)) {
            const skill = member?.professions.find((x) => x.name === prof)?.skill || p.skill || 0;
            for (const id of p.recipes || []) {
              if (!crafters.has(id)) crafters.set(id, []);
              crafters.get(id).push({ name, prof, skill, member });
            }
          }
        }
        for (const list of crafters.values()) list.sort((a, b) => b.skill - a.skill || a.name.localeCompare(b.name));
        return { guild, known, names, crafters };
      });
    return loading;
  }

  /** Copy text (a "/w Name " whisper) to the clipboard; resolves to true when it worked. */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {
      const t = Object.assign(document.createElement("textarea"), { value: text }); t.style.cssText = "position:fixed;opacity:0";
      document.body.append(t); t.select(); let ok = false; try { ok = document.execCommand("copy"); } catch {} t.remove(); return ok;
    }
  }
  /** Show "Copied!" on a [data-copy] button after copying its text. */
  function copyFrom(btn) {
    copyText(btn.dataset.copy).then((ok) => {
      btn.dataset.copied = ok ? "Copied!" : "Couldn't copy";
      btn.classList.add("copied"); clearTimeout(btn._t); btn._t = setTimeout(() => btn.classList.remove("copied"), 1400);
    });
  }
  /** A search box value split into terms: "Elixir of the Mongoose, Elixir of Sages" matches either name. */
  const searchTerms = (q) => String(q || "").toLowerCase().split(",").map((t) => t.trim()).filter(Boolean);
  const matchesAny = (text, terms) => { const t = String(text).toLowerCase(); return terms.some((x) => t.includes(x)); };

  return { load, PROF_ICONS, CRAFTING, CLASS_COLORS, RANKS, MIN_SKILL, copyText, copyFrom, searchTerms, matchesAny };
})();
