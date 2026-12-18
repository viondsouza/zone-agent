"""Backtest report: replays every setup type on several markets and timeframes, after trading costs,
and compares it with a random-entry baseline. Writes reports/backtest.md.

Run:  .venv/bin/python -m agent.report
"""
from __future__ import annotations

import asyncio
import datetime as dt
import time
from pathlib import Path

import numpy as np

from . import analysis as an
from .data import get_candles
from .setups import DEFAULT_PLAN, MAX_HOLD, PLANS, backtest, cost_pct

MARKETS = [  # (label, data symbol, ticker used for cost)
    ("Gold (XAUUSD)", "PAXGUSDT", "XAUUSD"),
    ("EURUSD", "EURUSD=X", "EURUSD"),
    ("GBPUSD", "GBPUSD=X", "GBPUSD"),
    ("BTCUSDT", "BTCUSDT", "BTCUSDT"),
    ("ETHUSDT", "ETHUSDT", "ETHUSDT"),
    ("NIFTY 50", "^NSEI", "NIFTY"),
    ("S&P 500", "^GSPC", "SPX"),
]
TIMEFRAMES = ["15m", "1h", "4h"]
STRATS = [(k, d) for k in ("pullback", "breakout", "range") for d in ("long", "short")]
SL_ATR, TP_ATR, TP2_ATR = 1.2, 2.4, 3.6  # stop 1.2 ATR, TP1 = 2R, TP2 = 3R


async def main() -> None:
    rows, base_rows = [], []
    t0 = time.time()
    for label, sym, ticker in MARKETS:
        for iv in TIMEFRAMES:
            try:
                df = await get_candles(sym, iv, 3000)
            except Exception as e:
                print(f"skip {label} {iv}: {e}")
                continue
            if len(df) < 400:
                print(f"skip {label} {iv}: only {len(df)} bars")
                continue
            cost, k, hold = cost_pct(ticker, sym), an.pivot_k(iv), MAX_HOLD.get(iv, 60)
            span = f"{dt.datetime.utcfromtimestamp(int(df.time.iat[0])):%Y-%m-%d} → {dt.datetime.utcfromtimestamp(int(df.time.iat[-1])):%Y-%m-%d}"
            for kind, d in STRATS + [("random", "long"), ("random", "short")]:
                bt = await asyncio.to_thread(backtest, df, kind, d, SL_ATR, TP_ATR, k, hold, cost, TP2_ATR)
                best = bt["plans"][bt["best_plan"]]
                tr = bt["plans"][DEFAULT_PLAN]
                row = dict(market=label, tf=iv, bars=len(df), span=span, kind=kind, dir=d, n=tr["n"], hit=bt["win_rate"],
                           tp1=bt["plans"]["tp1"]["exp"], split=bt["plans"]["split"]["exp"], trail=tr["exp"],
                           in_best=bt["best_plan"], exp=tr["exp"], oos=tr["exp_oos"], pf=tr["pf"], dd=tr["max_dd"], total=tr["total"],
                           cost_r=bt["cost_r"], n_in=tr["n_in"], exp_in=tr["exp_in"], n_oos=tr["n_oos"],
                           oos_tp1=bt["plans"]["tp1"]["exp_oos"], n_oos_tp1=bt["plans"]["tp1"]["n_oos"])
                (base_rows if kind == "random" else rows).append(row)
            print(f"{label:14} {iv:4} {len(df)} bars  done ({time.time() - t0:.0f}s)")
    write(rows, base_rows)


def fmt(x, d=2, sign=True):
    return "—" if x is None else (f"{x:+.{d}f}" if sign else f"{x:.{d}f}")


def grade_of(e):
    return "A" if e >= 0.10 else "B" if e >= 0.05 else "C" if e >= 0 else "D"


