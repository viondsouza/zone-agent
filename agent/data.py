"""Market data providers.

- Crypto (e.g. BTCUSDT): Binance public REST + WebSocket, real-time, no API key.
- Everything else (AAPL, EURUSD=X, ^NSEI, RELIANCE.NS, GC=F ...): Yahoo Finance via yfinance,
  polled (Yahoo data can be delayed depending on the exchange).
"""
from __future__ import annotations

import asyncio
import json
from typing import AsyncIterator

import pandas as pd
import urllib.request

BINANCE_REST = "https://data-api.binance.vision/api/v3/klines"
BINANCE_WS = "wss://stream.binance.com:9443/ws/{sym}@kline_{iv}"

YF_INTERVAL = {"1m": "1m", "5m": "5m", "15m": "15m", "30m": "30m", "1h": "60m", "4h": "60m", "1d": "1d", "1w": "1wk"}
# Longest history Yahoo serves per interval (intraday < 1h is capped at 60 days, 1h at 730 days).
YF_PERIOD = {"1m": "7d", "5m": "60d", "15m": "60d", "30m": "60d", "60m": "730d", "1d": "10y", "1wk": "max"}


def is_crypto(symbol: str) -> bool:
    s = symbol.upper()
    return s.endswith(("USDT", "USDC", "BUSD", "FDUSD")) or (s.endswith("BTC") and len(s) > 4)


def _binance_klines(symbol: str, interval: str, limit: int = 500) -> pd.DataFrame:
    rows: list = []
    end = None
    while len(rows) < limit:  # Binance returns at most 1000 candles per request: page backwards
        n = min(1000, limit - len(rows))
        url = f"{BINANCE_REST}?symbol={symbol.upper()}&interval={interval}&limit={n}" + (f"&endTime={end}" if end else "")
        with urllib.request.urlopen(url, timeout=10) as r:
            batch = json.loads(r.read())
        if not batch:
            break
        rows = batch + rows
        end = batch[0][0] - 1
        if len(batch) < n:
            break
    df = pd.DataFrame(rows).iloc[:, :6]
    df.columns = ["time", "open", "high", "low", "close", "volume"]
    df["time"] = (df["time"] // 1000).astype("int64")
    for c in ("open", "high", "low", "close", "volume"):
        df[c] = df[c].astype(float)
    return df


def _yf_klines(symbol: str, interval: str, limit: int = 600) -> pd.DataFrame:
    import yfinance as yf

    yiv = YF_INTERVAL.get(interval, "60m")
    raw = yf.Ticker(symbol).history(period=YF_PERIOD[yiv], interval=yiv, auto_adjust=False)
    if raw.empty:
        raise ValueError(f"No data for {symbol}")
    raw = raw.rename(columns=str.lower)[["open", "high", "low", "close", "volume"]]
    if interval == "4h":  # Yahoo has no 4h: resample hourly bars
        raw = raw.resample("4h").agg({"open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"}).dropna()
    df = raw.reset_index()
    # Unit-safe epoch seconds (pandas 3 may store datetimes at s/ms/us resolution, not ns).
    ts = pd.to_datetime(df.iloc[:, 0], utc=True)
    df["time"] = ((ts - pd.Timestamp("1970-01-01", tz="UTC")) // pd.Timedelta(seconds=1)).astype("int64")
    return df[["time", "open", "high", "low", "close", "volume"]].tail(max(limit, 600)).reset_index(drop=True)


async def get_candles(symbol: str, interval: str, limit: int = 500) -> pd.DataFrame:
    fn = _binance_klines if is_crypto(symbol) else _yf_klines
    return await asyncio.to_thread(fn, symbol, interval, min(limit, 5000))


async def stream_candles(symbol: str, interval: str) -> AsyncIterator[dict]:
    """Yields {'time','open','high','low','close','volume','closed'} for the forming bar."""
    if is_crypto(symbol):
        import websockets

        url = BINANCE_WS.format(sym=symbol.lower(), iv=interval)
        while True:
            try:
                async with websockets.connect(url, ping_interval=20) as ws:
                    async for msg in ws:
                        k = json.loads(msg)["k"]
                        yield {
                            "time": k["t"] // 1000, "open": float(k["o"]), "high": float(k["h"]),
                            "low": float(k["l"]), "close": float(k["c"]), "volume": float(k["v"]),
                            "closed": bool(k["x"]),
                        }
            except (OSError, websockets.ConnectionClosed):
                await asyncio.sleep(2)  # reconnect
    else:
        last_time = None
        while True:
            try:
                df = await get_candles(symbol, interval)
                row = df.iloc[-1]
                t = int(row["time"])
                yield {
                    "time": t, "open": float(row["open"]), "high": float(row["high"]),
                    "low": float(row["low"]), "close": float(row["close"]),
                    "volume": float(row["volume"]), "closed": last_time is not None and t != last_time,
                }
                last_time = t
            except Exception:
                pass
            await asyncio.sleep(15)
