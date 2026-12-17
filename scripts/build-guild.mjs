// Builds data/guild.json: every guild member with class, level, rank and profession skill levels,
// read from the WoW Forever armory (the same data the armory website shows).
// Runs in GitHub Actions (.github/workflows/guild.yml).
//
// Run locally:  node scripts/build-guild.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";

const GUILD = { nameSlug: "monkey-madness", region: "eu" };
const SITE = "https://worldofwarcraft.blizzard.com";
const ARMORY = `${SITE}/en-gb/forever/eu/armory`;
const OUT = "data/guild.json";
const PAUSE_MS = 800;
// Persisted GraphQL query the armory's guild page uses for its roster. Blizzard can change it when
// they update the armory; the error message below says where to find the new one.
const ROSTER_QUERY_HASH = "5f32b85faa248d321a08645d470fb38b82be64b9abd8b5b5fd2816620546794b";

const UA = { "User-Agent": "MonkeyMadnessGuildSite/1.0 (+https://raid.peppej.se)" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function roster() {
  const res = await fetch(`${SITE}/graphql`, {
    method: "POST",
    headers: { ...UA, "content-type": "application/json", origin: SITE, referer: `${ARMORY}/guild/${GUILD.nameSlug}/` },
    body: JSON.stringify({
      operationName: "GetGuildRoster",
      variables: { guild: GUILD, showMessageOfTheDay: false, showRoles: false },
      extensions: { persistedQuery: { version: 1, sha256Hash: ROSTER_QUERY_HASH } },
    }),
  });
  const json = await res.json().catch(() => ({}));
  const list = json?.data?.Guild?.roster;
  if (!Array.isArray(list)) {
    throw new Error(`Armory roster query failed (HTTP ${res.status}): ${JSON.stringify(json).slice(0, 300)}\n` +
      "If it says PersistedQueryNotFound, Blizzard changed the armory: update ROSTER_QUERY_HASH from the guild page's GetGuildRoster documentId.");
  }
  return list;
}

/** Pull the "professions" object out of a character page's embedded JSON. */
function professionsFrom(html) {
  const k = html.indexOf('"professions":{');
  if (k < 0) return null;
  let i = k + '"professions":'.length, depth = 0, inStr = false;
  const start = i;
  for (; i < html.length; i++) {
    const ch = html[i];
    if (inStr) { if (ch === "\\") i++; else if (ch === '"') inStr = false; continue; }
    if (ch === '"') inStr = true;
    else if (ch === "{") depth++;
    else if (ch === "}") { depth--; if (!depth) break; }
  }
  try { return JSON.parse(html.slice(start, i + 1)); } catch { return null; }
}

function flatten(p) {
  const out = [];
  for (const [kind, list] of [["primary", p?.primaries], ["secondary", p?.secondaries]]) {
    for (const prof of list || []) {
      const tier = (prof.tiers || []).reduce((a, t) => ((t.skillPoints || 0) > (a?.skillPoints || 0) ? t : a), null) || {};
      out.push({ id: prof.id, name: prof.name, kind, skill: tier.skillPoints || 0, max: tier.maxSkillPoints || 0 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
const list = await roster();
console.log(`${list.length} members in the roster.`);

let previous = {};
try { for (const m of JSON.parse(await readFile(OUT, "utf8")).members || []) previous[m.slug] = m; } catch {}

const members = [];
let failed = 0;
for (const { rank, character: c } of list) {
  const slug = (c.url || "").split("/").pop() || [c.name, c.surname].filter(Boolean).join("-").toLowerCase();
  const name = [c.name, c.surname].filter(Boolean).join(" ");
  let professions = null;
  try {
    await sleep(PAUSE_MS);
    const res = await fetch(`${ARMORY}/character/${encodeURIComponent(slug)}`, { headers: UA });
    if (res.ok) professions = flatten(professionsFrom(await res.text()));
    else console.warn(`${name}: HTTP ${res.status}`);
  } catch (e) { console.warn(`${name}: ${e.message}`); }
  if (!professions) { failed++; professions = previous[slug]?.professions || []; } // keep the last known levels
  members.push({
    name, slug, level: c.level, rank: rank?.rankId ?? null,
    class: c.class?.name || "", classSlug: c.class?.slug || "", race: c.race?.name || "",
    professions,
  });
  console.log(`${name}: ${professions.map((p) => `${p.name} ${p.skill}`).join(", ") || "none"}`);
}
if (failed > list.length / 2) throw new Error(`${failed} of ${list.length} character pages failed; not overwriting ${OUT}.`);

members.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || a.name.localeCompare(b.name));
const body = { guild: "Monkey Madness", source: "WoW Forever armory", members };
try {
  const { updated, ...rest } = JSON.parse(await readFile(OUT, "utf8"));
  if (JSON.stringify(rest) === JSON.stringify(body)) { console.log("No change."); process.exit(0); }
} catch {}
await mkdir("data", { recursive: true });
await writeFile(OUT, JSON.stringify({ updated: new Date().toISOString(), ...body }, null, 1) + "\n");
console.log(`Wrote ${OUT}: ${members.length} members (${failed} pages failed and kept old data).`);
