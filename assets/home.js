// Front page: "Upcoming raids" from data/events.json (kept up to date by .github/workflows/raid-events.yml).
(function () {
  "use strict";

  var SHOW = 6;          // cards shown before "Show more"
  var DEFAULT_LEN = 3;   // hours, when an event has no end time
  var list = document.querySelector("[data-raids]");
  var foot = document.querySelector("[data-raids-foot]");
  if (!list) return;

  var LOC = "en-GB";
  var fmt = function (opts) { return new Intl.DateTimeFormat(LOC, opts); };
  var dow = fmt({ weekday: "short" }), day = fmt({ day: "numeric" }), mon = fmt({ month: "short" });
  var hm = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  var hmZone = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "short" });
  var full = fmt({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  var rel = new Intl.RelativeTimeFormat(LOC, { numeric: "auto" });

  // Pages caches files for up to 10 minutes; ask for a fresh copy every 5.
  var bucket = Math.floor(Date.now() / 300000);
  fetch("data/events.json?b=" + bucket, { cache: "no-cache" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(render)
    .catch(function () {
      list.innerHTML = '<p class="raids-empty">Couldn\'t load the raid list right now. Check the sign-up channel in Discord.</p>';
    });

  var lastData = null, expanded = false, timer = null;

  function render(data) {
    lastData = data;
    var now = Date.now() / 1000;
    var oldMore = document.querySelector(".raids-more");
    if (oldMore) oldMore.remove();
    var events = (data.events || []).filter(function (e) {
      return e.start && endOf(e) > now;
    }).sort(function (a, b) { return a.start - b.start; });

    if (!data.updated) {
      list.innerHTML = '<p class="raids-empty">The raid list fills in after the first sync with Raid-Helper.</p>';
    } else if (!events.length) {
      list.innerHTML = '<p class="raids-empty">No raids posted right now. New sign-ups appear in the Discord channel first.</p>';
    } else {
      list.innerHTML = events.map(function (e, i) { return card(e, now, !expanded && i >= SHOW); }).join("");
      if (!timer) {
        timer = setInterval(tick, 1000);
        document.addEventListener("visibilitychange", function () { if (!document.hidden) tick(); });
      }
      if (!expanded && events.length > SHOW) {
        var more = document.createElement("button");
        more.type = "button";
        more.className = "raids-more";
        more.textContent = "Show " + (events.length - SHOW) + " more";
        more.addEventListener("click", function () {
          list.querySelectorAll(".raid[hidden]").forEach(function (el) { el.hidden = false; });
          expanded = true;
          more.remove();
        });
        list.after(more);
      }
    }

    if (foot && data.updated) {
      foot.innerHTML = 'From <a href="https://raid-helper.xyz" target="_blank" rel="noopener">Raid-Helper</a>, synced every 30 minutes · last change ' +
        esc(ago(Date.parse(data.updated) / 1000, now)) + '. Times are in your time zone.';
    }
  }

  function card(e, now, hidden) {
    var start = new Date(e.start * 1000), end = new Date(endOf(e) * 1000);
    var live = e.start <= now && now < endOf(e);
    var closed = e.close && e.close < now && !live;
    var status = live ? '<span class="raid-chip live">Live now</span>'
      : closed ? '<span class="raid-chip closed">Sign-ups closed</span>'
      : "";
    var target = live ? endOf(e) : e.start;
    // Second, smaller countdown in the same box while sign-ups are still open.
    var closeIn = !live && e.close && e.close > now && e.close < e.start
      ? '<span class="cd-close" role="timer" data-to="' + e.close + '" title="' +
          esc("Sign-ups close " + full.format(new Date(e.close * 1000))) + '">' +
          '<span class="cd-label">Sign-ups close in</span>' +
          '<span class="cd-val">' + dhms(e.close - now) + '</span>' +
        '</span>'
      : "";
    var countdown = '<div class="raid-count' + (live ? " is-live" : "") + '" role="timer" data-to="' + target + '" title="' +
      esc((live ? "Ends " : "Starts ") + full.format(new Date(target * 1000))) + '">' +
      '<span class="cd-label">' + (live ? "Ends in" : "Starts in") + '</span>' +
      '<span class="cd-val">' + dhms(target - now) + '</span>' +
      '<span class="cd-units" aria-hidden="true"><span>DD</span><span>HH</span><span>MM</span><span>SS</span></span>' +
      closeIn +
    '</div>';

    var meta = [];
    if (e.leader) meta.push("Led by <strong>" + esc(e.leader) + "</strong>");
    meta.push("<strong>" + Number(e.signUps || 0) + "</strong> signed up");
    if (e.close && e.close > now && e.close < e.start) meta.push("sign-ups close " + esc(full.format(new Date(e.close * 1000))));

    var desc = plain(e.description);
    var cta = e.url ? '<a class="raid-cta" href="' + esc(e.url) + '" target="_blank" rel="noopener">' + (closed ? "View in Discord" : "Sign up in Discord") + ' ↗</a>' : "";
    var extras = '<a class="raid-sub" href="' + esc(consumables.href) + '">' + esc(consumables.label) + ' →</a>';
    // Raid-Helper's own web pages for the event; both open without logging in.
    if (e.id) {
      var rh = encodeURIComponent(e.id);
      extras += '<a class="raid-sub" href="https://raid-helper.xyz/event/' + rh + '" target="_blank" rel="noopener" title="Who signed up, by role and class, on Raid-Helper">Roster ↗</a>' +
        '<a class="raid-sub" href="https://raid-helper.xyz/raidplan/' + rh + '" target="_blank" rel="noopener" title="Group setup, buffs and cooldowns on Raid-Helper">Raid plan ↗</a>';
    }
    if (e.softres) extras += '<a class="raid-sub" href="https://softres.it/raid/' + encodeURIComponent(e.softres) + '" target="_blank" rel="noopener">Soft reserve ↗</a>';
    var links = cta + '<span class="raid-subs">' + extras + '</span>';

    return '<article class="raid' + (live ? " is-live" : "") + '"' + (hidden ? " hidden" : "") +
      (e.color ? ' style="--rc:' + esc(e.color) + '"' : "") + '>' +
      '<time class="raid-date" datetime="' + start.toISOString() + '">' +
        '<span class="d-dow">' + esc(dow.format(start)) + '</span>' +
        '<span class="d-day">' + esc(day.format(start)) + '</span>' +
        '<span class="d-mon">' + esc(mon.format(start)) + '</span>' +
      '</time>' +
      '<div class="raid-main">' +
        '<h3>' + esc(e.title) + '</h3>' +
        '<p class="raid-when">' + esc(hm.format(start)) + '–' + esc(hmZone.format(end)) + ' ' + status + '</p>' +
        '<p class="raid-meta">' + meta.join(" · ") + '</p>' +
        (desc ? '<p class="raid-desc">' + esc(desc) + '</p>' : "") +
      '</div>' +
      '<div class="raid-side">' + countdown + '<div class="raid-links">' + links + '</div></div>' +
    '</article>';
  }

  // Updates every countdown once a second; redraws the list when a raid starts or ends.
  function tick() {
    var now = Date.now() / 1000, redraw = false;
    list.querySelectorAll("[data-to]").forEach(function (el) {
      var left = Number(el.getAttribute("data-to")) - now;
      if (left <= 0) { redraw = true; return; }
      el.querySelector(".cd-val").textContent = dhms(left);
    });
    if (redraw && lastData) render(lastData);
  }

  function dhms(sec) {
    sec = Math.max(0, Math.floor(sec));
    var d = Math.floor(sec / 86400), h = Math.floor(sec % 86400 / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60;
    return [d, h, m, s].map(function (n) { return String(n).padStart(2, "0"); }).join(":");
  }

  // Link to the consumables list, straight to the spec this visitor picked last time.
  var consumables = (function () {
    var spec = null;
    try { spec = JSON.parse(localStorage.getItem("raid-consumables:spec:v1")); } catch (err) { /* private mode */ }
    if (typeof spec === "string" && /^[a-z0-9-]+\/[a-z0-9-]+$/.test(spec)) {
      var name = spec.split("/")[1].replace(/-/g, " ").replace(/\b\w/g, function (c) { return c.toUpperCase(); });
      return { href: "consumables/#/" + spec, label: name + " consumables" };
    }
    return { href: "consumables/", label: "Raid consumables" };
  })();

  function endOf(e) { return e.end && e.end > e.start ? e.end : e.start + DEFAULT_LEN * 3600; }

  function ago(t, now) {
    var d = t - now, a = Math.abs(d);
    if (a < 3600) return rel.format(Math.round(d / 60), "minute");
    if (a < 86400) return rel.format(Math.round(d / 3600), "hour");
    // Count calendar days, so "tomorrow" means tomorrow.
    var day0 = new Date(now * 1000); day0.setHours(0, 0, 0, 0);
    var day1 = new Date(t * 1000); day1.setHours(0, 0, 0, 0);
    return rel.format(Math.round((day1 - day0) / 86400000), "day");
  }

  // Raid-Helper descriptions use Discord markdown; show a short plain-text version.
  function plain(s) {
    return String(s || "")
      .replace(/<t:(\d+)(?::\w)?>/g, function (_, t) { return full.format(new Date(t * 1000)); })
      .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1")
      .replace(/(\*\*|__|~~|\|\||`)/g, "")
      .replace(/^\s*[-*>#]+\s*/gm, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 180)
      .replace(/(.{170}\S*)\s.*$/, "$1 …");
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  // "Show work in progress" on Home: shows the pages marked data-hidden-page in the nav and on Home on every page
  // (the inline script in each page's head reads the same mm:show-hidden setting).
  var wip = document.querySelector("[data-show-wip]");
  if (wip) {
    wip.checked = document.documentElement.classList.contains("show-hidden");
    wip.addEventListener("change", function () {
      try { localStorage.setItem("mm:show-hidden", wip.checked ? "1" : "0"); } catch (e) {}
      document.documentElement.classList.toggle("show-hidden", wip.checked);
    });
  }
})();
