"""Map what TradingView shows (ticker + exchange + interval) to a free data feed we can analyse.

When only a *proxy* exists (e.g. gold spot -> Binance PAXGUSDT, silver -> COMEX futures), the
candles are shifted by the gap between the proxy's last price and TradingView's live price, so
the zones line up with the chart you are looking at.
"""
from __future__ import annotations

import re

CURRENCIES = {"USD", "EUR", "GBP", "JPY", "CHF", "AUD", "NZD", "CAD", "INR", "SGD", "HKD", "CNH", "SEK", "NOK", "ZAR", "MXN", "TRY"}

ALIASES = {
    # metals / energy (proxies are shifted to TradingView's price)
    "XAUUSD": ("PAXGUSDT", True, "gold via Binance PAXG (real-time), shifted to chart price"),
    "GOLD": ("PAXGUSDT", True, "gold via Binance PAXG (real-time), shifted to chart price"),
    "XAUUSDT": ("PAXGUSDT", True, "gold via Binance PAXG, shifted to chart price"),
    "GC1!": ("GC=F", False, "COMEX gold futures (Yahoo, delayed)"),
    "XAGUSD": ("SI=F", True, "silver via COMEX futures (Yahoo, delayed), shifted to chart price"),
    "SILVER": ("SI=F", True, "silver via COMEX futures (Yahoo, delayed), shifted to chart price"),
    "USOIL": ("CL=F", True, "WTI via NYMEX futures (Yahoo, delayed), shifted to chart price"),
    "WTI": ("CL=F", True, "WTI via NYMEX futures (Yahoo, delayed), shifted to chart price"),
    "UKOIL": ("BZ=F", True, "Brent via ICE futures (Yahoo, delayed), shifted to chart price"),
    "CL1!": ("CL=F", False, "NYMEX WTI futures (Yahoo, delayed)"),
    # indices
    "NIFTY": ("^NSEI", False, "Yahoo ^NSEI"),
    "NIFTY50": ("^NSEI", False, "Yahoo ^NSEI"),
    "BANKNIFTY": ("^NSEBANK", False, "Yahoo ^NSEBANK"),
    "SENSEX": ("^BSESN", False, "Yahoo ^BSESN"),
    "SPX": ("^GSPC", False, "Yahoo ^GSPC"),
    "SPX500": ("^GSPC", True, "S&P 500 via Yahoo ^GSPC, shifted to chart price"),
    "US500": ("^GSPC", True, "S&P 500 via Yahoo ^GSPC, shifted to chart price"),
    "NDX": ("^NDX", False, "Yahoo ^NDX"),
    "NAS100": ("^NDX", True, "Nasdaq 100 via Yahoo ^NDX, shifted to chart price"),
    "US100": ("^NDX", True, "Nasdaq 100 via Yahoo ^NDX, shifted to chart price"),
    "DJI": ("^DJI", False, "Yahoo ^DJI"),
    "US30": ("^DJI", True, "Dow via Yahoo ^DJI, shifted to chart price"),
    "DXY": ("DX-Y.NYB", False, "Yahoo DX-Y.NYB"),
    "VIX": ("^VIX", False, "Yahoo ^VIX"),
}

CRYPTO_QUOTES = ("USDT", "USDC", "FDUSD", "BUSD")


def resolve(ticker: str, exchange: str = "") -> dict:
    t = ticker.upper().strip().split(":")[-1]
    ex = (exchange or "").upper().strip()

    if t in ALIASES:
        sym, adjust, note = ALIASES[t]
        return {"symbol": sym, "adjust": adjust, "note": note}
    if t.endswith(CRYPTO_QUOTES):
        return {"symbol": t, "adjust": ex not in ("", "BINANCE"), "note": "Binance (real-time)"}
    # BTCUSD / ETHUSD etc. on Coinbase, Bitstamp, ... -> Binance USDT pair, shifted
    m = re.fullmatch(r"([A-Z0-9]{2,10})(USD|EUR)", t)
    if m and m.group(1) not in CURRENCIES and ex not in ("NASDAQ", "NYSE", "AMEX", "NSE", "BSE"):
        return {"symbol": m.group(1) + "USDT", "adjust": True, "note": f"Binance {m.group(1)}USDT (real-time), shifted to chart price"}
    if len(t) == 6 and t[:3] in CURRENCIES and t[3:] in CURRENCIES:
        return {"symbol": f"{t}=X", "adjust": True, "note": f"Yahoo {t}=X, shifted to chart price"}
    if ex == "NSE":
        return {"symbol": f"{t}.NS", "adjust": False, "note": "Yahoo NSE (delayed)"}
    if ex == "BSE":
        return {"symbol": f"{t}.BO", "adjust": False, "note": "Yahoo BSE (delayed)"}
    if ex in ("LSE",):
        return {"symbol": f"{t}.L", "adjust": False, "note": "Yahoo LSE (delayed)"}
    # Default: US stock / ETF on Yahoo
    return {"symbol": t.replace(".", "-"), "adjust": False, "note": "Yahoo (may be delayed)"}


TV_INTERVALS = {
    "1m": "1m", "1": "1m", "3m": "3m", "3": "3m", "5m": "5m", "5": "5m", "15m": "15m", "15": "15m",
    "30m": "30m", "30": "30m", "45m": "30m", "45": "30m", "1h": "1h", "60": "1h", "2h": "2h", "120": "2h",
    "3h": "2h", "180": "2h", "4h": "4h", "240": "4h", "1d": "1d", "d": "1d", "1w": "1w", "w": "1w",
}
YAHOO_OK = {"1m", "5m", "15m", "30m", "1h", "4h", "1d", "1w"}
YAHOO_FALLBACK = {"3m": "5m", "2h": "1h"}


def interval(tv_interval: str, data_symbol: str, is_crypto: bool) -> str:
    iv = TV_INTERVALS.get((tv_interval or "1h").strip().lower(), "1h")
    if not is_crypto and iv not in YAHOO_OK:
        iv = YAHOO_FALLBACK.get(iv, "1h")
    return iv
