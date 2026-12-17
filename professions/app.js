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
  const rankName = (r) => (r === 0 ? "Guild Master" : r == null ? "" : `Rank ${r + 1}`);
  const ago = (iso) => {
    if (!iso) return "";
    const s = typeof iso === "number" ? iso * 1000 : Date.parse(iso);
    const d = Math.round((Date.now() - s) / 86400000);
    return d <= 0 ? "today" : d === 1 ? "yesterday" : `${d} days ago`;
  };

  let D = null;
  let prof = "All", query = "";

  function members() {
    return D.guild.members.filter((m) => m.professions.some((p) => p.skill >= G.MIN_SKILL));
  }
  const known = (m, profName) => D.known.members?.[m.name]?.[profName] || null;

  function memberCard(m) {
    const color = G.CLASS_COLORS[m.classSlug] || "var(--line-strong)";
    const profs = [...m.professions]
      .filter((p) => prof === "All" || p.name === prof)
      .sort((a, b) => (a.kind === b.kind ? b.skill - a.skill : a.kind === "primary" ? -1 : 1));
    return `<article class="pcard" id="m-${esc(m.slug)}" style="--cc:${color}">
      <header class="pcard-head">
        <a class="pcard-name" href="https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/character/${esc(m.slug)}" target="_blank" rel="noopener">${esc(m.name)}</a>
        <span class="pcard-sub">${m.level} ${esc(m.class)}${rankName(m.rank) ? ` · ${esc(rankName(m.rank))}` : ""}</span>
      </header>
      <ul class="pcard-profs">${profs.map((p) => {
        const k = G.CRAFTING.includes(p.name) ? known(m, p.name) : null; // gathering skills have no real recipes
        const pct = p.max ? Math.min(100, Math.round((p.skill / 300) * 100)) : 0;
        const high = p.skill >= G.MIN_SKILL;
        const inner = `${img(G.PROF_ICONS[p.name], 22)}<span class="pp-name">${esc(p.name)}</span>
          <span class="pp-bar" aria-hidden="true"><i style="width:${pct}%"></i></span>
          <span class="pp-skill">${p.skill}<small>/${p.max || 300}</small></span>
          ${k ? `<span class="pp-recipes">${k.count} recipe${k.count === 1 ? "" : "s"}</span>` : ""}`;
        return `<li class="pp${high ? " high" : ""}${p.kind === "secondary" ? " secondary" : ""}">${k
          ? `<button type="button" class="pp-btn" data-member="${esc(m.name)}" data-prof="${esc(p.name)}" title="Show the ${k.count} ${esc(p.name)} recipes ${esc(m.name)} knows">${inner}</button>`
          : `<div class="pp-btn static" title="${G.CRAFTING.includes(p.name) ? `No recipe list for ${esc(m.name)} yet: they don't use the Recipe Registry addon` : ""}">${inner}</div>`}</li>`;
      }).join("")}</ul>
    </article>`;
  }

  function render() {
    let list = members();
    if (prof !== "All") list = list.filter((m) => m.professions.some((p) => p.name === prof));
    const q = query.toLowerCase();
    if (q) list = list.filter((m) => m.name.toLowerCase().includes(q) || m.class.toLowerCase().includes(q));
    const top = (m) => Math.max(...m.professions.filter((p) => prof === "All" || p.name === prof).map((p) => p.skill), 0);
    list.sort((a, b) => top(b) - top(a) || a.name.localeCompare(b.name));
    const hits = renderHits();
    $("[data-list]").innerHTML = list.length ? list.map(memberCard).join("")
      : hits ? "" : `<p class="raids-empty">${q ? "No member or recipe matches." : "Nobody here yet."}</p>`;
    if (window.$WowheadPower) window.$WowheadPower.refreshLinks();
  }

  // Recipe search: "who can make X?"
  function renderHits() {
    const el = $("[data-hits]");
    const q = query.trim().toLowerCase();
    if (q.length < 3) { el.innerHTML = ""; return 0; }
    const hits = [];
    for (const [id, list] of D.crafters) {
      const n = D.names[id]?.n || "";
      if (n.toLowerCase().includes(q) && (prof === "All" || list.some((c) => c.prof === prof))) hits.push([id, list]);
    }
    hits.sort((a, b) => (D.names[a[0]].n).localeCompare(D.names[b[0]].n));
    if (!hits.length) { el.innerHTML = ""; return 0; }
    el.innerHTML = `<section class="hits"><h2 class="craft-sub-head">Recipes matching “${esc(query.trim())}” <small>${hits.length}</small></h2>
      <ul class="hit-list">${hits.slice(0, 30).map(([id, list]) => {
        const r = D.names[id];
        return `<li><a class="wh hit-item rq${r.q}" href="${wowhead(id)}" target="_blank" rel="noopener">${img(r.i, 22)}<span>${esc(r.n)}</span></a>
          <span class="hit-who">${list.map((c) => `<a href="#m-${esc(c.member?.slug || "")}" class="who" style="--cc:${G.CLASS_COLORS[c.member?.classSlug] || "var(--line-strong)"}">${esc(c.name)}</a>`).join("")}</span></li>`;
      }).join("")}</ul>${hits.length > 30 ? `<p class="craft-meta">…and ${hits.length - 30} more. Type more of the name.</p>` : ""}</section>`;
    return hits.length;
  }

  function chips() {
    const present = new Set(members().flatMap((m) => m.professions.map((p) => p.name)));
    const list = ["All", ...Object.keys(G.PROF_ICONS).filter((p) => present.has(p))];
    $("[data-chips]").innerHTML = list.map((p) => `<button type="button" class="chip${p === prof ? " on" : ""}" data-chip="${esc(p)}" aria-pressed="${p === prof}">${p !== "All" ? img(G.PROF_ICONS[p], 16) : ""}${esc(p)}</button>`).join("");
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
  function fillPanel(f) {
    const q = f.toLowerCase();
    const list = panelItems.filter((r) => !q || r.n.toLowerCase().includes(q));
    $("[data-rp-list]").innerHTML = list.map((r) => `<li><a class="wh rq${r.q}" href="${wowhead(r.id)}" target="_blank" rel="noopener">${img(r.i, 24)}<span>${esc(r.n)}</span></a></li>`).join("")
      || '<li class="rp-empty">No recipe matches.</li>';
    if (window.$WowheadPower) window.$WowheadPower.refreshLinks();
  }
  function closePanel() { $("[data-panel]").hidden = true; document.body.classList.remove("panel-open"); }

  function bind() {
    $("[data-chips]").addEventListener("click", (e) => { const b = e.target.closest("[data-chip]"); if (!b) return; prof = b.dataset.chip; chips(); render(); });
    $("[data-search]").addEventListener("input", (e) => { query = e.target.value; render(); });
    $("[data-list]").addEventListener("click", (e) => { const b = e.target.closest("button[data-member]"); if (b) openPanel(b.dataset.member, b.dataset.prof); });
    $("[data-rp-filter]").addEventListener("input", (e) => fillPanel(e.target.value));
    $("[data-panel]").addEventListener("click", (e) => { if (e.target === e.currentTarget || e.target.closest("[data-rp-close]")) closePanel(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("[data-panel]").hidden) closePanel(); });
  }

  async function start() {
    D = await G.load("../");
    $("[data-min]").textContent = G.MIN_SKILL;
    const shared = Object.keys(D.known.members || {}).length;
    $("[data-meta]").innerHTML = `Skill levels from the <a href="https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/guild/monkey-madness/" target="_blank" rel="noopener">WoW Forever armory</a>${D.guild.updated ? `, updated ${ago(D.guild.updated)}` : ""}.
      Recipe lists from the <a href="https://www.curseforge.com/wow/addons/recipe-registry" target="_blank" rel="noopener">Recipe Registry</a> addon (${shared} member${shared === 1 ? "" : "s"} so far)${D.known.updated ? `, updated ${ago(D.known.updated)}` : ""}.`;
    $("[data-footer]").innerHTML = `<p>Want your recipes listed? Install <a href="https://www.curseforge.com/wow/addons/recipe-registry" target="_blank" rel="noopener">Recipe Registry</a> and open each profession window once; the addon shares it with the guild, and the next upload brings it here.</p>`;
    const q0 = new URLSearchParams(location.search).get("q");
    if (q0) { query = q0; $("[data-search]").value = q0; }
    chips(); bind(); render();
    if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }
  start();
})();
