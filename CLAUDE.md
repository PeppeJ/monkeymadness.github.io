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
| Raid Strategy | `raids/` | Raid picker (`#/`), then one page per raid (`#/barrow-deeps`, `#/barrow-deeps/<boss>`): bosses, abilities, tips per role/class/spec |
| Raid Consumables | `consumables/` | Spec list with an "on this page" column on the right (no left sidebar), 1180px wide |
| Craft or Buy | `crafting/` | Every consumable: AH price, craft cost, guild crafters |
| Professions | `professions/` | Members with 225+ in a profession, grouped by profession, with recipe lists |

Nav order is always **Home, Raid Strategy, Raid Consumables, Craft or Buy, Professions**, and the Home page cards follow the same
order. A new page gets a link in the `topnav` of **every** page (with `class="current"` on its own page) and a card
on Home, in the same position.

**Hidden pages:** a page that isn't ready for the guild yet keeps its nav links and Home card but marks them
`data-hidden-page` (Raid Strategy is hidden for now). They only show once someone opts in with the **"Show work in
progress"** `toggle-chip` next to the "Pages" heading on Home (stored in `localStorage` as `mm:show-hidden`;
`?preview=1` / `?preview=0` on any page still work as a shortcut). Every page carries the small inline script after
the `style.css` link that sets `html.show-hidden`, so the choice holds on every page. The page itself still works by its URL.
Hidden pages are always marked as work in progress, so nobody mistakes them for finished: the nav link gets an
amber "WIP" pill (CSS), the Home card a `wip-tag` "Work in progress" pill and a dashed border, and the page itself a
`wip-banner` at the top of `main` saying it isn't ready for the guild yet. To launch a page, remove its
`data-hidden-page` attributes, its `wip-tag` and its `wip-banner`.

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
  (some players just buy). Prices are a small `ptab` table with **one line per option**, level with its name:
  icon | AH amount | craft chip. No separate craft lines and no side-by-side amounts.
  - Icons, not words: `inv_misc_coin_02` (gold coins) = auction house, `trade_engineering` (the gear on the
    Professions card on Home) = craft. Either/or items use each option's own icon in place of the coins.
  - **Craft chip:** when crafting an option is cheaper than buying it (or it has no listing), a green pill follows
    its AH amount: gear icon, "save 12%" ("craft" with no listing), then "· Name" / "· 3 crafters". On phones the
    crafter part is hidden; it's in the card. Craft costs that don't beat buying aren't shown (Craft or Buy has them).
  - The single cheapest way across all options is marked, only when there was a choice (either/or, or a chip):
    buying wins = the amount turns green on a soft green background (`--done-soft`), **no ✓**; crafting wins =
    a ✓ inside the chip. The ✓ belongs to the craft chip only.
    Click an AH amount to open the live AH page; the per-item price and listing count live in the tooltip.
  - **Chips line up**: every column has a fixed width (icon 18px, amount 124px to fit "539g 40s 60c"),
    and the price column is a fixed 380px (qty 48px) in every list, so amounts and chips start at the same left
    edge down the whole page. Every line is one name line tall (`--line-h`, 22px); the price cell is top-aligned.
    On phones the price table goes under the name instead.
  - **Hovering the chip** (tap on touch) opens one card: the **reagent list** (each reagent's icon, how many you
    need for the listed quantity, where it's cheapest (AH, vendor, crafted) and its cost, then the total and how
    much less that is than buying), then **Guild crafters** (class-colour bar, skill, **Copy /w** button) and
    "See on Professions →". With no known crafter it shows the "No guild crafter" pill and links to Craft or Buy.
  - **Vendor items** (reagents, seeds, runes, vials): anything every vendor sells **always** shows the vendor price
    with a `VENDOR` source pill in the chip column, and is counted at that price in totals and craft costs, even
    when a few AH listings undercut it; the AH price goes in the tooltip. The amount links to Wowhead's "Sold by" tab. Vendor prices come from `recipes.json` via `MMCraft` (`trustedVendor`, `vendorPrice`);
    bundle-priced items (Symbol of Kings, 20 for 30s) are divided in `scripts/build-recipes.mjs` (`VENDOR_BUNDLE`).
    An item Wowhead also lists as a drop only counts as a vendor item when it's in `ALWAYS_SOLD` in
    `assets/craft-cost.js` (sold in unlimited supply anyway: Flash Powder, Refreshing Spring Water, Morning Glory Dew).
  - **Source pills, one look everywhere:** wherever a price says where it comes from (a vendor line, the reagent
    list in the craft card, Craft or Buy's breakdown and recipe price), it's `MMCraft.srcTag(how)`: a small uppercase
    pill, `VENDOR` amber, `AH` blue, `CRAFTED` green, "No listing" in grey italics. Every reagent line carries one,
    on every page and at every width (never hidden on phones). No plain-text or lowercase source labels.
  - **No listing → how to get it:** when an item has no AH listing and no craft chip, the line shows the Guild Items
    tab's "How to get" text (map icon `inv_misc_map_01`) instead of "no listing", linked to "Get it link" when set.
    Entries that aren't items at all (Repair) have no Item ID and show only that text; they're never "missing".
  - **Quest rewards** (Blasted Lands buffs, Jujus, any quest item): "Get it link" points at the **quest**, never the
    quest giver, and "How to get" names it ("Blasted Lands quest: Snickerfang Jowls"). Hovering the link (tap on touch, where the
    first tap opens the card) shows a "Turn in" card from the Guild Items "Turn in" column: each item's icon, count,
    an `AH` source pill and its AH cost when listed, the total, then "See the quest on Wowhead →".
  - Popovers on a page share one behaviour: wrap them in `[data-pop]` with a `[data-pop-btn]` trigger; hover on a
    mouse, tap to toggle on touch, a tap elsewhere or Escape closes, and they never tick the row's checkbox.
  - Links from an either/or item search for **every** option, comma-separated (`?q=A, B, C`); Professions and Craft
    or Buy both read `?q=` and match any of the comma-separated names.
  - All buy/craft maths comes from `assets/craft-cost.js` (`MMCraft`); never copy the calculation into a page.
- **Spec list (Raid Consumables):** one list, never a separate raid-wide block at the bottom. Tiers are
  **Mandatory, Recommended, Extra** (the sheet may still say "Minimum"; the code maps it). Inside each tier the items
  are grouped by who they're for, in this order: the spec, "All <role>", "Everyone in the raid", then Engineers
  (only when "I have Engineering" is ticked). The tier still reads as **one unified list**: no labels or
  headers (no "spec", "All <role>" or "Everyone" sub-headers), no coloured rails, no indent, and the same 6px gap
  between groups as between rows. Rows carry no extra spec marker.
- **Collapsible tiers:** only the tiers fold (`<details data-fold>`, remembered in `localStorage`); groups inside a
  tier never fold on their own. A tier header shows progress as a pill right after the tier name, before its hint:
  a small bar in the tier colour and "ticked / total", green with a ✓ when all are ticked, visible when folded.
  There is **no** "tick everything in this block" checkbox.
- **Options bar:** page-wide settings sit in one small `.options` bar right under the cost estimate, never in the
  top bar or at the bottom of the list: a small uppercase "Options" label, then `toggle-chip` toggles on the left
  ("I have Engineering", "Hide packed"), then plain `opt-btn` actions pushed to the right ("Expand all / Collapse
  all", "Reset checkboxes"). Settings are remembered in `localStorage`.
- **Rebuff per death:** one box inside the cost estimate, under the four totals: icons of the buffs you lose, then
  "Mandatory" and "Mandatory + Recommended" for **one of each**, then a line saying what stays. Which buffs count is
  `CONFIG.lostOnDeath` in `consumables/app.js`; go by the "Persists through death" flag on Wowhead's WoW Forever
  spell pages, not by guides (they disagree). Lost: elixirs, firewaters, Jujus, Gift of Arthas, Blasted Lands buffs,
  alcohol, Dragonbreath Chili. Kept: flasks, food (Well Fed), weapon oils and stones, staff scrolls. Potions, runes,
  reagents and Extra items never count. Only one Blasted Lands buff and one alcohol are counted (the first on the
  list). A new buff item that isn't an "Elixir" needs adding there.
- **Either/or items:** no stacked or fanned icon. Each option gets its own 22px icon in the icon column, one name
  line tall, level with its name and its price line, with a thin 1px `--line` rule between options across icon,
  name and price so each option reads as its own line. On phones (≤860px), where names can wrap, the icon moves
  inline in front of each name (20px) and the rule runs under the names.
- **No left sidebars or outliners.** Navigation is the top bar, breadcrumbs and in-page controls.
- **Dropdowns with icons:** a native `<select>` can't show images, so pickers whose options have icons (the spec
  switcher) use the `spec-pick` button + menu: 20px icons, grouped with small uppercase group labels, current
  option in `--accent-soft`, arrow keys, Escape and a click outside close it. Plain text options can stay `<select>`.
- **Small labels:** column headers and mobile cell labels are 10.5–11px, 700 weight, uppercase, `.05–.06em` spacing,
  `--text-3`.
- **No guild crafter:** wherever a crafter list would be and nobody in the guild has the recipe, say so with the
  `.no-crafter` pill ("No guild crafter": muted, dashed border); never leave the spot blank. The craft chip says
  "· no guild crafter" (muted italic) in place of the name, and keeps it on phones, where that chip moves to its
  own line under the amount. Craft or Buy shows the pill in its Guild crafters cell (phones too) and breakdown.
- **Chips for people:** `.who` with `--cc` set to the class colour from `MMGuild.CLASS_COLORS`. A crafter's name
  copies `/w Name ` when clicked; use `MMGuild.copyFrom(button)` on a `[data-copy]` button (shows "Copied!").
  Item quality colours: `.rq2` green, `.rq3` blue, `.rq4` purple; never Wowhead's `q1` (white, invisible on light).
- **Icons:** Wowhead's CDN, `https://wow.zamimg.com/images/wow/icons/large/<name>.jpg`, 4–5px radius,
  1px dark border. A spec-specific item gets a 16px round spec icon with a class-colour ring, not a text tag.
- **Mobile:** test at 390px wide. Grids switch to named `grid-template-areas`; labels come from `data-label`
  via `::before`. Breakpoints in use: 900px (table rows stack), 560px and 520px (phone tweaks). Nothing may spill
  out of its box: on Craft or Buy at ≤520px the AH box gets the full width and craft cost goes on the line under it.
- **Raid Strategy:** all content comes from its own sheet (see Data); a new raid is only new rows, no new page or
  folder. A raid page shows **one boss at a time**: boss tabs (icon, number, name; they wrap on desktop and scroll
  sideways on phones), then one boss card with a prev/next pager. The card has two columns (one on ≤900px):
  - **left:** "Overview" (the summary in larger text, the Everyone tips with no ability as bullets, Info lines,
    maps), then "Timeline": abilities and `Phase` rows in sheet order on a rail, the timer in an amber gutter on the
    left, each ability's Everyone tips as **numbered steps** on a subtle box (the order matters: "run first, then
    cast"). **Position maps** sit right where they apply: a 220px thumbnail (full width up to 320px on phones)
    under the overview, an ability or a phase, with a small uppercase "Positions" label and the caption beside it;
    a click opens the big image in a `dialog` (click or Escape closes). A marked raid-map
    thumbnail is labelled "Raid map", shows the map zoomed in on the boss's room with an amber pin, and the big view
    shows the whole map with the same pin. Positions that change during the fight get
    one map per ability or phase, never one big map for the whole fight;
  - **right:** "What you do": the role/class/spec tips, grouped under a heading per audience (roles, then classes,
    then specs; class headings get the class-colour ring), each bullet starting with its ability (icon + bold) unless
    the text already does; then Bring (links to Craft or Buy `?q=`) and a folded Loot list.
  The toolbar is only the `spec-pick`, **Show all specs** first; no search box. A tip only shows for the spec it's
  for; `{Class: ...}` parts show with a tag in Show all. Keep the padding generous and the pills few: one tag per
  inline class part, no pill per tip. The picked spec is shared with Raid Consumables (`raid-consumables:spec:v1`,
  same `role/spec` slugs), so keep the spec list in `raids/app.js` (`ROLES`) in step with the sheet's spec sections.
- **Hover popovers:** show on hover only for `(hover: hover) and (pointer: fine)`. On touch, tap toggles, tapping
  outside, × or Escape closes. A click never pins a popover on a mouse device.

## Writing on the page

Plain, short English. Say what something is for, not how it was built. Buttons and labels: a few words.
Numbers as the game shows them (gold/silver/copper coins via the shared money helpers). The coin icons are the
game's own money icons (`Interface\MoneyFrame\UI-GoldIcon`, `UI-SilverIcon`, `UI-CopperIcon` from the WoW: Forever
client, in `assets/coins/`), shown at 1em; never a redrawn or third-party coin. The game only ships them at 16x16. A price shows **every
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
- The list itself lives in the guild's Google Sheet (tabs "Guild List" and "Guild Items"; `consumables/snapshot.json`
  is the fallback copy, refresh it when the sheet changes a lot). Guild Items columns: Item, Item ID, Icon, Max stack,
  How to get, Get it link, Turn in (a quest reward's turn-in items: `3 Snickerfang Jowl (8391), 2 Blasted Boar Lung
  (8392)`, ending in `→ 3` when one turn-in gives 3; the Recipes workflow fetches their names and icons into `recipes.json` without adding them to Craft or
  Buy). Run the Recipes workflow after adding items so their craft and vendor data exist.
- **Either/or options in the list:** wherever an item has a same-buff alternative, list it as Or / Or 2 on every row
  that carries the item (Juju Might, Winterfall Firewater, Distilled Firewater). Every food row lists the other
  foods with the same buff (or a close one, said in the note): Strength, Agility, Stamina, spell damage, healing, Intellect. Firewaters only buff melee, so
  hunters get Juju Might alone. Elixir of Minor Force (+1 Physical damage) is Extra in the Tanks, Melee DPS and
  Ranged DPS role essentials.
- **Raid Strategy sheet:** its own Google Sheet, "Monkey Madness – Raid Strategy"
  (`1FwVh9j8PWwiG8cZ_4NBjiuDdI6CYLdu4bg3vco3z4Cc`, `CONFIG.sheetId` in `raids/app.js`), tab "Raid Strategy", shared
  "anyone with the link can view" so the page can read it; `raids/snapshot.json` is the fallback copy. Item icons for
  Bring lines still come from the guild sheet's Guild Items tab (`CONFIG.itemsSheetId`). All cells are formatted as
  plain text so timers like `4:00` or `20%` stay as typed. Columns `Raid | Boss | For | Name | Text | Timer | Icon |
  Link`, one row per line on the page, in page order.
  `For` is `Summary`, `Setup`, `Info` (Name = label), `Ability` (Name, Text, Timer, Icon), `Phase` (Name, Text,
  Timer: a divider in the timeline), `Bring` (Name = item), `Loot` (Name = item, Text = slot), `Map` (Link = an image
  URL or the file name of an image in `raids/maps/`, Text = caption; a URL ending in `#x,y` (percent across,
  percent down) marks that spot with a pin and the thumbnail zooms in on it. Each boss has a Map row right after
  Setup pointing at the in-game raid map on Wowhead's CDN
  (`https://wow.zamimg.com/images/wow/classicplus/maps/enus/original/16871.jpg#x,y`, spots from Wowhead's zone
  page pins); it shows under the ability or phase its Name
  names, else under the Ability or Phase row above it, else in the overview), or who a tip is for: `Everyone`, a role (`Tank`, `Healer`, `Melee`, `Ranged`, `Caster`, `DPS`), a class or a
  spec (`Frost Mage`, `Holy Paladin`), comma-separated. A tip's Name ties it to that ability: an `Everyone` tip with
  a Name is a numbered step under that ability in the timeline; other tips go in "What you do". Text takes
  `**bold**`, `[Ability name]` (shows that ability's icon) and `{Mage, Priest: text only they see}`.
  Rows with an empty Boss describe the raid. Refresh the snapshot when the sheet changes a lot.
- **Quantities:** every consumable is a full stack (`stack` in the Qty column, so it follows the item's Max stack in
  Guild Items, taken from the "Max Stack" on Wowhead's WoW Forever tooltip; fill that in for every item that stacks),
  flasks are `2`. Items that don't stack keep a plain number: Lesser Mana Oil and Wizard Oil `2`, Blasted Lands buffs `1`
  (unique), Field Repair Bot 74A `1` (Extra, Engineers only), Soul Shards `20`. Class reagents and ammo follow the List content rule below.
- **"How it works" box:** says what kind of thing each tier holds, never exact amounts (the list has those).
- **Rumsey Rum Black Label** is Mandatory for every spec (in each role's essentials).
- **Protection potions** (fire, shadow, nature, arcane) are all Extra, never Recommended.
- **List content:** every spec's Mandatory tier includes its class reagents: 2 stacks of the ones used every raid
  (Arcane Powder, Sacred Candle, Wild Thornroot, Symbol of Kings, Flash Powder), 1 stack of rarely used ones (combat
  res seeds, Ankh, Symbol of Divinity, portal runes, Blinding Powder). Hunters carry ammo, Warlocks Soul Shards.
  "Repair" is a Mandatory entry for Everyone (raid-wide), so it shows on every spec page.
- Never put API keys or tokens in the site, the repo or the chat. Secrets go in GitHub Actions secrets.

## Working in Claude

`_dev/README.md` has the cloud environment settings (network allowlist, setup script), the page checker
`_dev/preview.py` and how to wait for a Pages build. `.claude/settings.json` installs Playwright when a session
starts. Scratch pages and screenshots stay out of the repo (`.gitignore`); `_dev/` isn't published by Pages.

## Shipping a change

1. Bump the `?v=` number on every `style.css`, `app.js`, `guild-data.js` and `craft-cost.js` link you changed, on
   **every** page that loads it (Pages caches for 10 minutes).
2. Check the page at desktop (about 1300px) and phone (390px) widths, light and dark, with no console errors:
   `python3 _dev/preview.py <page> ...` does all four and lists errors and anything spilling out of its box.
   Look at the screenshots in `_dev/shots/`, don't just read the output.
3. Push to `main` (no pull requests, the guild leader wants changes merged directly), wait for the Pages build to finish, then look at the live page on raid.peppej.se.
