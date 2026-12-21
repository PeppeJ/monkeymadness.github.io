# Working on this site with Claude

Everything a Claude Code session needs to work on raid.peppej.se lives in this repo:
`CLAUDE.md` (house rules, loaded automatically), this folder (tools), and `.claude/settings.json`
(installs the tools when a session starts). The only thing kept outside the repo is the cloud
environment's network settings below, which you set once on claude.ai.

## The cloud environment (set up once)

At [claude.ai/code](https://claude.ai/code), open the environment selector under the message box,
choose **New environment**, and fill in:

- **Name:** `Monkey Madness site`
- **Network access:** **Limited**, with **Allow package managers** checked, and these **Allowed domains**
  (one per line):

  ```
  raid.peppej.se
  umbralmarket.com
  docs.google.com
  *.wowhead.com
  wow.zamimg.com
  fonts.googleapis.com
  fonts.gstatic.com
  worldofwarcraft.blizzard.com
  ```

  What each is for: the live site (checking a change after it ships), AH prices, the guild's Google Sheet,
  Wowhead data and tooltips, item icons, the Inter font, and the armory (guild roster script).
  GitHub needs no entry; it has its own route.
- **Setup script:**

  ```bash
  #!/bin/bash
  pip install --break-system-packages playwright || true
  ```

- **Environment variables:** none. Never put the Raid-Helper key or any token here: secrets stay in
  GitHub Actions secrets (see CLAUDE.md).

Then start sessions on the `PeppeJ/monkeymadness.github.io` repository with that environment selected.
To edit the guild's Google Sheet from a session, turn on the Google Sheets (or Google Drive) connector.

## Checking a page: `_dev/preview.py`

Serves the working copy in headless Chrome and screenshots each page at desktop (1300px) and phone
(390px), light and dark, the four checks CLAUDE.md asks for. It lists console errors and anything that
spills out of its box.

```bash
python3 _dev/preview.py consumables/#/melee-dps/rogue crafting/ professions/ index.html
python3 _dev/preview.py --only phone-dark,desktop-light consumables/#/healers/holy-paladin
python3 _dev/preview.py --offline crafting/        # no outside calls: stand-in prices, sheet and icons
python3 _dev/preview.py --full professions/        # whole page, not just the first screen
```

Screenshots go to `_dev/shots/` (ignored by git). Real prices, the live sheet and real icons load when the
environment allows those hosts; otherwise the page gets stand-ins: the sheet from
`consumables/snapshot.json`, made-up prices (the same every run), and coloured squares for icons.

## Shipping

Follow "Shipping a change" in CLAUDE.md: bump the `?v=` numbers, check with `preview.py`, push to `main`,
wait for the Pages build, then look at the live page. To wait for the build:

```bash
sha=$(git rev-parse HEAD)
until [ "$(gh api "repos/PeppeJ/monkeymadness.github.io/actions/runs?per_page=1&head_sha=$sha" \
  --jq '.workflow_runs[0] | "\(.status) \(.conclusion)"')" = "completed success" ]; do sleep 10; done
```

Data workflows (`.github/workflows/`) can be started by hand: `gh workflow run recipes.yml --ref main`.
