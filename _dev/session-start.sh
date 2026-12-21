#!/bin/bash
# Runs when a Claude Code session starts in this repo (see .claude/settings.json).
# Makes sure the page checker in _dev/preview.py can run. Quick when everything is already there.
if ! python3 -c "import playwright" 2>/dev/null; then
  pip install -q --break-system-packages playwright >/dev/null 2>&1 || pip install -q playwright >/dev/null 2>&1 || true
fi
exit 0
