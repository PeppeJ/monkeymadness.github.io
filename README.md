# Raid Consumables (WoW Forever)

A static GitHub Pages site that lists what to bring to raid, one page per role, with a section per class or spec.

- **Tiers:** Minimum (flask, two elixirs, food, weapon oil or stone), Recommended, Extra.
- **Checkboxes** are saved in each visitor's browser. *Reset checkboxes* in the top bar clears them all (with Undo).
- **Tooltips** come from Wowhead (`wowhead.com/forever`), so hovering an item shows the in-game tooltip.
- **AH button** shows the current Alliance auction house price (EU, PvE realm type) and opens the item on
  [Umbral Market](https://umbralmarket.com/forever). Data by Umbral Market.

## Editing the list

Officers edit the Google Sheet, tabs **Guild List** and **Guild Items**. The site reads them every time it loads,
as long as the sheet is shared as *Anyone with the link: Viewer*. If the sheet can't be reached, the site shows the
saved copy in `data/snapshot.json`.

## Settings

Everything adjustable is at the top of `assets/app.js` in `CONFIG`: guild name, sheet ID, tab names, and the
auction house (`prices.region`, `prices.set` for realm type, `prices.faction`).

## Files

| File | What it is |
|---|---|
| `index.html` | Page shell |
| `assets/app.js` | Loads the sheet, renders pages, checkboxes, prices |
| `assets/style.css` | Docs-style layout, light and dark |
| `data/snapshot.json` | Saved copy of the two sheet tabs |

Picks and notes adapted from Joardee and Hands' Raid Consumable Prep Sheet.
