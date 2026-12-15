# Monkey Madness guild site (WoW Forever)

Static GitHub Pages site. `index.html` is the front page; `consumables/` is the raid consumables list.
Each consumables page is built for one spec (role essentials + that spec + raid-wide items), with a spec switcher,
Alliance AH prices shown with WoW coin icons, and a cost estimate for Minimum and Recommended.

- **Tiers:** Minimum (flask, two elixirs, food, weapon oil or stone), Recommended, Extra.
- **Checkboxes** are saved in each visitor's browser. *Reset checkboxes* in the top bar clears them all (with Undo).
- **Tooltips** come from Wowhead (`wowhead.com/forever`), so hovering an item shows the in-game tooltip.
- **AH button** shows the current Alliance auction house price (EU, PvE realm type) and opens the item on
  [Umbral Market](https://umbralmarket.com/forever). Data by Umbral Market.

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
