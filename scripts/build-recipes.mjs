// Builds data/recipes.json for the Crafting page: for every item on the Guild Items tab of the
// guild sheet, which profession makes it, the reagents, how many one craft makes, the skill level,
// and the recipe item that teaches it (with its vendor price). Reagents that are crafted themselves
// get their own reagent list too, so the page can price them when the auction house has none.
//
// Source: Wowhead's WoW Forever item XML and spell pages. Runs in GitHub Actions
// (.github/workflows/recipes.yml), politely: one request at a time with a pause in between.
//
// Run locally:  node scripts/build-recipes.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";

const SHEET = "1hnTiqvFfyibjPcZAKCAZOb4QpB_LOfpgzJ2drLHuQkY";
const ITEMS_TAB = "Guild Items";
const WH = "https://www.wowhead.com/forever";
const OUT = "data/recipes.json";
const PAUSE_MS = 700;
const MAX_DEPTH = 3; // consumable → reagent → sub-reagent
// Vendors that sell an item in bundles: Wowhead's buy price is for the whole bundle, the page needs one item.
const VENDOR_BUNDLE = { 21177: 20 }; // Symbol of Kings: 20 for 30s

const PROFESSIONS = {
  171: "Alchemy", 185: "Cooking", 202: "Engineering", 164: "Blacksmithing", 165: "Leatherworking",
  197: "Tailoring", 333: "Enchanting", 129: "First Aid", 186: "Mining", 182: "Herbalism", 356: "Fishing",
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let requests = 0;

async function get(url, tries = 4) {
  for (let attempt = 1; attempt <= tries; attempt++) {
    if (requests++) await sleep(PAUSE_MS);
    const res = await fetch(url, { headers: { "User-Agent": "MonkeyMadnessGuildSite/1.0 (+https://raid.peppej.se)" } });
    if (res.ok) return res.text();
    if (res.status === 404) return "";
    console.warn(`HTTP ${res.status} for ${url}, waiting before retry ${attempt}`);
    await sleep(15000 * attempt);
  }
  throw new Error(`Gave up on ${url}`);
}

// ---------------------------------------------------------------------------- the item list
// Column B is the item; column G ("Turn in") lists a quest reward's turn-in items as "3 Snickerfang Jowl (8391), ..."
// (ending in "→ 3" when one turn-in gives 3).
// Those are fetched too (name, icon) so Raid Consumables can show them, but they don't join the Craft or Buy list.
async function sheetItemIds() {
  const url = `https://docs.google.com/spreadsheets/d/${SHEET}/gviz/tq?tqx=out:csv&headers=1&sheet=${encodeURIComponent(ITEMS_TAB)}&range=A:G`;
  const csv = await (await fetch(url)).text();
  const ids = [], turnIn = [];
  for (const line of csv.split(/\r?\n/).slice(1)) {
    const cells = line.match(/"((?:[^"]|"")*)"/g)?.map((c) => c.slice(1, -1).replace(/""/g, '"')) || [];
    const id = Number(cells[1]);
    if (Number.isInteger(id) && id > 0) ids.push(id);
    for (const [, t] of (cells[6] || "").matchAll(/\((\d+)\)/g)) turnIn.push(Number(t));
  }
  if (!ids.length) throw new Error("No item IDs found on the Guild Items tab. Is the sheet shared with 'Anyone with the link'?");
  return { ids: [...new Set(ids)], turnIn: [...new Set(turnIn)] };
}

// ---------------------------------------------------------------------------- Wowhead parsing
const cdata = (s) => (s || "").replace(/^\s*<!\[CDATA\[/, "").replace(/\]\]>\s*$/, "");
const tag = (xml, name) => cdata((xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1]);
const attr = (s, name) => (s.match(new RegExp(`\\b${name}="([^"]*)"`)) || [])[1] || "";
const looseJson = (s) => { try { return JSON.parse("{" + s + "}"); } catch { return {}; } };

