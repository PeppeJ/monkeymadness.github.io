// Imports the Recipe Registry addon's saved data (RecipeRegistry_Forever.lua from the WoW folder:
// WTF/Account/<account>/SavedVariables/) into data/known-recipes.json: who knows which recipe.
// Then looks up names and icons for any recipe we haven't seen before (data/recipe-names.json).
//
// The raw .lua file is uploaded to raw/ (by hand on GitHub, or by scripts/sync-recipe-registry.ps1);
// .github/workflows/recipe-registry.yml runs this script and then deletes the raw file again.
//
// Run locally:  node scripts/import-recipe-registry.mjs raw/RecipeRegistry_Forever.lua

import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";

const GUILD = "Monkey Madness";
const OUT = "data/known-recipes.json";
const NAMES = "data/recipe-names.json";
const PAUSE_MS = 250;

// ---------------------------------------------------------------- a small Lua table reader
function parseLua(src) {
  const re = /\s*(?:(--\[\[[\s\S]*?\]\]|--[^\n]*)|("(?:\\.|[^"\\])*")|(-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?)|([{}[\]=,;])|(true|false|nil)\b|([A-Za-z_]\w*))/y;
  const toks = [];
  re.lastIndex = 0;
  while (re.lastIndex < src.length) {
    const start = re.lastIndex;
    const m = re.exec(src);
    if (!m) { if (src.slice(start).trim() === "") break; throw new Error(`Unexpected text at ${start}: ${src.slice(start, start + 40)}`); }
    if (m[1]) continue;
    if (m[2] !== undefined) toks.push(["s", JSON.parse(m[2].replace(/\\(\d{1,3})/g, (_, d) => "\\u" + Number(d).toString(16).padStart(4, "0")).replace(/\\'/g, "'"))]);
    else if (m[3] !== undefined) toks.push(["n", Number(m[3])]);
    else if (m[4]) toks.push(["p", m[4]]);
    else if (m[5]) toks.push(["k", m[5] === "true" ? true : m[5] === "false" ? false : null]);
    else if (m[6]) toks.push(["i", m[6]]);
  }
  let i = 0;
  const is = (t, v) => toks[i] && toks[i][0] === t && toks[i][1] === v;
  function value() {
    if (is("p", "{")) return table();
    return toks[i++][1];
  }
  function table() {
    i++;
    const out = {};
    let n = 1;
    while (!is("p", "}")) {
      if (is("p", "[")) { i++; const k = value(); i += 2; out[k] = value(); }
      else if (toks[i][0] === "i" && toks[i + 1] && toks[i + 1][1] === "=") { const k = toks[i][1]; i += 2; out[k] = value(); }
      else out[n++] = value();
      if (is("p", ",") || is("p", ";")) i++;
    }
    i++;
    return out;
  }
  const result = {};
  while (i < toks.length) { const name = toks[i][1]; i += 2; result[name] = value(); }
  return result;
}

// ---------------------------------------------------------------- import
const input = process.argv[2] || (await readdir("raw").catch(() => [])).filter((f) => /^RecipeRegistry.*\.lua$/i.test(f)).map((f) => `raw/${f}`)[0];
if (!input) { console.log("No Recipe Registry file to import."); process.exit(0); }

const db = parseLua(await readFile(input, "utf8")).RecipeRegistryDB;
const guild = db?.global?.guilds?.[GUILD];
if (!guild?.members) throw new Error(`No "${GUILD}" guild data in ${input}. Is it the WoW Forever RecipeRegistry file?`);

let known = { members: {} };
try { known = JSON.parse(await readFile(OUT, "utf8")); } catch {}

let changed = 0;
for (const [name, m] of Object.entries(guild.members)) {
  if (m.guildStatus && m.guildStatus !== "active") continue;
  const into = known.members[name] ||= {};
  for (const [prof, p] of Object.entries(m.professions || {})) {
    const recipes = Object.keys(p.recipes || {}).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
    const updatedAt = p.lastUpdatedAt || 0;
    const old = into[prof];
    // Keep whichever copy is newer; uploads from different people can carry different ages.
    if (old && (old.updatedAt || 0) > updatedAt) continue;
    const next = { updatedAt, count: recipes.length, recipes };
    if (p.skillRank > 0) next.skill = p.skillRank;   // only known for the uploader's own characters
    if (JSON.stringify(old) !== JSON.stringify(next)) { into[prof] = next; changed++; }
  }
  for (const prof of Object.keys(m.droppedProfessions || {})) if (into[prof]) { delete into[prof]; changed++; }
}
console.log(`${Object.keys(guild.members).length} members in the file, ${changed} profession lists changed.`);

// ---------------------------------------------------------------- names and icons for recipes
let names = {};
try { names = JSON.parse(await readFile(NAMES, "utf8")); } catch {}
const wanted = new Set();
for (const profs of Object.values(known.members)) for (const p of Object.values(profs)) for (const id of p.recipes) wanted.add(id);
const missing = [...wanted].filter((id) => !names[id]);
console.log(`${missing.length} recipe names to look up.`);
for (const id of missing) {
  // Positive IDs are the crafted item, negative ones are spells (enchants).
  const url = id > 0 ? `https://nether.wowhead.com/forever/tooltip/item/${id}` : `https://nether.wowhead.com/forever/tooltip/spell/${-id}`;
  try {
    await new Promise((r) => setTimeout(r, PAUSE_MS));
    const res = await fetch(url, { headers: { "User-Agent": "MonkeyMadnessGuildSite/1.0 (+https://raid.peppej.se)" } });
    if (!res.ok) { console.warn(`${id}: HTTP ${res.status}`); continue; }
    const j = await res.json();
    if (j?.name) names[id] = { n: j.name, i: j.icon || "inv_misc_questionmark", q: j.quality ?? 1 };
  } catch (e) { console.warn(`${id}: ${e.message}`); }
}

await mkdir("data", { recursive: true });
known.updated = new Date().toISOString();
known.source = "Recipe Registry addon";
await writeFile(OUT, JSON.stringify(known) + "\n");
await writeFile(NAMES, JSON.stringify(Object.fromEntries(Object.entries(names).sort((a, b) => a[0] - b[0]))) + "\n");
console.log(`Wrote ${OUT} (${Object.keys(known.members).length} members) and ${NAMES} (${Object.keys(names).length} names).`);
