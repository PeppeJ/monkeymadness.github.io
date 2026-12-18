# Monkey Madness guild site: house rules

Static site for the WoW: Forever guild Monkey Madness (EU, Alliance), served by GitHub Pages at raid.peppej.se.
Read this before adding or changing a page. When a rule here and the code disagree, make the code follow the rule,
or update this file in the same change.

## Keep this file current (always)

Whenever the guild leader asks for a style change ("remove the filter buttons", "make it its own column", "use
toggle buttons instead of checkboxes", a colour, size, spacing or layout tweak), **update this file in the same
commit**, without being asked:

- write the decision down as a rule in the section it belongs to, so it also holds for future pages;
- if it replaces or removes something, rewrite or delete the old rule so nothing here is out of date;
- apply the rule to every page it affects, not only the one that was asked about;
- mention it in the reply ("also noted in CLAUDE.md").

## Pages

| Page | Folder | What it is |
|---|---|---|
| Home | `/` | Hero, upcoming raids (Raid-Helper), page cards |
| Raid Consumables | `consumables/` | Spec list with an "on this page" column on the right (no left sidebar), 1180px wide |
| Craft or Buy | `crafting/` | Every consumable: AH price, craft cost, guild crafters |
| Professions | `professions/` | Members with 225+ in a profession, grouped by profession, with recipe lists |

Nav order is always **Home, Raid Consumables, Craft or Buy, Professions**, and the Home page cards follow the same
order. A new page gets a link in the `topnav` of **every** page (with `class="current"` on its own page) and a card
on Home, in the same position.

## New page skeleton

Copy `crafting/index.html` or `professions/index.html`; don't invent a new layout. The parts:

- `<body class="home">`, the shared `topbar`: crest, `brand-guild` "Monkey Madness", `brand-title` = page name, then `topnav`.
- `<main class="front craft-page">` (1180px wide; Home uses 1040px).
- `craft-head`: kicker (`hero-kicker craft-kicker`, short, uppercase via CSS), `h1`, one `craft-lede` paragraph.
- `craft-tools` toolbar, then a `craft-meta` line saying where the data comes from and when it was updated.
- Content in collapsible groups, then `<footer class="front-footer footer" data-footer>` with attributions.
- Title tag: `Page name · Monkey Madness`. Favicon `assets/crest-64.png`. Inter from Google Fonts.

## Styling rules

All styles live in `assets/style.css`. Use its variables, never hard-coded colours or sizes:
`--bg --bg-subtle --bg-hover --line --line-strong --text --text-2 --text-3 --accent --accent-soft --done --done-soft
--min --rec --ext --gold --radius --shadow --ctl-h`. Every colour must work in dark mode too (the variables handle it).

When two pages could look different, pick the **more compact** option or the one **most pages already use**.

- **Titles:** `h1` 32px (the global rule; 26px on phones). No per-page title sizes. The Home hero is the only exception.
- **Lede:** one paragraph, 16px, `--text-2`, max 760px wide.
- **Controls:** search boxes, selects and the toggle buttons next to them are all `height: var(--ctl-h)` (36px),
  14px text (13px in pills), 8px radius for boxes, pill radius for buttons.
- **Toolbar order:** search, then Sort, then toggle filters. Filters are `toggle-chip` pill buttons (hidden checkbox,
  empty circle off, green tick on) with **short labels** ("Cheaper to craft", "Guild can craft") and the long
  explanation in `title`. No plain checkboxes, no profession filter buttons: collapsible groups do that job.
- **Groups:** `<details class="craft-group">` with `summary.craft-group-head` (chevron, 26px icon, name, then the
  stats in a `<small>` right after the name, not pushed to the right). Sub-groups use `craft-sub`.
  Professions groups start folded; offer an "Expand all / Collapse all" button when there are many groups.
  Group stats are counts only (items, members, recipe lists, how many are cheaper to craft); no "best skill"
  figure, since the top people are assumed to be at max level.
- **Rows:** white card, 1px `--line` border, 10px radius, `--shadow`, padding `6px 12px`. A coloured 4px left
  border marks something (class colour for a person, green for "guild can craft").
- **Highlighting a winner:** green (`--done`, `--done-soft` background, a small uppercase tag). Don't add extra
  text bubbles when a highlight or a column already says it.
- **Buy or craft (price table):** wherever a consumable's price shows, the auction house price **always** shows
  (some players just buy). Prices are a small **vertical** `ptab` table: per option an AH line, and under it a craft
  line when it can be crafted. Each line: icon | amount | ✓ | crafter. No side-by-side (horizontal) prices.
  - Icons, not words: `inv_misc_coin_02` (gold coins) = auction house, `trade_engineering` (the gear on the
    Professions card on Home) = craft. Either/or items use each option's own icon in place of the coins.
  - **Every option shows both its AH price and its craft cost** (when it can be crafted). The single cheapest way
    across all options gets a green amount and a ✓ (a single item only gets a ✓ when it can also be crafted).
    Click an AH amount to open the live AH page; the per-item price and listing count live in the tooltip.
  - **Prices sit level with the names**: every price line is one name line tall (`--line-h`, 22px) and the price
    cell is top-aligned. On either/or items each option's name is made as tall as its own price lines (1 or 2,
    set from the page script via `--rows`), so the name sits centred beside its AH and craft lines. On phones the
    price table goes under the name instead.
  - **Amounts are left-aligned** and line up down the whole page: the price column is a fixed 300px (qty 48px) in
    every list, and the amount column is at least 106px (fits "5g 42s 60c").
  - **Hovering the craft amount** (tap on touch; it has a dotted underline) shows a **reagent list**: each reagent's
    icon, how many you need for the listed quantity, where it's cheapest (AH, vendor, crafted) and its cost, then
    the total and how much more or less that is than buying. Amounts in the list are left-aligned too.
  - Popovers on a page share one behaviour: wrap them in `[data-pop]` with a `[data-pop-btn]` trigger; hover on a
    mouse, tap to toggle on touch, a tap elsewhere or Escape closes, and they never tick the row's checkbox.
  - When crafting wins, the craft row ends in a **crafter card**: a "Name ▾" / "3 crafters ▾" pill that opens on
    hover (mouse) or tap (touch) and lists each crafter (class-colour bar, skill, **Copy /w** button) plus
    "See on Professions →". With no known crafter it says "no guild crafter yet" and links to Craft or Buy.
  - Links from an either/or item search for **every** option, comma-separated (`?q=A, B, C`); Professions and Craft
    or Buy both read `?q=` and match any of the comma-separated names.
  - All buy/craft maths comes from `assets/craft-cost.js` (`MMCraft`); never copy the calculation into a page.