const items = {};
async function item(id, depth = 0) {
  if (items[id]) return items[id];
  const xml = await get(`${WH}/item=${id}&xml`);
  if (!xml.includes("<item")) { items[id] = { n: `Item ${id}`, i: "inv_misc_questionmark", q: 1, src: [], buy: 0, st: 0, sp: [] }; return items[id]; }
  const json = looseJson(tag(xml, "json"));
  const eq = looseJson(tag(xml, "jsonEquip"));
  const tooltip = tag(xml, "htmlTooltip");
  const spells = [...xml.matchAll(/<spell [^>]*>[\s\S]*?<\/spell>|<spell [^>]*\/>/g)].map(([s]) => ({
    id: +attr(s, "id"),
    min: +attr(s, "minCount") || 1,
    max: +attr(s, "maxCount") || +attr(s, "minCount") || 1,
    reagents: [...s.matchAll(/<reagent [^>]*\/>/g)].map(([r]) => [+attr(r, "id"), +attr(r, "count") || 1]),
  })).filter((s) => s.reagents.length);
  const o = items[id] = {
    n: tag(xml, "name") || `Item ${id}`,
    i: tag(xml, "icon") || "inv_misc_questionmark",
    q: +attr(xml.match(/<quality[^>]*>/)?.[0] || "", "id") || 1,
    src: json.source || [],               // 1 crafted, 2 drop, 4 quest, 5 vendor ...
    buy: Math.round((eq.buyprice || 0) / (VENDOR_BUNDLE[id] || 1)), // vendor price of one, in copper
    st: +(tooltip.match(/Max Stack: (\d+)/)?.[1] || 0) || 1,
    c: json.classs ?? null,               // item class and subclass, for grouping on the page
    sc: json.subclass ?? null,
    sp: spells.map((s) => [s.id, s.min, s.max, s.reagents]),
  };
  if (eq.reqskill) { o.rs = eq.reqskill; o.rr = eq.reqskillrank || 0; } // recipe items: profession and skill
  // Profession per creating spell, from the item's "sourcemore" (skill line).
  for (const sm of json.sourcemore || []) if (sm.t === 6 && sm.s) (o.sk ||= {})[sm.ti] = sm.s;
  if (depth < MAX_DEPTH) for (const s of spells) for (const [rid] of s.reagents) await item(rid, depth + 1);
  return o;
}

// Wowhead blocks its spell pages for some networks (GitHub's included). Then we fall back to
// data/recipe-sources.json, which lists the recipe item for every craft we already know.
let known = {};
try { known = JSON.parse(await readFile("data/recipe-sources.json", "utf8")).spells || {}; } catch {}
let spellPagesBlocked = false;
const missingSources = [];

const spells = {};
async function spell(id) {
  if (spells[id]) return spells[id];
  const k0 = known[id];
  let html = "";
  if (!spellPagesBlocked) {
    try { html = await get(`${WH}/spell=${id}`, 2); }
    catch { spellPagesBlocked = true; console.warn("Wowhead is blocking spell pages here; using data/recipe-sources.json."); }
  }
  if (!html.includes("g_spells")) {
    if (!k0) missingSources.push(id);
    return spells[id] = { skill: k0?.skill || 0, at: k0?.at || 0, trainer: !!k0?.trainer, taught: k0?.recipe ? [k0.recipe] : [] };
  }
  const k = html.indexOf(`$.extend(g_spells[${id}]`);
  let s = {};
  if (k >= 0) {
    const m = html.slice(k).match(/^\$\.extend\(g_spells\[\d+\], (\{[\s\S]*?\})\);/);
    try { s = JSON.parse(m[1].replace(/([,{])([a-zA-Z_]+):/g, '$1"$2":')); } catch { s = {}; }
  }
  let taught = [];
  const tb = html.match(/id: 'taught-by-item'[\s\S]*?data: (\[[\s\S]*?\])\}\);/);
  try { taught = JSON.parse(tb[1]).map((x) => x.id); } catch {}
  return spells[id] = {
    skill: (s.skill || [])[0] || 0,
    at: s.learnedat || 0,
    trainer: /id: 'taught-by-npc'/.test(html),
    taught,
  };
}

// ---------------------------------------------------------------------------- build
const { ids, turnIn } = await sheetItemIds();
console.log(`${ids.length} items on the Guild Items tab.`);

const crafts = {};
for (const id of ids) {
  const it = await item(id);
  // Several spells can make the same item; keep the one with a profession, fewest reagents first.
  let best = null;
  for (const [sid, min, max, reagents] of it.sp) {
    const sp = await spell(sid);
    const skill = sp.skill || it.sk?.[sid] || 0;
    if (!PROFESSIONS[skill]) continue;
    const c = { spell: sid, skill, at: sp.at, min, max, reagents, recipe: sp.taught[0] || null, trainer: sp.trainer && !sp.taught.length };
    if (!best || reagents.length < best.reagents.length) best = c;
  }
  if (best) {
    if (best.recipe) {
      const r = await item(best.recipe, MAX_DEPTH);
      if (!best.at && r.rr) best.at = r.rr;
    }
    crafts[id] = best;
  }
  console.log(`${it.n}: ${best ? `${PROFESSIONS[best.skill]} ${best.at || ""}` : "not craftable"}`);
}

for (const id of turnIn) await item(id, MAX_DEPTH); // quest turn-in items: name and icon only

const body = { source: "Wowhead (WoW Forever)", professions: PROFESSIONS, list: ids, crafts, items };
let previous = null;
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch {}
if (previous) {
  const { updated, ...rest } = previous;
  if (JSON.stringify(rest) === JSON.stringify(body)) { console.log("Recipes unchanged."); process.exit(0); }
}
await mkdir("data", { recursive: true });
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), ...body }) + "\n");
if (missingSources.length) console.warn(`No recipe info for spells ${missingSources.join(", ")}. Add them to data/recipe-sources.json.`);
console.log(`Wrote ${OUT}: ${Object.keys(crafts).length} craftable of ${ids.length}, ${Object.keys(items).length} items, ${requests} requests.`);
