"""Live server: streams candles + recomputed zones/trend to the chart over a WebSocket.

Run:  .venv/bin/uvicorn agent.server:app --port 8000   then open http://localhost:8000
"""
from __future__ import annotations

import asyncio
import time
from pathlib import Path

import pandas as pd
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import analysis as an
from .llm import NoCredentials, model_name, provider
from .data import get_candles, stream_candles

ROOT = Path(__file__).resolve().parent.parent
app = FastAPI(title="Zone Agent")
app.mount("/static", StaticFiles(directory=ROOT / "web"), name="static")
MTF_INTERVALS = ["15m", "1h", "4h", "1d"]


def _clean(o):
    """Make numpy/pandas values JSON-safe."""
    if isinstance(o, dict):
        return {k: _clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [_clean(v) for v in o]
    if hasattr(o, "item"):
        return o.item()
    return o


async def multi_timeframe(symbol: str) -> dict:
    async def one(iv: str):
        try:
            df = await get_candles(symbol, iv)
            a = an.analyze(df, iv)
            return iv, {"label": a["trend"]["label"], "score": a["trend"]["score"]}
        except Exception as e:  # one timeframe failing shouldn't break the rest
            return iv, {"label": "n/a", "score": 0, "error": str(e)}

    return dict(await asyncio.gather(*(one(iv) for iv in MTF_INTERVALS)))


@app.get("/")
async def index():
    return FileResponse(ROOT / "web" / "index.html")


@app.get("/api/analysis")
async def api_analysis(symbol: str = "BTCUSDT", interval: str = "1h"):
    df = await get_candles(symbol, interval)
    return JSONResponse(_clean({"analysis": an.analyze(df, interval), "mtf": await multi_timeframe(symbol)}))


@app.get("/api/brief")
async def api_brief(symbol: str = "BTCUSDT", interval: str = "1h"):
    from .brain import write_brief

    df = await get_candles(symbol, interval)
    a = _clean(an.analyze(df, interval))
    mtf = await multi_timeframe(symbol)
    try:
        text = await asyncio.to_thread(write_brief, symbol, interval, a, mtf)
    except NoCredentials:
        return JSONResponse({"brief": None, "error": "No AI credentials on the server. Run `ant auth login`, or add OPENROUTER_API_KEY=... to the project's .env file, then restart ./start.sh."}, status_code=503)
    except Exception as e:
        return JSONResponse({"brief": None, "error": f"{type(e).__name__}: {e}"}, status_code=503)
    return {"brief": text}


# ------------------------------------------------------------ browser extension API
from pydantic import BaseModel

from . import symbols
from .data import is_crypto

_mtf_cache: dict[str, tuple[float, dict]] = {}


async def _mtf_cached(symbol: str) -> dict:
    hit = _mtf_cache.get(symbol)
    if hit and time.monotonic() - hit[0] < 90:
        return hit[1]
    mtf = await multi_timeframe(symbol)
    _mtf_cache[symbol] = (time.monotonic(), mtf)
    return mtf


async def _tv_analysis(ticker: str, exchange: str, interval: str, price: float | None, limit: int = 500,
                       with_df: bool = False):
    r = symbols.resolve(ticker, exchange)
    iv = symbols.interval(interval, r["symbol"], is_crypto(r["symbol"]))
    df = await get_candles(r["symbol"], iv, limit)
    offset = 0.0
    if r["adjust"] and price and price > 0:
        # Shift the proxy's candles so its last price equals the price on the TradingView chart.
        offset = float(price) - float(df["close"].iat[-1])
        df[["open", "high", "low", "close"]] = df[["open", "high", "low", "close"]] + offset
    a = _clean(an.analyze(df, iv))
    info = {**r, "interval": iv, "offset": offset, "chart_price": price}
    return (a, info, df) if with_df else (a, info)


async def _tv_setups(ticker: str, exchange: str, interval: str, price: float | None):
    from .setups import build_setups

    a, info, df = await _tv_analysis(ticker, exchange, interval, price, limit=1000, with_df=True)
    mtf = await _mtf_cached(info["symbol"])
    hist = await _history(info["symbol"], info["interval"])
    edge = await _edge(info["symbol"], ticker)
    s = _clean(await asyncio.to_thread(build_setups, df, a, mtf, info["interval"], 3, hist, ticker, info["symbol"],
                                       int(time.time()), edge))
    return a, info, mtf, s


_edge_cache: dict[str, tuple[float, dict]] = {}


async def _edge(symbol: str, ticker: str) -> dict | None:
    """Market edge of the setup family on this symbol (15m/1h/4h), recomputed every 6 hours."""
    from .setups import EDGE_TFS, market_edge

    hit = _edge_cache.get(symbol)
    if hit and time.time() - hit[0] < 6 * 3600:
        return hit[1]
    hists = {}
    for iv in EDGE_TFS:
        try:
            hists[iv] = await _history(symbol, iv)
        except Exception:
            hists[iv] = None
    try:
        e = await asyncio.to_thread(market_edge, hists, ticker, symbol)
    except Exception:
        return None
    _edge_cache[symbol] = (time.time(), e)
    return e


_hist_cache: dict[tuple, tuple[float, pd.DataFrame]] = {}


async def _history(symbol: str, iv: str) -> pd.DataFrame:
    """Up to 3000 candles for backtests, cached for 5 minutes (unshifted: backtests work in ATR units)."""
    hit = _hist_cache.get((symbol, iv))
    if hit and time.monotonic() - hit[0] < 300:
        return hit[1]
    df = await get_candles(symbol, iv, 3000)
    _hist_cache[(symbol, iv)] = (time.monotonic(), df)
    return df


@app.get("/api/setups")
async def api_setups(ticker: str, exchange: str = "", interval: str = "1h", price: float | None = None):
    """Rule-based trade setups with historical win rates. Fast, no AI."""
    try:
        a, info, mtf, s = await _tv_setups(ticker, exchange, interval, price)
    except Exception as e:
        return JSONResponse({"error": f"No data for {ticker} ({type(e).__name__}: {e})"}, status_code=404)
    return {**s, "price": a["price"], "atr": a["atr"], "source": info}


class DecideBody(BaseModel):
    ticker: str
    exchange: str = ""
    interval: str = "1h"
    price: float | None = None
    screenshot: str | None = None  # data:image/jpeg;base64,...
    screen_text: str = ""
    news: bool = True
    one_per_day: bool = False


@app.post("/api/decide")
async def api_decide(body: DecideBody):
    """Setups + Claude's final call using news (web search), higher timeframes and the screen."""
    from .decide import decide

    try:
        a, info, mtf, s = await _tv_setups(body.ticker, body.exchange, body.interval, body.price)
    except Exception as e:
        return JSONResponse({"error": f"No data for {body.ticker}: {e}"}, status_code=404)
    base = {**s, "price": a["price"], "atr": a["atr"], "source": info}
    if not s["setups"]:
        base["decision"] = {"decision": "NO_TRADE", "setup_index": None,
                            "headline": "No setup with at least 1:1 reward:risk near price right now."}
        return base
    img, mime = None, "image/jpeg"
    if body.screenshot and body.screenshot.startswith("data:image/") and "," in body.screenshot:
        head, img = body.screenshot.split(",", 1)
        mime = head[5:].split(";")[0]
    label = f"{body.ticker} ({body.exchange or '?'})"
    try:
        out = await asyncio.to_thread(decide, label, info["interval"], info, a, mtf, s, screen_text=body.screen_text,
                                      image_b64=img, image_type=mime, news=body.news, one_per_day=body.one_per_day)
    except NoCredentials:
        return JSONResponse({**base, "error": "No AI credentials on the server. Run `ant auth login`, or add OPENROUTER_API_KEY=... to the project's .env file, then restart ./start.sh."[:-1] + " The setups and win rates above still work without it."}, status_code=200)
    except Exception as e:
        return JSONResponse({**base, "error": f"AI step failed: {type(e).__name__}: {e}"}, status_code=200)
    return {**base, **out}


@app.get("/api/health")
async def health():
    return {"ok": True, "ai": provider(), "model": model_name()}


@app.get("/api/tv")
async def api_tv(ticker: str, exchange: str = "", interval: str = "1h", price: float | None = None):
    try:
        a, info = await _tv_analysis(ticker, exchange, interval, price)
    except Exception as e:
        return JSONResponse({"error": f"No data for {ticker} ({type(e).__name__}: {e})"}, status_code=404)
    return {"analysis": a, "mtf": await _mtf_cached(info["symbol"]), "source": info}


class AskBody(BaseModel):
    ticker: str
    exchange: str = ""
    interval: str = "1h"
    price: float | None = None
    question: str = ""
    history: list[dict] = []


@app.post("/api/ask")
async def api_ask(body: AskBody):
    from .brain import ask, write_brief

    try:
        a, info = await _tv_analysis(body.ticker, body.exchange, body.interval, body.price)
    except Exception as e:
        return JSONResponse({"answer": None, "error": f"No data for {body.ticker}: {e}"}, status_code=404)
    mtf = await _mtf_cached(info["symbol"])
    label = f"{body.ticker} ({body.exchange or '?'})"
    try:
        if body.question.strip():
            text = await asyncio.to_thread(ask, label, info["interval"], a, mtf, body.question.strip(), body.history)
        else:
            text = await asyncio.to_thread(write_brief, label, info["interval"], a, mtf)
    except NoCredentials:
        return JSONResponse({"answer": None, "error": "No AI credentials on the server. Run `ant auth login`, or add OPENROUTER_API_KEY=... to the project's .env file, then restart ./start.sh."}, status_code=503)
    except Exception as e:
        return JSONResponse({"answer": None, "error": f"{type(e).__name__}: {e}"}, status_code=503)
    return {"answer": text}


@app.websocket("/ws")
async def ws_live(ws: WebSocket, symbol: str = "BTCUSDT", interval: str = "1h"):
    await ws.accept()
    try:
        df = await get_candles(symbol, interval)
    except Exception as e:
        await ws.send_json({"type": "error", "msg": f"Could not load {symbol}: {e}"})
        await ws.close()
        return

    analysis = _clean(an.analyze(df, interval))
    mtf = await multi_timeframe(symbol)
    await ws.send_json({"type": "snapshot", "symbol": symbol, "interval": interval,
                        "candles": df.to_dict("records"), "analysis": analysis, "mtf": mtf})

    gate = an.AlertGate()
    gate.new(analysis["alerts"], analysis["atr"], time.time())  # snapshot already shows these
    last_analysis = last_mtf = time.monotonic()

    try:
        async for c in stream_candles(symbol, interval):
            closed = c.pop("closed")
            if int(df["time"].iat[-1]) == c["time"]:
                df.iloc[-1, df.columns.get_indexer(list(c))] = list(c.values())
            elif c["time"] > int(df["time"].iat[-1]):
                df = pd.concat([df, pd.DataFrame([c])], ignore_index=True).tail(800).reset_index(drop=True)
            await ws.send_json({"type": "tick", "candle": c})

            now = time.monotonic()
            if closed or now - last_analysis > 5:  # recompute on bar close, else at most every 5s
                analysis = _clean(an.analyze(df, interval))
                last_analysis = now
                if now - last_mtf > 120:
                    mtf = await multi_timeframe(symbol)
                    last_mtf = now
                await ws.send_json({"type": "analysis", "analysis": analysis, "mtf": mtf})
                for a in gate.new(analysis["alerts"], analysis["atr"], time.time()):
                    await ws.send_json({**a, "type": "alert", "kind": a["type"]})
    except WebSocketDisconnect:
        pass
