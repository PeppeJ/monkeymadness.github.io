// Fetches upcoming events from Raid-Helper and writes the public parts to data/events.json.
// Runs in GitHub Actions (.github/workflows/raid-events.yml). The API key comes from the
// RAIDHELPER_API_KEY repository secret and is never written anywhere.
//
// Run locally:  RAIDHELPER_API_KEY=... RAIDHELPER_SERVER_ID=... node scripts/fetch-raid-events.mjs

import { readFile, writeFile, mkdir } from "node:fs/promises";

const KEY = (process.env.RAIDHELPER_API_KEY || "").trim();
const SERVER = (process.env.RAIDHELPER_SERVER_ID || "").trim();
const CHANNEL = (process.env.RAIDHELPER_CHANNEL_ID || "").trim();
const OUT = "data/events.json";
const DAYS_AHEAD = Number(process.env.RAIDHELPER_DAYS_AHEAD || 45);
const HOURS_BACK = 12; // keep raids that are running right now

if (!KEY) fail("RAIDHELPER_API_KEY is not set. Add it under Settings → Secrets and variables → Actions.");
if (!/^\d+$/.test(SERVER)) fail("RAIDHELPER_SERVER_ID must be the numeric Discord server ID.");

const now = Math.floor(Date.now() / 1000);
const events = [];
let page = 1, pages = 1;

do {
  const headers = {
    Authorization: KEY,
    Page: String(page),
    StartTimeFilter: String(now - HOURS_BACK * 3600),
    EndTimeFilter: String(now + DAYS_AHEAD * 86400),
  };
  if (CHANNEL) headers.ChannelFilter = CHANNEL;

  const res = await fetch(`https://raid-helper.xyz/api/v4/servers/${SERVER}/events`, { headers });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) fail(`Raid-Helper refused the API key (HTTP ${res.status}). Run /apikey in Discord and update the secret.`);
    fail(`Raid-Helper answered HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  let body;
  try { body = JSON.parse(text); } catch { fail(`Raid-Helper sent something that isn't JSON: ${text.slice(0, 200)}`); }

  for (const e of body.postedEvents || []) events.push(clean(e));
  pages = Number(body.pages) || 1;
  page++;
} while (page <= pages && page <= 10);

events.sort((a, b) => a.start - b.start);

// Only write (and so only commit) when something changed.
let previous = null;
try { previous = JSON.parse(await readFile(OUT, "utf8")); } catch {}
if (previous && previous.updated && JSON.stringify(previous.events) === JSON.stringify(events)) {
  console.log(`No change (${events.length} events).`);
  process.exit(0);
}

await mkdir("data", { recursive: true });
await writeFile(OUT, JSON.stringify({
  updated: new Date().toISOString(),
  serverId: SERVER,
  events,
}, null, 2) + "\n");
console.log(`Wrote ${events.length} events to ${OUT}.`);

// ---------------------------------------------------------------------------

function clean(e) {
  const channelId = String(e.channelId || "");
  return {
    id: String(e.id),
    title: tidy(e.title) || "Raid",
    description: tidy(e.description).slice(0, 600),
    start: num(e.startTime),
    end: num(e.endTime),
    close: num(e.closeTime),
    leader: tidy(e.leaderName),
    signUps: num(e.signUpCount) ?? 0,
    color: color(e.color),
    image: /^https:\/\//.test(e.imageUrl || "") ? e.imageUrl : null,
    softres: e.softresId ? String(e.softresId) : null,
    url: channelId ? `https://discord.com/channels/${SERVER}/${channelId}/${e.id}` : null,
  };
}

// Strip Discord-only markup: custom emoji, user/role/channel mentions. Keep <t:…> timestamps for the page to format.
function tidy(s) {
  return String(s || "")
    .replace(/<a?:\w+:\d+>/g, "")
    .replace(/<(@[!&]?|#)\d+>/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function color(c) {
  if (!c) return null;
  const s = String(c).trim();
  if (/^#?[0-9a-f]{6}$/i.test(s)) return s.startsWith("#") ? s : "#" + s;
  const m = s.match(/(\d{1,3})\D+(\d{1,3})\D+(\d{1,3})/);
  if (m) return "#" + m.slice(1).map(x => Math.min(255, +x).toString(16).padStart(2, "0")).join("");
  return null;
}

function fail(msg) {
  console.error(msg);
  process.exit(1);
}
