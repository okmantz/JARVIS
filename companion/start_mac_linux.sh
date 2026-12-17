#!/bin/sh
cd "$(dirname "$0")" || exit 1
[ -d .venv ] || python3 -m venv .venv
.venv/bin/pip install -q -r requirements.txt
.venv/bin/python -m playwright install chromium || echo "In-app browser not installed; everything else still works."
exec .venv/bin/python jarvis_companion.py "$@"
