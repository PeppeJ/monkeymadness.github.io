#!/usr/bin/env python3
"""
Preview the site locally in headless Chrome and check it the way CLAUDE.md asks:
desktop (1300px) and phone (390px), light and dark, with console errors and overflow reported.

    python3 _dev/preview.py consumables/#/melee-dps/rogue crafting/ professions/
    python3 _dev/preview.py --offline consumables/#/healers/restoration-druid
    python3 _dev/preview.py --only desktop-light,phone-dark index.html

Pages are served straight from the working copy (no build step; it's a plain static site).
Outside requests go to the real hosts when the environment allows them (prices, the Google Sheet,
Wowhead icons, fonts). With --offline, or when a host is blocked, they get stand-ins instead:
the Google Sheet comes from consumables/snapshot.json, prices are made up (same every run),
icons are plain coloured squares. Screenshots land in _dev/shots/ (not committed).

Needs: pip install playwright (Chrome is already at /usr/bin/google-chrome in Claude cloud sessions).
"""
import argparse, asyncio, csv, io, json, os, random, struct, sys, zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_dev" / "shots"
CHROME = os.environ.get("CHROME_PATH") or "/usr/bin/google-chrome"
SITE = "http://site/"
VIEWS = {
    "desktop-light": dict(width=1300, height=900, dark=False, touch=False),
    "desktop-dark": dict(width=1300, height=900, dark=True, touch=False),
    "phone-light": dict(width=390, height=844, dark=False, touch=True),
    "phone-dark": dict(width=390, height=844, dark=True, touch=True),
}
TYPES = {".html": "text/html", ".css": "text/css", ".js": "application/javascript", ".mjs": "application/javascript",
         ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml",
         ".ico": "image/x-icon", ".webp": "image/webp", ".txt": "text/plain"}

snapshot = json.loads((ROOT / "consumables/snapshot.json").read_text())
raids_snapshot = json.loads((ROOT / "raids/snapshot.json").read_text())


def png(rgb):
    w = h = 8
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def sheet_csv(url):
    if "Raid%20Strategy" in url or "Raid+Strategy" in url: rows = raids_snapshot["rows"]
    else: rows = snapshot["list"] if "Guild%20List" in url or "Guild+List" in url else snapshot["items"]
    buf = io.StringIO(); csv.writer(buf, quoting=csv.QUOTE_ALL).writerows(rows); return buf.getvalue()


def fake_prices():
    """Made-up AH prices for every list item and every reagent in recipes.json (seeded, so runs match)."""
    rnd = random.Random(1)
    rows, seen = [], set()
    for r in snapshot["items"][1:]:
        if len(r) > 1 and str(r[1]).strip().isdigit():
            v = rnd.randint(500, 400000); rows.append([int(r[1]), r[0], v, v + 100, rnd.randint(1, 300)]); seen.add(int(r[1]))
    try:
        rec = json.loads((ROOT / "data/recipes.json").read_text())["items"]
        for k, v in rec.items():
            if int(k) not in seen and rnd.random() > 0.08:
                w = rnd.randint(200, 90000); rows.append([int(k), v.get("n", ""), w, w + 50, rnd.randint(1, 300)])
    except Exception as e:
        print("note: no recipes.json reagents in the fake prices:", e)
    return {"fields": ["id", "name", "minp", "mkt", "qty"], "rows": rows}


def make_router(offline):
    async def route(r):
        url = r.request.url
        if url.startswith(SITE):
            rel = url[len(SITE):].split("#")[0].split("?")[0]
            p = ROOT / rel
            if p.is_dir() or rel == "" or rel.endswith("/"): p = p / "index.html"
            if not p.exists(): return await r.fulfill(status=404, body="not found")
            return await r.fulfill(body=p.read_bytes(), content_type=TYPES.get(p.suffix, "application/octet-stream"))
        if not offline:
            try:
                resp = await r.fetch(timeout=15000)
                if resp.ok: return await r.fulfill(response=resp)
            except Exception:
                pass  # blocked or offline: use a stand-in below
        cors = {"access-control-allow-origin": "*"}
        if "docs.google.com" in url:
            return await r.fulfill(body=sheet_csv(url), content_type="text/csv", headers=cors)
        if "umbralmarket.com/api" in url and "/items" in url:
            return await r.fulfill(body=json.dumps(fake_prices()), content_type="application/json", headers=cors)
        if "zamimg.com/images" in url and not url.endswith(".gif"):
            h = abs(hash(url))
            return await r.fulfill(body=png((60 + h % 150, 40 + (h >> 8) % 120, 30 + (h >> 16) % 100)), content_type="image/png")
        return await r.abort()
    return route


CHECK = """() => {
  const over = [...document.querySelectorAll('body *')].filter(e => {
    const s = getComputedStyle(e); if (s.overflowX === 'auto' || s.overflowX === 'scroll') return false;
    return e.scrollWidth - e.clientWidth > 4 && e.clientWidth > 0 && s.overflowX !== 'hidden' && s.display !== 'inline';
  }).slice(0, 5).map(e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\\s+/).join('.') : ''));
  return { pageWide: document.documentElement.scrollWidth > innerWidth + 1, over };
}"""


async def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("pages", nargs="*", default=["index.html"], help="paths under the site, e.g. consumables/#/melee-dps/rogue")
    ap.add_argument("--offline", action="store_true", help="never call outside hosts; use the stand-ins")
    ap.add_argument("--only", help="comma-separated views: " + ",".join(VIEWS))
    ap.add_argument("--full", action="store_true", help="full-page screenshots instead of the first screen")
    ap.add_argument("--wait", type=int, default=2500, help="ms to wait for data after load (default 2500)")
    a = ap.parse_args()
    views = [v for v in (a.only.split(",") if a.only else VIEWS) if v in VIEWS]
    OUT.mkdir(parents=True, exist_ok=True)
    from playwright.async_api import async_playwright
    problems = 0
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=CHROME, args=["--no-sandbox"])
        for page_path in a.pages:
            for v in views:
                cfg = VIEWS[v]
                ctx = await browser.new_context(viewport={"width": cfg["width"], "height": cfg["height"]},
                                                color_scheme="dark" if cfg["dark"] else "light",
                                                has_touch=cfg["touch"], is_mobile=cfg["touch"], device_scale_factor=2 if cfg["touch"] else 1)
                page = await ctx.new_page(); errs = []
                page.on("console", lambda m: errs.append(f"{m.type}: {m.text}") if m.type == "error" and "Failed to load resource" not in m.text else None)
                page.on("pageerror", lambda e: errs.append(f"pageerror: {e}"))
                await page.route("**/*", make_router(a.offline))
                await page.goto(SITE + page_path.lstrip("/"))
                await page.wait_for_timeout(a.wait)
                chk = await page.evaluate(CHECK)
                name = (page_path.replace("/", "_").replace("#", "").replace(".html", "").strip("_") or "home") + f"__{v}.png"
                await page.screenshot(path=str(OUT / name), full_page=a.full)
                bad = errs or chk["pageWide"]
                problems += bool(bad)
                print(f"{'!!' if bad else 'ok'} {page_path} [{v}] -> _dev/shots/{name}")
                for e in errs: print("     ", e)
                if chk["pageWide"]: print("      page scrolls sideways")
                if chk["over"]: print("      worth a look (content wider than its box):", ", ".join(chk["over"]))
                await ctx.close()
        await browser.close()
    sys.exit(1 if problems else 0)

asyncio.run(main())