- **No left sidebars or outliners.** Navigation is the top bar, breadcrumbs and in-page controls.
- **Dropdowns with icons:** a native `<select>` can't show images, so pickers whose options have icons (the spec
  switcher) use the `spec-pick` button + menu: 20px icons, grouped with small uppercase group labels, current
  option in `--accent-soft`, arrow keys, Escape and a click outside close it. Plain text options can stay `<select>`.
- **Small labels:** column headers and mobile cell labels are 10.5–11px, 700 weight, uppercase, `.05–.06em` spacing,
  `--text-3`.
- **Chips for people:** `.who` with `--cc` set to the class colour from `MMGuild.CLASS_COLORS`. A crafter's name
  copies `/w Name ` when clicked; use `MMGuild.copyFrom(button)` on a `[data-copy]` button (shows "Copied!").
  Item quality colours: `.rq2` green, `.rq3` blue, `.rq4` purple; never Wowhead's `q1` (white, invisible on light).
- **Icons:** Wowhead's CDN, `https://wow.zamimg.com/images/wow/icons/large/<name>.jpg`, 4–5px radius,
  1px dark border. A spec-specific item gets a 16px round spec icon with a class-colour ring, not a text tag.
- **Mobile:** test at 390px wide. Grids switch to named `grid-template-areas`; labels come from `data-label`
  via `::before`. Breakpoints in use: 900px (table rows stack), 560px and 520px (phone tweaks).
- **Hover popovers:** show on hover only for `(hover: hover) and (pointer: fine)`. On touch, tap toggles, tapping
  outside, × or Escape closes. A click never pins a popover on a mouse device.

## Writing on the page

Plain, short English. Say what something is for, not how it was built. Buttons and labels: a few words.
Numbers as the game shows them (gold/silver/copper coins via the shared money helpers). A price shows **every
coin from the largest one down, zeros included** ("5g 0s 0c", "65g 8s 0c", "12s 0c"); never leave a coin out.
The only exception is the rounded totals in the cost estimate box.
Credit sources in the footer: Wowhead for icons and tooltips, "Data by Umbral Market" (linked) for prices,
Raid-Helper, the armory and Recipe Registry where used.

## Data and scripts

- Data lives in `data/*.json`, written by GitHub Actions in `.github/workflows/` with scripts in `scripts/`.
  Workflows commit only when the data changed, as `github-actions[bot]`.
- Prices: Umbral Market, `region=eu&set=B&faction=alliance`, cached 60 min in `localStorage`.
- Guild roster and profession levels: `data/guild.json` (armory, daily). Recipes people know:
  `data/known-recipes.json` and `data/recipe-names.json` (Recipe Registry upload). Crafting data: `data/recipes.json`.
  Load guild data through `assets/guild-data.js` (`MMGuild.load()`) and recipes through `assets/craft-cost.js`
  (`MMCraft.load()`); don't fetch them again per page. A page that compares buying and crafting needs AH prices
  for every reagent in `recipes.json` too, not only for its own items.
- Never put API keys or tokens in the site, the repo or the chat. Secrets go in GitHub Actions secrets.

## Shipping a change

1. Bump the `?v=` number on every `style.css`, `app.js`, `guild-data.js` and `craft-cost.js` link you changed, on
   **every** page that loads it (Pages caches for 10 minutes).
2. Check the page at desktop (about 1300px) and phone (390px) widths, light and dark, with no console errors.
3. Push to `main`, wait for the Pages build to finish, then look at the live page on raid.peppej.se.
