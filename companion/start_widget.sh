#!/bin/sh
cd "$(dirname "$0")" || exit 1
nohup python3 jarvis_widget.py "$@" >/dev/null 2>&1 &
