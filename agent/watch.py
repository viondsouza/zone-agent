"""Headless watcher: monitors symbols live and sends macOS notifications on zone / structure alerts.

    .venv/bin/python -m agent.watch BTCUSDT:15m ETHUSDT:1h AAPL:1h
"""
from __future__ import annotations

import asyncio
import subprocess
import sys
import time
from datetime import datetime

import pandas as pd

from . import analysis as an
from .data import get_candles, stream_candles


def notify(title: str, msg: str) -> None:
    print(f"[{datetime.now():%H:%M:%S}] {title}: {msg}", flush=True)
    if sys.platform == "darwin":
        safe = lambda s: s.replace("\\", "").replace('"', "'")
        subprocess.run(["osascript", "-e", f'display notification "{safe(msg)}" with title "{safe(title)}" sound name "Glass"'],
                       check=False)


async def watch(symbol: str, interval: str) -> None:
    df = await get_candles(symbol, interval)
    a = an.analyze(df, interval)
    gate = an.AlertGate()
    gate.new(a["alerts"], a["atr"], time.time())  # don't notify for what's already true at start
    print(f"{symbol} {interval}: {a['trend']['label']} ({a['trend']['score']}) · "
          f"S {an.fmt(a['nearest_support']['top']) if a['nearest_support'] else '—'} · "
          f"R {an.fmt(a['nearest_resistance']['bottom']) if a['nearest_resistance'] else '—'}", flush=True)
    last_trend = a["trend"]["label"]

    async for c in stream_candles(symbol, interval):
        closed = c.pop("closed")
        if int(df["time"].iat[-1]) == c["time"]:
            df.iloc[-1, df.columns.get_indexer(list(c))] = list(c.values())
        elif c["time"] > int(df["time"].iat[-1]):
            df = pd.concat([df, pd.DataFrame([c])], ignore_index=True).tail(800).reset_index(drop=True)
        a = an.analyze(df, interval)
        for x in gate.new(a["alerts"], a["atr"], time.time()):
            notify(f"{symbol} {interval}", x["msg"])
        if closed and a["trend"]["label"] != last_trend:
            notify(f"{symbol} {interval}", f"Trend changed: {last_trend} → {a['trend']['label']}")
            last_trend = a["trend"]["label"]


async def main(pairs: list[str]) -> None:
    jobs = []
    for p in pairs:
        sym, _, iv = p.partition(":")
        jobs.append(watch(sym.upper(), iv or "15m"))
    await asyncio.gather(*jobs)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1:] or ["BTCUSDT:15m"]))
