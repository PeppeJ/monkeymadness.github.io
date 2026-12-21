# Monkey Madness guild site (WoW Forever)

Static GitHub Pages site. `index.html` is the front page; `consumables/` is the raid consumables list.
Each consumables page is built for one spec: one list in tiers, each tier grouped into that spec, the whole role and
everyone in the raid. It has a spec switcher, Alliance AH prices and a cost estimate for Mandatory and Recommended.

- **Tiers:** Mandatory (flask, two elixirs, food, weapon oil or stone, class reagents, repair), Recommended, Extra.
  The sheet's Tier column still accepts the old name "Minimum".
- **Checkboxes** are saved in each visitor's browser. *Reset checkboxes* in the top bar clears them all (with Undo).
- **Tooltips** come from Wowhead (`wowhead.com/forever`), so hovering an item shows the in-game tooltip.
- **AH button** shows the current Alliance auction house price (EU, PvE realm type) and opens the item on
  [Umbral Market](https://umbralmarket.com/forever). Data by Umbral Market.

Style and page conventions for new pages are in [CLAUDE.md](CLAUDE.md).

## Editing the list

Officers edit the Google Sheet, tabs **Guild List**, **Guild Items** and **Lists** (which feeds the dropdowns). The site reads them every time it loads,
as long as the sheet is shared as *Anyone with the link: Viewer*. If the sheet can't be reached, the site shows the
saved copy in `consumables/snapshot.json`.

## Settings

Everything adjustable is at the top of `consumables/app.js` in `CONFIG`: guild name, sheet ID, tab names, and the
auction house (`prices.region`, `prices.set` for realm type, `prices.faction`).

## Files

| File | What it is |
|---|---|
| `index.html` | Front page |
| `consumables/index.html` | Consumables page shell |
| `consumables/app.js` | Loads the sheet, renders spec pages, checkboxes, prices, cost estimate |
| `consumables/snapshot.json` | Saved copy of the two sheet tabs |
| `assets/style.css` | Shared styles, light and dark |

Picks and notes adapted from Joardee and Hands' Raid Consumable Prep Sheet.

## Upcoming raids (front page)

The front page lists upcoming events from Raid-Helper's sign-up channel. A GitHub Action
(`.github/workflows/raid-events.yml`) runs every 30 minutes and calls the Raid-Helper API through
`scripts/fetch-raid-events.mjs`. It saves only the public fields (title, times, leader, sign-up count
and a link to the Discord post) to `data/events.json`, and commits that file only when something changed.

- The API key lives in the repository secret `RAIDHELPER_API_KEY` and never ends up on the site.
  If you refresh it with `/apikey` in Discord, update the secret as well.
- The server and channel IDs are set in the workflow file.
- To sync right away: Actions → Raid events → Run workflow.
- GitHub turns scheduled workflows off after 60 days without activity in the repo. If the list stops
  updating, re-enable it under Actions.

## Craft or Buy (`crafting/`)

Lists every item on the Guild Items tab with its auction house price, its crafting cost and a verdict
("Craft it" when crafting is at least 10% cheaper). Hover a row, or tap it on a phone, for the reagents,
profession, skill level, recipe and recipe price.

- Prices come live from Umbral Market, cached for an hour, like the consumables page.
- Recipes come from `data/recipes.json`, built from Wowhead by `.github/workflows/recipes.yml` once a week.
  After adding items to the Guild Items tab, run it by hand: Actions → Recipes → Run workflow.
- Wowhead blocks its spell pages from GitHub's servers, so `data/recipe-sources.json` lists which recipe
  item teaches each craft. If the workflow log says "No recipe info for spells …", add those spells there.
- Reagents use a vendor price only when they come only from vendors (vials, spices); everything else uses
  the auction house.

## Professions (`professions/`)

Members with at least 250 in a profession, their skill levels, and the recipes they know.

- **Skill levels** come from the WoW Forever armory. `.github/workflows/guild.yml` runs `scripts/build-guild.mjs`
  every day and writes `data/guild.json`. If the log says `PersistedQueryNotFound`, Blizzard changed the armory:
  copy the new `GetGuildRoster` documentId from the guild page's script into `ROSTER_QUERY_HASH`.
- **Recipe lists** come from the Recipe Registry addon. Upload `RecipeRegistry_Forever.lua` (from
  `World of Warcraft/_forever_/WTF/Account/<account>/SavedVariables/`) into the `raw/` folder on GitHub
  (Add file → Upload files). `.github/workflows/recipe-registry.yml` turns it into `data/known-recipes.json`,
  looks up recipe names in `data/recipe-names.json`, and deletes the raw file. Uploads merge: a profession
  is only replaced by a newer copy.
- **Automatic upload from a PC:** `scripts/sync-recipe-registry.ps1` uploads the addon file whenever it has
  changed (Windows scheduled task: at log-in and every 2 hours). Install once with
  `powershell -ExecutionPolicy Bypass -File sync-recipe-registry.ps1 -Install` and a fine-grained GitHub token
  that can only write this repository's contents. `-Uninstall` removes it again; `-SetToken` replaces an expired token.
- Craft or Buy shows the same crafters on each item (`assets/guild-data.js` is shared by both pages).
