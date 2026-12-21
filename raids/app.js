/* Raid Strategy for WoW Forever.
 * Reads the "Raid Strategy" tab of the guild's Google Sheet (falls back to snapshot.json) and shows a raid picker
 * (#/) and one page per raid (#/<raid>, #/<raid>/<boss>). Each boss lists its abilities and the tips for the
 * spec picked in the toolbar: tips for everyone, the spec's role, its class and the spec itself. "Show all" shows
 * every tip with a tag saying who it's for.
 *
 * Sheet columns: Raid | Boss | For | Name | Text | Timer | Icon | Link (one row per line on the page).
 *   For = Summary | Setup | Info | Ability | Bring | Loot | Map, or who a tip is for:
 *         Everyone, a role (Tank, Healer, Melee, Ranged, Caster, DPS), a class (Mage) or a spec (Frost Mage, Holy
 *         Paladin), several comma-separated ("Mage, Hunter"). A tip is hidden from anyone it isn't for.
 *   Name = the ability a tip belongs under (optional), an ability's / item's name, or an Info line's label.
 *   Text can hold **bold** and {Mage, Priest: a part only those classes see}.
 *   A row with an empty Boss describes the raid itself.
 */
(() => {
  "use strict";

  const CONFIG = {
    sheetId: "1hnTiqvFfyibjPcZAKCAZOb4QpB_LOfpgzJ2drLHuQkY",
    tab: "Raid Strategy",
    itemsTab: "Guild Items",
    snapshotUrl: "snapshot.json",
    itemsSnapshotUrl: "../consumables/snapshot.json",
    icon: (name) => `https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`,
    wowheadSearch: (q) => `https://www.wowhead.com/forever/search?q=${encodeURIComponent(q)}`,
    keys: {
      spec: "raid-strategy:spec:v1",            // "all" or "role/spec"
      sharedSpec: "raid-consumables:spec:v1",   // the spec picked on Raid Consumables ("role/spec")
    },
  };

  // Specs, in the same roles and with the same slugs as Raid Consumables, so the picked spec carries over.
  // words: everything a "For" entry may call this spec by (class, talent trees, nicknames, role words).
  const ROLES = [
    { name: "Tanks", words: "tank", icon: "ability_warrior_defensivestance", specs: [
      ["Protection Warrior", "warrior", "protection prot", "ability_warrior_defensivestance"],
      ["Feral Druid (Bear)", "druid", "feral bear", "ability_racial_bearform"],
      ["Protection Paladin", "paladin", "protection prot", "spell_holy_devotionaura"]] },
    { name: "Healers", words: "healer heal healing", icon: "spell_holy_flashheal", specs: [
      ["Holy & Discipline Priest", "priest", "holy discipline disc", "spell_holy_powerwordshield"],
      ["Holy Paladin", "paladin", "holy", "spell_holy_holybolt"],
      ["Restoration Druid", "druid", "restoration resto", "spell_nature_healingtouch"],
      ["Restoration Shaman", "shaman", "restoration resto", "spell_nature_magicimmunity"]] },
    { name: "Melee DPS", words: "melee dps", icon: "ability_dualwield", specs: [
      ["Arms & Fury Warrior", "warrior", "arms fury", "ability_warrior_innerrage"],
      ["Rogue", "rogue", "assassination combat subtlety", "classicon_rogue"],
      ["Feral Druid (Cat)", "druid", "feral cat", "ability_druid_catform"],
      ["Retribution Paladin", "paladin", "retribution ret", "spell_holy_auraoflight"],
      ["Enhancement Shaman", "shaman", "enhancement enh", "spell_nature_lightningshield"]] },
    { name: "Caster DPS", words: "ranged caster dps", icon: "spell_fire_flamebolt", specs: [
      ["Mage", "mage", "arcane fire frost", "classicon_mage"],
      ["Warlock", "warlock", "affliction demonology destruction", "classicon_warlock"],
      ["Shadow Priest", "priest", "shadow", "spell_shadow_shadowwordpain"],
      ["Balance Druid", "druid", "balance moonkin boomkin", "spell_nature_starfall"],
      ["Elemental Shaman", "shaman", "elemental ele", "spell_nature_lightning"]] },
    { name: "Ranged DPS", words: "ranged dps", icon: "ability_marksmanship", specs: [
      ["Beast Mastery & Marksmanship Hunter", "hunter", "beast mastery marksmanship bm mm", "ability_hunter_beasttaming"],
      ["Survival Hunter", "hunter", "survival", "ability_hunter_swiftstrike"]] },
  ];
  const CLASS_COLORS = { warrior: "#C69B6D", paladin: "#F48CBA", hunter: "#AAD372", rogue: "#FFF468", priest: "#E8E8E8",
    shaman: "#0070DD", mage: "#3FC7EB", warlock: "#8788EE", druid: "#FF7C0A" };
  // Icons for the tags on a tip, by the word that names who it's for.
  const WORD_ICONS = { tank: "ability_warrior_defensivestance", healer: "spell_holy_flashheal", heal: "spell_holy_flashheal",
    melee: "ability_dualwield", ranged: "ability_marksmanship", caster: "spell_fire_flamebolt", dps: "ability_warrior_innerrage" };
  const EVERYONE = new Set(["everyone", "all", "raid", "everybody"]);
  const KINDS = new Set(["summary", "setup", "info", "ability", "bring", "loot", "map"]);

  // ------------------------------------------------------------------ helpers
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const norm = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");
  const slug = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  const iconName = (s) => String(s || "").trim().replace(/^.*\//, "").replace(/\.(jpg|png)$/i, "").toLowerCase();
  const QMARK = CONFIG.icon("inv_misc_questionmark");
  const img = (name, size, cls = "") => `<img${cls ? ` class="${cls}"` : ""} src="${esc(CONFIG.icon(name || "inv_misc_questionmark"))}" alt="" width="${size}" height="${size}" loading="lazy" onerror="this.onerror=null;this.src='${QMARK}'">`;
  const store = {
    get(k, d = null) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const isUrl = (s) => /^https:\/\//i.test(String(s || "").trim());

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
    return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, String(r[i] ?? "").trim()])))
      .filter((o) => Object.values(o).some(Boolean));
  }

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
    const snapshot = async () => {
      const snap = await (await fetch(CONFIG.snapshotUrl, { cache: "no-cache" })).json();
      return { rows: snap.rows, source: "snapshot", generated: snap.generated };
    };
    try {
      const rows = await fetchTab(CONFIG.tab, "A:H");
      const head = (rows[0] || []).map(norm);
      if (rows.length < 2 || !head.includes("raid") || !head.includes("for")) throw new Error("unexpected columns");
      return { rows, source: "live" };
    } catch (err) {
      console.info("Using the saved snapshot (Google Sheet not reachable):", err.message);
      return snapshot();
    }
  }

  /** Item icons from the Guild Items tab, so "Bring" lines can show the item's icon. */
  async function loadItems() {
    let rows;
    try { rows = await fetchTab(CONFIG.itemsTab, "A:F"); if (!(rows[0] || []).map(norm).includes("item id")) throw new Error("columns"); }
    catch { try { rows = (await (await fetch(CONFIG.itemsSnapshotUrl, { cache: "no-cache" })).json()).items; } catch { rows = []; } }
    return new Map(toObjects(rows).filter((o) => o.item).map((o) => [norm(o.item), { icon: iconName(o.icon), id: o["item id"] }]));
  }

  // ------------------------------------------------------------------ who a tip is for
  const singular = (w) => (w.length > 3 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w);
  const words = (s) => norm(s).replace(/[^a-z0-9 ]+/g, " ").split(" ").filter(Boolean).map(singular);
  const SPECS = ROLES.flatMap((r) => r.specs.map(([name, cls, aliases, icon]) => ({
    name, cls, icon, role: r, slug: `${slug(r.name)}/${slug(name)}`,
    words: new Set(words(`${name} ${cls} ${aliases} ${r.words}`)),
  })));
  const CLASSES = Object.keys(CLASS_COLORS);

  /** "Mage, Frost Mage, Healer" → [{ label, words, everyone, cls }] */
  function parseFor(s) {
    return String(s || "").split(/[,;/]|\band\b/i).map((t) => t.trim()).filter(Boolean).map((label) => {
      const w = words(label);
      return { label, words: w, everyone: w.some((x) => EVERYONE.has(x)), cls: CLASSES.find((c) => w.includes(c)) || "" };
    });
  }
  const tokenMatches = (tok, spec) => tok.everyone || (tok.words.length > 0 && tok.words.every((w) => spec.words.has(w)));
  const forMatches = (toks, spec) => !spec || toks.some((t) => tokenMatches(t, spec));
  const forEveryone = (toks) => !toks.length || toks.some((t) => t.everyone);

  function tagHtml(tok) {
    if (tok.everyone) return "";
    const role = tok.words.find((w) => WORD_ICONS[w]);
    const icon = tok.cls ? `classicon_${tok.cls}` : WORD_ICONS[role] || "inv_misc_questionmark";
    return `<span class="rs-tag${tok.cls ? " cls" : ""}"${tok.cls ? ` style="--cc:${CLASS_COLORS[tok.cls]}"` : ""}>${img(icon, 16)}${esc(tok.label)}</span>`;
  }

  /** Text with **bold** and {Mage, Priest: parts only they see}. */
  function richText(text, spec) {
    const fmt = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
    let out = "", last = 0;
    const re = /\{([^{}:]+):\s*([^{}]*)\}/g; let m;
    while ((m = re.exec(text))) {
      out += fmt(text.slice(last, m.index)); last = re.lastIndex;
      const toks = parseFor(m[1]);
      if (!spec) out += `<span class="rs-only">${toks.map(tagHtml).join("")}${fmt(m[2])}</span> `;
      else if (forMatches(toks, spec)) out += fmt(m[2]) + " ";
    }
    return (out + fmt(text.slice(last))).replace(/\s+$/, "");
  }

  // ------------------------------------------------------------------ model
  function buildModel(rows) {
    const raids = []; const byRaid = new Map();
    const getRaid = (name) => {
      const k = norm(name);
      if (!byRaid.has(k)) {
        const r = { name: name.trim(), slug: slug(name), summary: "", icon: "", info: [], maps: [], bosses: [], byBoss: new Map() };
        byRaid.set(k, r); raids.push(r);
      }
      return byRaid.get(k);
    };
    const getBoss = (raid, name) => {
      const k = norm(name);
      if (!raid.byBoss.has(k)) {
        const b = { name: name.trim(), slug: slug(name), summary: "", icon: "", setup: "", info: [], abilities: [], tips: [], bring: [], loot: [], maps: [] };
        raid.byBoss.set(k, b); raid.bosses.push(b);
      }
      return raid.byBoss.get(k);
    };
    for (const o of toObjects(rows)) {
      if (!o.raid) continue;
      const raid = getRaid(o.raid);
      const kind = norm(o.for);
      const target = o.boss ? getBoss(raid, o.boss) : raid;
      if (kind === "summary") { target.summary = o.text; if (o.icon) target.icon = iconName(o.icon); continue; }
      if (kind === "info") { target.info.push({ label: o.name, text: o.text }); continue; }
      if (kind === "map") { if (isUrl(o.link)) target.maps.push({ url: o.link.trim(), text: o.text || o.name }); continue; }
      if (!o.boss) continue;
      const b = target;
      if (kind === "setup") b.setup = o.text;
      else if (kind === "ability") b.abilities.push({ name: o.name, text: o.text, timer: o.timer, icon: iconName(o.icon), slug: slug(o.name) });
      else if (kind === "bring") b.bring.push({ name: o.name, text: o.text, icon: iconName(o.icon), link: isUrl(o.link) ? o.link.trim() : "" });
      else if (kind === "loot") b.loot.push({ name: o.name, text: o.text, link: isUrl(o.link) ? o.link.trim() : "" });
      else if (o.text) b.tips.push({ for: parseFor(o.for || "Everyone"), ability: norm(o.name), text: o.text });
    }
    for (const r of raids) for (const b of r.bosses) {
      if (!b.icon) b.icon = b.abilities[0]?.icon || "";
      // A tip naming an ability that isn't listed goes in the general list.
      const names = new Set(b.abilities.map((a) => norm(a.name)));
      for (const t of b.tips) if (t.ability && !names.has(t.ability)) t.ability = "";
    }
    return raids;
  }

  // ------------------------------------------------------------------ state
  const state = { raids: [], items: new Map(), source: "", generated: "", spec: null };
  function loadSpec() {
    const own = store.get(CONFIG.keys.spec);
    const key = own ?? store.get(CONFIG.keys.sharedSpec) ?? "all";
    state.spec = SPECS.find((s) => s.slug === key) || null;
  }
  function setSpec(key) {
    state.spec = SPECS.find((s) => s.slug === key) || null;
    store.set(CONFIG.keys.spec, state.spec ? state.spec.slug : "all");
    if (state.spec) store.set(CONFIG.keys.sharedSpec, state.spec.slug);
  }

  const route = () => {
    const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
    return { raid: parts[0] || "", boss: parts[1] || "" };
  };

  // ------------------------------------------------------------------ pages
  function renderPicker() {
    document.title = "Raid Strategy · Monkey Madness";
    $("[data-content]").innerHTML = `
      <div class="craft-head">
        <p class="hero-kicker craft-kicker">Raid strategy</p>
        <h1>Pick a raid</h1>
        <p class="craft-lede">Every boss, all of its abilities, and what you do on each fight. Pick your spec on the raid's page to see the tips for your role, class and spec.</p>
      </div>
      <div class="page-grid rs-raids">${state.raids.map((r) => `
        <a class="page-card live" href="#/${esc(r.slug)}">
          ${img(r.icon || r.bosses[0]?.icon, 48)}
          <div><h3>${esc(r.name)}</h3>
            <p>${esc(r.summary || "")}</p>
            <span class="go">${r.bosses.length} bosses →</span></div>
        </a>`).join("")}
      </div>`;
  }

  function specPickerHtml() {
    const s = state.spec;
    const opt = (key, icon, name) => {
      const on = (s ? s.slug : "all") === key;
      return `<button type="button" class="sp-opt${on ? " on" : ""}" data-spec="${esc(key)}"${on ? ' aria-current="true"' : ""}>${img(icon, 20)}<span>${esc(name)}</span></button>`;
    };
    return `<div class="spec-pick rs-pick" data-specpick>
        <button type="button" class="sp-btn" data-sp-btn aria-haspopup="true" aria-expanded="false" aria-label="Your spec">
          ${img(s ? s.icon : "spell_holy_prayerofhealing", 20)}<span>${esc(s ? s.name : "Show all")}</span>
          <svg class="sp-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <div class="sp-menu" data-sp-menu hidden>
          <div class="sp-group">${opt("all", "spell_holy_prayerofhealing", "Show all")}</div>
          ${ROLES.map((r) => `<div class="sp-group" role="group" aria-label="${esc(r.name)}"><div class="sp-group-label">${esc(r.name)}</div>
            ${SPECS.filter((x) => x.role === r).map((x) => opt(x.slug, x.icon, x.name)).join("")}</div>`).join("")}
        </div>
      </div>`;
  }

  function tipHtml(t, spec) {
    const own = t.for.filter((x) => !x.everyone);
    const cls = own.map((x) => x.cls).find(Boolean);
    const mark = cls ? ` style="--cc:${CLASS_COLORS[cls]}"` : "";
    const kind = forEveryone(t.for) ? "all" : cls ? "cls" : "role";
    // With a spec picked, only the tags that match it; with "Show all", every tag.
    const tags = (spec ? own.filter((x) => tokenMatches(x, spec)) : own).map(tagHtml).join("");
    return `<li class="rs-tip rs-tip-${kind}"${mark}>${tags ? `<span class="rs-tags">${tags}</span>` : ""}<span class="rs-text">${richText(t.text, spec)}</span></li>`;
  }

  function bossHtml(b, spec, open) {
    const visible = b.tips.filter((t) => forMatches(t.for, spec));
    const general = visible.filter((t) => !t.ability)
      .sort((x, y) => (forEveryone(y.for) - forEveryone(x.for)));
    const tipsFor = (a) => visible.filter((t) => t.ability === norm(a.name));
    const mine = spec ? visible.filter((t) => !forEveryone(t.for)).length : 0;
    const stats = [`${b.abilities.length} abilities`, spec ? `${mine} for ${spec.name}` : `${b.tips.length} tips`].join(" · ");
    const bring = b.bring.map((it) => {
      const known = state.items.get(norm(it.name)) || {};
      return `<a class="rs-bring" href="../crafting/?q=${encodeURIComponent(it.name)}" title="${esc(it.text || "Price and crafters on Craft or Buy")}">
        ${img(it.icon || known.icon, 20)}<span>${esc(it.name)}</span>${it.text ? `<small>${richText(it.text, spec)}</small>` : ""}</a>`;
    }).join("");
    return `<details class="craft-group rs-boss" id="boss-${esc(b.slug)}" data-boss="${esc(b.slug)}"${open ? " open" : ""}>
      <summary class="craft-group-head"><span class="chev" aria-hidden="true"></span>${img(b.icon, 26)}<span>${esc(b.name)}</span><small>${esc(stats)}</small></summary>
      <div class="rs-body">
        ${b.summary ? `<p class="rs-summary">${richText(b.summary, spec)}</p>` : ""}
        ${b.setup || b.info.length ? `<dl class="rs-info">
          ${b.setup ? `<div><dt>Raid</dt><dd>${esc(b.setup)}</dd></div>` : ""}
          ${b.info.map((i) => `<div><dt>${esc(i.label || "Note")}</dt><dd>${richText(i.text, spec)}</dd></div>`).join("")}
        </dl>` : ""}
        ${bring ? `<div class="rs-bring-row"><span class="rs-label">Bring</span>${bring}</div>` : ""}
        ${b.maps.map((m) => `<figure class="rs-map"><a href="${esc(m.url)}" target="_blank" rel="noopener"><img src="${esc(m.url)}" alt="${esc(m.text || b.name)}" loading="lazy"></a>${m.text ? `<figcaption>${esc(m.text)}</figcaption>` : ""}</figure>`).join("")}

        <h3 class="rs-h">${spec ? `What you do <span>as ${esc(spec.name)}</span>` : "What to do"}</h3>
        ${general.length ? `<ul class="rs-tips">${general.map((t) => tipHtml(t, spec)).join("")}</ul>` : `<p class="rs-none">Nothing extra for you here: follow the ability tips below.</p>`}

        <h3 class="rs-h">Abilities</h3>
        <ul class="rs-abilities">${b.abilities.map((a) => {
          const tips = tipsFor(a);
          return `<li class="rs-ability" id="boss-${esc(b.slug)}-${esc(a.slug)}">
            <div class="rs-ab-head">${img(a.icon, 22)}<b>${esc(a.name)}</b>${a.timer ? `<span class="rs-timer">${esc(a.timer)}</span>` : ""}</div>
            ${a.text ? `<p class="rs-ab-text">${richText(a.text, spec)}</p>` : ""}
            ${tips.length ? `<ul class="rs-tips rs-ab-tips">${tips.map((t) => tipHtml(t, spec)).join("")}</ul>` : ""}
          </li>`;
        }).join("")}</ul>

        ${b.loot.length ? `<details class="craft-sub rs-loot"><summary class="craft-sub-head"><span class="chev" aria-hidden="true"></span>Loot <small>${b.loot.length} items</small></summary>
          <ul class="rs-loot-list">${b.loot.map((l) => `<li><a href="${esc(l.link || CONFIG.wowheadSearch(l.name))}" target="_blank" rel="noopener">${esc(l.name)}</a>${l.text ? `<small>${esc(l.text)}</small>` : ""}</li>`).join("")}</ul>
        </details>` : ""}
      </div>
    </details>`;
  }

  function renderRaid(raid, bossSlug) {
    const spec = state.spec;
    const openSet = new Set($$("details.rs-boss[open]").map((d) => d.dataset.boss));
    const keep = $("[data-raid-page]")?.dataset.raidPage === raid.slug;
    document.title = `${raid.name} · Raid Strategy · Monkey Madness`;
    const search = $("[data-search]")?.value || "";
    $("[data-content]").innerHTML = `
      <div class="rs-page" data-raid-page="${esc(raid.slug)}">
      <div class="crumbs"><a href="#/">Raid Strategy</a><span class="sep">/</span><span>${esc(raid.name)}</span></div>
      <div class="craft-head">
        <p class="hero-kicker craft-kicker">Raid strategy</p>
        <h1>${esc(raid.name)}</h1>
        ${raid.summary ? `<p class="craft-lede">${richText(raid.summary, spec)}</p>` : ""}
      </div>
      <div class="craft-tools" role="search">
        <input type="search" placeholder="Find a boss or ability" aria-label="Find a boss or ability" data-search value="${esc(search)}">
        <div class="craft-sort rs-spec">Your spec ${specPickerHtml()}</div>
      </div>
      <div class="prof-meta-row"><p class="craft-meta">${sourceLine()}</p><button type="button" class="toggle-all" data-toggle-all>Expand all</button></div>
      ${raid.info.length ? `<dl class="rs-info rs-raid-info">${raid.info.map((i) => `<div><dt>${esc(i.label || "Note")}</dt><dd>${richText(i.text, spec)}</dd></div>`).join("")}</dl>` : ""}
      <nav class="rs-jump" aria-label="Bosses">${raid.bosses.map((b, i) => `<a href="#/${esc(raid.slug)}/${esc(b.slug)}">${img(b.icon, 20)}<span>${i + 1}. ${esc(b.name)}</span></a>`).join("")}</nav>
      <div data-bosses>${raid.bosses.map((b) => bossHtml(b, spec, (keep && openSet.has(b.slug)) || b.slug === bossSlug)).join("")}</div>
      <p class="rs-empty" data-empty hidden>No boss or ability matches that.</p>
      </div>`;
    applySearch();
    syncToggleAll();
    if (bossSlug) {
      const el = document.getElementById(`boss-${bossSlug}`);
      if (el) requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
    }
  }

  function sourceLine() {
    const when = state.generated ? ` from ${esc(state.generated)}` : "";
    return state.source === "live"
      ? "Strategy loaded live from the guild's Google Sheet. Officers can change it there at any time."
      : `Showing the saved copy of the strategy${when}; the live Google Sheet couldn't be reached.`;
  }

  function renderFooter() {
    const sheetUrl = `https://docs.google.com/spreadsheets/d/${CONFIG.sheetId}/edit`;
    $("[data-footer]").innerHTML = `
      <p><a href="${sheetUrl}" target="_blank" rel="noopener">Officers: edit the strategy</a> (tab “${esc(CONFIG.tab)}”).</p>
      <p>Abilities and timers first filled in from <a href="https://www.warcrafttavern.com/forever/guides/barrow-deeps/" target="_blank" rel="noopener">Warcraft Tavern</a>,
        <a href="https://www.method.gg/wow-forever/raids/the-barrow-deeps/chillhowl" target="_blank" rel="noopener">Method</a>,
        <a href="https://gearinsight.app/wow/en/forever/raid/deeps" target="_blank" rel="noopener">GearInsight</a> and
        <a href="https://umbralmarket.com/forever/guides/barrow-deeps/umbrinoth" target="_blank" rel="noopener">Umbral Market</a> guides.
        Icons and tooltips: <a href="https://www.wowhead.com/forever" target="_blank" rel="noopener">Wowhead</a>.</p>`;
  }

  function render() {
    const { raid: rs, boss } = route();
    const raid = state.raids.find((r) => r.slug === rs);
    if (!raid) renderPicker(); else renderRaid(raid, boss);
  }

  // ------------------------------------------------------------------ search, folding
  function applySearch() {
    const box = $("[data-search]"); if (!box) return;
    const q = norm(box.value);
    let shown = 0;
    for (const d of $$("details.rs-boss")) {
      const hit = !q || norm(d.textContent).includes(q);
      d.hidden = !hit; if (hit) shown++;
      if (q && hit) d.open = true;
    }
    $("[data-empty]").hidden = shown > 0;
  }
  function syncToggleAll() {
    const btn = $("[data-toggle-all]"); if (!btn) return;
    const groups = $$("details.rs-boss").filter((d) => !d.hidden);
    btn.textContent = groups.length && groups.every((d) => d.open) ? "Collapse all" : "Expand all";
  }

  function bindEvents() {
    window.addEventListener("hashchange", () => {
      const before = $("[data-raid-page]")?.dataset.raidPage;
      render();
      if (!route().boss && before !== route().raid) window.scrollTo(0, 0);
    });
    document.addEventListener("input", (e) => { if (e.target.matches("[data-search]")) { applySearch(); syncToggleAll(); } });
    document.addEventListener("toggle", (e) => { if (e.target.matches?.("details.rs-boss")) syncToggleAll(); }, true);

    const menu = () => $("[data-sp-menu]");
    const setMenu = (open, focus) => {
      const m = menu(), btn = $("[data-sp-btn]");
      if (!m || !btn) return;
      m.hidden = !open; btn.setAttribute("aria-expanded", String(open));
      if (open && focus) (m.querySelector(".sp-opt.on") || m.querySelector(".sp-opt")).focus();
      if (open) m.querySelector(".sp-opt.on")?.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("click", (e) => {
      if (e.target.closest("[data-sp-btn]")) { e.preventDefault(); setMenu(menu().hidden, false); return; }
      const opt = e.target.closest("[data-spec]");
      if (opt) {
        e.preventDefault();
        setSpec(opt.dataset.spec); setMenu(false);
        const y = window.scrollY; render(); window.scrollTo(0, y);
        $("[data-sp-btn]")?.focus();
        return;
      }
      if (!e.target.closest("[data-specpick]")) setMenu(false);
      if (e.target.closest("[data-toggle-all]")) {
        const groups = $$("details.rs-boss").filter((d) => !d.hidden);
        const open = !groups.every((d) => d.open);
        groups.forEach((d) => { d.open = open; });
        syncToggleAll();
      }
    });
    document.addEventListener("keydown", (e) => {
      const m = menu(); if (!m) return;
      if (e.key === "Escape" && !m.hidden) { setMenu(false); $("[data-sp-btn]").focus(); return; }
      if (!e.target.closest?.("[data-specpick]")) return;
      if (e.target.matches("[data-sp-btn]") && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setMenu(true, true); return; }
      if (e.target.matches(".sp-opt") && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        const opts = [...m.querySelectorAll(".sp-opt")], i = opts.indexOf(e.target);
        opts[(i + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length].focus();
      }
      if (e.key === "Tab" && !m.hidden) setMenu(false);
    });
  }

  // ------------------------------------------------------------------ start
  async function start() {
    loadSpec();
    bindEvents();
    try {
      let data = await loadData();
      let raids = buildModel(data.rows);
      if (!raids.length && data.source === "live") {
        const snap = await (await fetch(CONFIG.snapshotUrl, { cache: "no-cache" })).json();
        data = { rows: snap.rows, source: "snapshot", generated: snap.generated };
        raids = buildModel(data.rows);
      }
      Object.assign(state, { raids, source: data.source, generated: data.generated || "" });
    } catch (err) {
      console.error(err);
      $("[data-content]").innerHTML = '<p class="error">The strategy could not be loaded. Try reloading the page.</p>';
      return;
    }
    renderFooter();
    render();
    state.items = await loadItems();
    if (route().raid) { const y = window.scrollY; render(); window.scrollTo(0, y); }
  }

  start();
})();
