#!/usr/bin/env bash
# One-command start: creates the virtualenv on first run, then serves http://localhost:8000
set -e
cd "$(dirname "$0")"
[ -d .venv ] || { python3 -m venv .venv && .venv/bin/pip install -q -r requirements.txt; }
( sleep 2 && open "http://localhost:8000" ) >/dev/null 2>&1 &
exec .venv/bin/uvicorn agent.server:app --port 8000