def write(rows, base_rows) -> None:
    out = Path(__file__).resolve().parent.parent / "reports"
    out.mkdir(exist_ok=True)
    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M")

    def avg(rs, key, w="n"):
        rs = [r for r in rs if r[key] is not None]
        tot = sum(r[w] for r in rs)
        return sum(r[key] * r[w] for r in rs) / tot if tot else None

    markets = sorted({r["market"] for r in rows})
    # Live grade: market edge over all history.  Forward test: market edge on the older 70% only,
    # then the result of every setup on that market over the newer 30%.
    edge_all = {m: avg([r for r in rows if r["market"] == m], "exp") for m in markets}
    edge_in = {m: avg([r for r in rows if r["market"] == m], "exp_in", "n_in") for m in markets}
    fwd = {g: [r for r in rows if grade_of(edge_in[r["market"]]) == g] for g in "ABCD"}
    base_oos = avg(base_rows, "oos", "n_oos")
    trail_oos, tp1_oos = avg(rows, "oos", "n_oos"), avg(rows, "oos_tp1", "n_oos_tp1")

    L = ["# Zone Agent backtest report",
         f"Generated {now}. Every setup type is replayed candle by candle on up to 3,000 candles per market and timeframe, "
         f"using only data available at that candle. Stop = {SL_ATR} ATR, TP1 = 2R, TP2 = 3R. Inside a candle the stop is checked "
         "before the target. Results are in R (1R = the amount risked) **after trading costs** (spread, fees, slippage).",
         "",
         "## Bottom line",
         f"- **Grades come from the market, not the single setup.** A setup's own past result did not predict its future "
         f"(correlation about 0). How well the whole method has worked on a market *did* carry forward, so that is what the grade measures.",
         f"- **Trailing exit by default.** On the newer data it made {fmt(trail_oos)}R per trade vs {fmt(tp1_oos)}R for 'all out at TP1'.",
         f"- **Random entries** with the same stops and exits made {fmt(base_oos)}R per trade on the newer data. That is what 'no edge' looks like.",
         "",
         "## Forward test (the honest number)",
         "Each market was graded using only its **older 70%** of trades; the table shows what its setups then did on the **newer 30%**.",
         "",
         "| Grade on older data | Markets | Newer trades | R/trade on newer trades |",
         "|---|---|---:|---:|"]
    for g in "ABCD":
        rs = fwd[g]
        if rs:
            ms = sorted({r["market"] for r in rs})
            L.append(f"| {g} | {', '.join(ms)} | {sum(r['n_oos'] for r in rs)} | **{fmt(avg(rs, 'oos', 'n_oos'))}** |")
    L.append(f"| Random baseline | all | {sum(r['n_oos'] for r in base_rows)} | {fmt(base_oos)} |")
    L += ["",
          "Caveat: this is one forward period on 7 markets. It is evidence, not proof. The newer period was a falling market for "
          "several assets, which helped shorts and hurt longs regardless of the setup.",
          "",
          "## Market grades the agent uses now (all history)",
          "| Market | Grade | R/trade | Trades | 15m | 1h | 4h |", "|---|---|---:|---:|---:|---:|---:|"]
    for m in sorted(markets, key=lambda m: -(edge_all[m] or -9)):
        by = {tf: avg([r for r in rows if r["market"] == m and r["tf"] == tf], "exp") for tf in TIMEFRAMES}
        L.append(f"| {m} | **{grade_of(edge_all[m])}** | {fmt(edge_all[m])} | {sum(r['n'] for r in rows if r['market'] == m)} | "
                 + " | ".join(fmt(by[tf]) for tf in TIMEFRAMES) + " |")
    L += ["", "Grades: A ≥ +0.10R, B ≥ +0.05R, C ≥ 0, D < 0 per trade. The agent marks D markets \"better to skip\" and "
          "1-trade-per-day mode only takes A or B.",
          "", "## Every setup, market and timeframe",
          "| Market | TF | Setup | Trades | TP1 hit | All at TP1 | Half+BE | Trail | Trail, newer 30% | PF | Max DD | Cost/trade |",
          "|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for r in rows + base_rows:
        L.append(f"| {r['market']} | {r['tf']} | {r['dir']} {r['kind']} | {r['n']} | {fmt(r['hit'] and r['hit'] * 100, 0, False)}% | "
                 f"{fmt(r['tp1'])} | {fmt(r['split'])} | {fmt(r['trail'])} | {fmt(r['oos'])} | {fmt(r['pf'], 2, False)} | "
                 f"{fmt(r['dd'], 1, False)}R | {fmt(r['cost_r'], 2, False)}R |")
    spans = sorted({(r["market"], r["tf"], r["bars"], r["span"]) for r in rows})
    L += ["", "## Data used", "| Market | TF | Candles | Period |", "|---|---|---:|---|"]
    L += [f"| {m} | {tf} | {b} | {sp} |" for m, tf, b, sp in spans]
    L += ["", "## How to read this",
          "- **R/trade**: average result per trade after costs. +0.10R means risking $100 per trade made $10 per trade on average.",
          "- **PF** (profit factor) = money won ÷ money lost. Below 1.0 loses money.",
          "- **Max DD**: the deepest losing run in R. Size positions so you can survive it.",
          "- Gold uses Binance PAXG as a proxy for spot gold, with gold CFD costs. Yahoo data for forex and indices can have gaps.",
          "- Past results do not guarantee future results. Re-run regularly: `.venv/bin/python -m agent.report`."]
    (out / "backtest.md").write_text("\n".join(L))
    for g in "ABCD":
        if fwd[g]:
            print(f"forward: markets graded {g} on older data {sorted({r['market'] for r in fwd[g]})} -> {fmt(avg(fwd[g], 'oos', 'n_oos'))}R/trade on newer ({sum(r['n_oos'] for r in fwd[g])} trades)")
    print(f"baseline forward {fmt(base_oos)}R | trail forward {fmt(trail_oos)}R vs all-at-TP1 {fmt(tp1_oos)}R")
    print("grades now:", {m: (grade_of(edge_all[m]), round(edge_all[m], 3)) for m in markets})
    print("wrote", out / "backtest.md")


if __name__ == "__main__":
    asyncio.run(main())
