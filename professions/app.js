// Professions: guild members with 250+ in a profession, their skill levels (armory) and the recipes
// they know (Recipe Registry addon). Data comes from assets/guild-data.js.
(() => {
  "use strict";
  const G = window.MMGuild;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const icon = (name) => `https://wow.zamimg.com/images/wow/icons/large/${name || "inv_misc_questionmark"}.jpg`;
  const img = (name, size) => `<img src="${esc(icon(name))}" alt="" width="${size}" height="${size}" loading="lazy">`;
  const wowhead = (id) => (id > 0 ? `https://www.wowhead.com/forever/item=${id}` : `https://www.wowhead.com/forever/spell=${-id}`);
  const ago = (iso) => {
    if (!iso) return "";
    const s = typeof iso === "number" ? iso * 1000 : Date.parse(iso);
    const d = Math.round((Date.now() - s) / 86400000);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
  };

  let D = null;
  let onList = () => null; // recipe id -> item id on the Craft or Buy page, or null
  let query = "";

  function members() {
    return D.guild.members.filter((m) => m.professions.some((p) => p.skill >= G.MIN_SKILL));
  }
  // An entry with no recipes counts as no data: the addon never scanned that profession
  const known = (m, profName) => { const k = D.known.members?.[m.name]?.[profName]; return k && k.count > 0 ? k : null; };

  const ORDER = ["Alchemy", "Blacksmithing", "Enchanting", "Engineering", "Leatherworking", "Tailoring",
    "Herbalism", "Mining", "Skinning", "Cooking", "First Aid", "Fishing"];
  const KIND = { Herbalism: "Gathering", Mining: "Gathering", Skinning: "Gathering", Cooking: "Secondary", "First Aid": "Secondary", Fishing: "Secondary" };
  const ADDON = "https://www.curseforge.com/wow/addons/recipe-registry";
  const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const rowId = (profName, memberSlug) => `p-${slug(profName)}-${memberSlug}`;
  const opened = new Set(); // groups the visitor opened this visit; everything starts folded

  function memberRow(m, p) {
    const color = G.CLASS_COLORS[m.classSlug] || "var(--line-strong)";
    const k = G.CRAFTING.includes(p.name) ? known(m, p.name) : null; // gathering skills have no real recipes
    const pct = Math.min(100, Math.round((p.skill / 300) * 100));
    const high = p.skill >= G.MIN_SKILL;
    return `<li class="prow${high ? " high" : ""}" id="${rowId(p.name, m.slug)}" style="--cc:${color}">
      <span class="prow-who"><a class="prow-name" href="https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/character/${esc(m.slug)}" target="_blank" rel="noopener">${esc(m.name)}</a>
        <small>${m.level} ${esc(m.class)}${m.rank === 0 ? " · Guild Master" : ""}</small></span>
      <span class="pp-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
      <span class="pp-skill">${p.skill}<small>/${p.max || 300}</small></span>
      ${k ? `<button type="button" class="pp-recipes" data-member="${esc(m.name)}" data-prof="${esc(p.name)}" title="Show the ${k.count} ${esc(p.name)} recipes ${esc(m.name)} knows">${k.count} recipe${k.count === 1 ? "" : "s"}</button>`
        : G.CRAFTING.includes(p.name)
          ? `<a class="pp-norec" href="${ADDON}" target="_blank" rel="noopener" title="${esc(m.name)} isn't using the Recipe Registry addon, so their ${esc(p.name)} recipes aren't known. Click to get the addon.">No Recipe Registry<span aria-hidden="true"> ↗</span></a>`
          : "<span></span>"}
    </li>`;
  }

  function render() {
    const terms = G.searchTerms(query), q = terms.length;
    const pool = members().filter((m) => !q || G.matchesAny(m.name, terms) || G.matchesAny(m.class, terms));
    const groups = new Map();
    for (const m of pool) for (const p of m.professions) {
      if (p.skill < G.MIN_SKILL) continue; // a profession only lists people at or above the cutoff
      if (!groups.has(p.name)) groups.set(p.name, []);
      groups.get(p.name).push([m, p]);
    }
    const names = [...groups.keys()].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
    const hits = renderHits();
    const forceOpen = !!q; // a search shows its rows straight away
    const html = names.map((n) => {
      const rows = groups.get(n).sort((a, b) => b[1].skill - a[1].skill || a[0].name.localeCompare(b[0].name));
      const lists = G.CRAFTING.includes(n) ? rows.filter(([m]) => known(m, n)).length : 0;
      return `<details class="craft-group prof-group" data-prof-group="${esc(n)}"${forceOpen || opened.has(n) ? " open" : ""}>
        <summary class="craft-group-head"><span class="chev" aria-hidden="true"></span>${img(G.PROF_ICONS[n], 26)}<span>${esc(n)}</span>
          ${KIND[n] ? `<span class="pg-kind">${KIND[n]}</span>` : ""}
          <small class="pg-stats"><b>${rows.length}</b> member${rows.length === 1 ? "" : "s"}${lists ? ` · ${lists} recipe list${lists === 1 ? "" : "s"}` : ""}</small></summary>
        <ul class="prow-list">${rows.map(([m, p]) => memberRow(m, p)).join("")}</ul>
      </details>`;
    }).join("");
    $("[data-list]").innerHTML = html
      || (hits ? "" : `<p class="raids-empty">${q ? "No member or recipe matches." : "Nobody here yet."}</p>`);
    $("[data-toggle-all]").hidden = !names.length || forceOpen;
    syncToggle();
    if (window.$WowheadPower) window.$WowheadPower.refreshLinks();
  }

  function syncToggle() {
    const all = [...document.querySelectorAll("[data-prof-group]")];
    const anyClosed = all.some((d) => !d.open);
    $("[data-toggle-all]").textContent = anyClosed ? "Expand all" : "Collapse all";
  }

  // Open the group that holds a member row and bring the row into view
  function reveal(id) {
    let row = document.getElementById(id);
    if (!row && query) { // hidden by the search: clear it and try again
      query = ""; $("[data-search]").value = ""; render();
      row = document.getElementById(id);
    }
    if (!row) return;
    const d = row.closest("details");
    if (d && !d.open) { d.open = true; opened.add(d.dataset.profGroup); }
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    row.classList.remove("flash"); void row.offsetWidth; row.classList.add("flash");
  }

  // Recipe search: "who can make X?"
  function renderHits() {
    const el = $("[data-hits]");
    const terms = G.searchTerms(query).filter((t) => t.length >= 3); // several names, comma-separated, match any of them
    if (!terms.length) { el.innerHTML = ""; return 0; }
    const hits = [];
    for (const [id, list] of D.crafters) {
      if (G.matchesAny(D.names[id]?.n || "", terms)) hits.push([id, list]);
    }
    hits.sort((a, b) => (D.names[a[0]].n).localeCompare(D.names[b[0]].n));
    if (!hits.length) { el.innerHTML = ""; return 0; }
    el.innerHTML = `<section class="hits"><h2 class="craft-sub-head">Recipes matching “${esc(query.trim())}” <small>${hits.length}</small></h2>
      <ul class="hit-list">${hits.slice(0, 30).map(([id, list]) => {
        const r = D.names[id];
        return `<li><a class="wh hit-item rq${r.q}" href="${wowhead(id)}" target="_blank" rel="noopener">${img(r.i, 22)}<span>${esc(r.n)}</span></a>${cobLink(id)}
          <span class="hit-who">${list.map((c) => `<a href="#${c.member ? rowId(c.prof, c.member.slug) : ""}" data-reveal class="who" style="--cc:${G.CLASS_COLORS[c.member?.classSlug] || "var(--line-strong)"}">${esc(c.name)}</a>`).join("")}</span></li>`;
      }).join("")}</ul>${hits.length > 30 ? `<p class="craft-meta">…and ${hits.length - 30} more. Type more of the name.</p>` : ""}</section>`;
    return hits.length;
  }

  // Recipe list panel
  let panelItems = [];
  function openPanel(name, profName) {
    const m = D.guild.members.find((x) => x.name === name);
    const k = D.known.members[name][profName];
    const p = m?.professions.find((x) => x.name === profName);
    panelItems = k.recipes.map((id) => ({ id, ...(D.names[id] || { n: id > 0 ? `Item ${id}` : `Spell ${-id}`, i: "inv_misc_questionmark", q: 1 }) }))
      .sort((a, b) => a.n.localeCompare(b.n));
    $("[data-rp-title]").innerHTML = `${img(G.PROF_ICONS[profName], 32)}<div><h2>${esc(name)} · ${esc(profName)}${p ? ` <span>${p.skill}/${p.max}</span>` : ""}</h2>
      <p>${k.count} recipes known · from Recipe Registry${k.updatedAt ? `, updated ${ago(k.updatedAt)}` : ""}</p></div>`;
    $("[data-rp-filter]").value = "";
    fillPanel("");
    $("[data-panel]").hidden = false;
    document.body.classList.add("panel-open");
    $("[data-rp-filter]").focus();
  }
  const cobLink = (id) => {
    const item = onList(id);
    return item ? `<a class="cob-link" href="../crafting/#item-${item}" title="Craft or Buy: auction house price against the cost to craft">Craft or Buy →</a>` : "";
  };
  function fillPanel(f) {
    const q = f.toLowerCase();
    const list = panelItems.filter((r) => !q || r.n.toLowerCase().includes(q));
    $("[data-rp-list]").innerHTML = list.map((r) => `<li><a class="wh rq${r.q}" href="${wowhead(r.id)}" target="_blank" rel="noopener">${img(r.i, 24)}<span>${esc(r.n)}</span></a>${cobLink(r.id)}</li>`).join("")
      || '<li class="rp-empty">No recipe matches.</li>';
    if (window.$WowheadPower) window.$WowheadPower.refreshLinks();
  }
  function closePanel() { $("[data-panel]").hidden = true; document.body.classList.remove("panel-open"); }

  function bind() {
    $("[data-search]").addEventListener("input", (e) => { query = e.target.value; render(); });
    $("[data-list]").addEventListener("click", (e) => { const b = e.target.closest("button[data-member]"); if (b) openPanel(b.dataset.member, b.dataset.prof); });
    // remember which groups were opened by hand, so re-renders (filter, search) keep them open
    $("[data-list]").addEventListener("toggle", (e) => {
      const d = e.target; if (!d.matches?.("[data-prof-group]")) return;
      if (!query.trim()) d.open ? opened.add(d.dataset.profGroup) : opened.delete(d.dataset.profGroup);
      syncToggle();
    }, true);
    $("[data-toggle-all]").addEventListener("click", () => {
      const all = [...document.querySelectorAll("[data-prof-group]")];
      const open = all.some((d) => !d.open);
      for (const d of all) d.open = open;
    });
    $("[data-hits]").addEventListener("click", (e) => {
      const a = e.target.closest("a[data-reveal]"); if (!a || a.getAttribute("href") === "#") return;
      e.preventDefault(); history.replaceState(null, "", a.getAttribute("href")); reveal(a.getAttribute("href").slice(1));
    });
    $("[data-rp-filter]").addEventListener("input", (e) => fillPanel(e.target.value));
    $("[data-panel]").addEventListener("click", (e) => { if (e.target === e.currentTarget || e.target.closest("[data-rp-close]")) closePanel(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("[data-panel]").hidden) closePanel(); });
  }

  async function start() {
    D = await G.load("../");
    // Which recipes make an item on the Craft or Buy page (enchants are stored as negative spell ids)
    const rec = await fetch(`../data/recipes.json?b=${Math.floor(Date.now() / 600000)}`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (rec) {
      const listed = new Set(rec.list || []);
      const bySpell = new Map(Object.entries(rec.crafts || {}).map(([item, c]) => [c.spell, +item]));
      onList = (id) => { const item = id > 0 ? id : bySpell.get(-id); return item && listed.has(item) ? item : null; };
    }
    $("[data-min]").textContent = G.MIN_SKILL;
    const shared = Object.keys(D.known.members || {}).length;
    $("[data-meta]").innerHTML = `Skill levels from the <a href="https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/guild/monkey-madness/" target="_blank" rel="noopener">WoW Forever armory</a>${D.guild.updated ? `, updated ${ago(D.guild.updated)}` : ""}.
      Recipe lists from the <a href="https://www.curseforge.com/wow/addons/recipe-registry" target="_blank" rel="noopener">Recipe Registry</a> addon (${shared} member${shared === 1 ? "" : "s"} so far)${D.known.updated ? `, updated ${ago(D.known.updated)}` : ""}.`;
    $("[data-footer]").innerHTML = `<p>Want your recipes listed? Install <a href="https://www.curseforge.com/wow/addons/recipe-registry" target="_blank" rel="noopener">Recipe Registry</a> and open each profession window once; the addon shares it with the guild, and the next upload brings it here.</p>`;
    const q0 = new URLSearchParams(location.search).get("q");
    if (q0) { query = q0; $("[data-search]").value = q0; }
    bind(); render();
    if (location.hash.startsWith("#p-")) reveal(location.hash.slice(1));
    else if (location.hash.startsWith("#m-")) { // old member links: search for that member instead
      const m = D.guild.members.find((x) => x.slug === location.hash.slice(3));
      if (m) { query = m.name; $("[data-search]").value = m.name; render(); }
    }
  }
  start();
})();
