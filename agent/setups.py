"""Trade setups: entry / stop / targets built from the zone + trend analysis, each with a
*measured* win rate from replaying the same kind of trade over this chart's own history.

The win rate is a historical base rate for similar conditions on this symbol and timeframe
(TP1 hit before the stop, no lookahead). It is not a guarantee about the next trade.
"""
from __future__ import annotations

import math
import re

import numpy as np
import pandas as pd

from . import analysis as an
from .data import is_crypto

TF_ORDER = ["1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "1d", "1w"]
MAX_HOLD = {"1m": 120, "3m": 100, "5m": 96, "15m": 96, "30m": 80, "1h": 72, "2h": 60, "4h": 42, "1d": 30, "1w": 20}


# ---------------------------------------------------------------- costs
def cost_pct(ticker: str, data_symbol: str) -> float:
    """Round-trip trading cost (spread + commission + typical slippage) as a fraction of price."""
    t, d = (ticker or "").upper(), (data_symbol or "").upper()
    if re.search(r"XAU|XAG|GOLD|SILVER", t) or d in ("GC=F", "SI=F"):
        return 0.00015   # metals CFD: ~0.3-0.5 on gold
    if d.endswith("=X"):
        return 0.00010   # major FX: ~1 pip
    if d.endswith("=F"):
        return 0.00025   # energy / other futures
    if is_crypto(d):
        return 0.0010    # spot taker fee both ways + spread
    if d.startswith("^") or d.startswith("DX-"):
        return 0.00030   # index CFDs
    if d.endswith((".NS", ".BO")):
        return 0.0008    # Indian equities incl. charges
    return 0.0005        # US stocks


# ---------------------------------------------------------------- backtest
PLANS = {
    "tp1": "Close all at TP1",
    "split": "Close half at TP1, move stop to entry, let the rest run to TP2",
    "trail": "After +1R, trail the stop 1R behind the best price",
}
SESSIONS = [("Asia", 0, 7), ("London", 7, 12), ("London–NY overlap", 12, 16), ("New York", 16, 21), ("Late / rollover", 21, 24)]


def session_of(ts: int) -> str:
    h = (int(ts) // 3600) % 24  # UTC hour
    return next(name for name, a, b in SESSIONS if a <= h < b)


def _wilson(wins: int, n: int, z: float = 1.645) -> tuple[float, float]:
    if n == 0:
        return 0.0, 1.0
    p = wins / n
    d = 1 + z * z / n
    c = p + z * z / (2 * n)
    m = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return max(0.0, (c - m) / d), min(1.0, (c + m) / d)


def _stats(rs: list[float]) -> dict:
    n = len(rs)
    if not n:
        return {"n": 0, "win_rate": None, "exp": 0.0, "pf": None, "max_dd": 0.0, "exp_in": 0.0, "exp_oos": None, "total": 0.0,
                "n_in": 0, "n_oos": 0, "pf_in": None}
    arr = np.array(rs)
    pos, neg = arr[arr > 0].sum(), -arr[arr < 0].sum()
    eq = np.cumsum(arr)
    dd = float(np.max(np.maximum.accumulate(np.concatenate([[0], eq])) - np.concatenate([[0], eq])))
    cut = max(1, int(n * 0.7))  # walk-forward check: first 70% of trades vs the most recent 30%
    return {"n": n, "win_rate": round(float((arr > 0).mean()), 3), "exp": round(float(arr.mean()), 3),
            "pf": round(float(pos / neg), 2) if neg > 0 else None, "max_dd": round(dd, 2), "total": round(float(arr.sum()), 2),
            "exp_in": round(float(arr[:cut].mean()), 3), "exp_oos": round(float(arr[cut:].mean()), 3) if n > cut else None,
            "n_in": cut, "n_oos": n - cut, "pf_in": _pf(arr[:cut])}


def _pf(arr) -> float | None:
    pos, neg = arr[arr > 0].sum(), -arr[arr < 0].sum()
    return round(float(pos / neg), 2) if neg > 0 else None


def _exits(long: bool, entry: float, risk: float, tp1: float, tp2: float, hh, ll, cc) -> tuple[dict, int, bool]:
    """Outcome in R of each exit plan over the bars after entry. Inside a bar the stop is checked
    before the target (conservative). Unfinished trades are closed at the last bar's close.
    Returns ({plan: R}, bars used by the TP1 plan, TP1 hit before stop)."""
    sgn = 1 if long else -1
    R = lambda px: sgn * (px - entry) / risk
    hit = lambda hi, lo, lvl, up: (hi >= lvl) if up else (lo <= lvl)
    sl = entry - sgn * risk
    nb = len(cc)
    out, tp1_bars, tp1_hit = {}, nb, False
    # plan 1: all out at TP1
    for j in range(nb):
        if hit(hh[j], ll[j], sl, not long):
            out["tp1"], tp1_bars = -1.0, j + 1
            break
        if hit(hh[j], ll[j], tp1, long):
            out["tp1"], tp1_bars, tp1_hit = R(tp1), j + 1, True
            break
    else:
        out["tp1"] = R(cc[-1]) if nb else 0.0
    # plan 2: half at TP1, stop to entry, rest to TP2
    stop, half, locked = sl, False, 0.0
    for j in range(nb):
        if hit(hh[j], ll[j], stop, not long):
            out["split"] = locked + (0.5 if half else 1.0) * R(stop)
            break
        if not half and hit(hh[j], ll[j], tp1, long):
            half, locked, stop = True, 0.5 * R(tp1), entry
            continue
        if half and hit(hh[j], ll[j], tp2, long):
            out["split"] = locked + 0.5 * R(tp2)
            break
    else:
        out["split"] = locked + (0.5 if half else 1.0) * (R(cc[-1]) if nb else 0.0)
    # plan 3: trail 1R behind the best price once +1R is reached
    stop, best = sl, entry
    for j in range(nb):
        if hit(hh[j], ll[j], stop, not long):
            out["trail"] = R(stop)
            break
        best = max(best, hh[j]) if long else min(best, ll[j])
        if R(best) >= 1.0:
            stop = max(stop, best - risk) if long else min(stop, best + risk)
    else:
        out["trail"] = R(cc[-1]) if nb else 0.0
    return out, tp1_bars, tp1_hit


def backtest(df: pd.DataFrame, kind: str, direction: str, sl_atr: float, tp_atr: float, k: int, max_hold: int,
             cost: float = 0.0, tp2_atr: float | None = None) -> dict:
    """Replay `kind` triggers bar by bar using only data available at that bar, simulate three exit
    plans with trading costs, and report win rate, expectancy, profit factor, drawdown, a walk-forward
    split and results per trading session."""
    o, h, l, c = (df[x].to_numpy() for x in ("open", "high", "low", "close"))
    times = df["time"].to_numpy()
    a = an.atr(df).to_numpy()
    e20, e50, e200 = (an.ema(df["close"], n).to_numpy() for n in (20, 50, 200))
    adx = an.adx(df).to_numpy()
    pivots = an.find_pivots(df, k)
    n = len(df)
    long = direction == "long"
    tp2_atr = tp2_atr or max(1.5 * tp_atr, tp_atr + sl_atr)

    trades: list[dict] = []
    expired = 0
    pi = 0
    levels: list[tuple[float, str]] = []  # (price, 'high'|'low') confirmed so far
    last_high = last_low = None
    i = 210
    while i < n - 2:
        while pi < len(pivots) and pivots[pi]["i"] + k <= i:  # pivot is confirmed k bars later
            p = pivots[pi]
            levels.append((p["price"], p["kind"]))
            if p["kind"] == "high":
                last_high = p["price"]
            else:
                last_low = p["price"]
            pi += 1
        levels = levels[-40:]
        ai = a[i]
        trig = False
        if ai > 0:
            up = e20[i] > e50[i] and c[i] > e200[i]
            dn = e20[i] < e50[i] and c[i] < e200[i]
            if kind == "pullback":
                if long and up:
                    trig = any(lv <= c[i] and l[i] <= lv + 0.25 * ai and c[i] - lv < 1.0 * ai for lv, _ in levels)
                elif not long and dn:
                    trig = any(lv >= c[i] and h[i] >= lv - 0.25 * ai and lv - c[i] < 1.0 * ai for lv, _ in levels)
            elif kind == "range":
                if adx[i] < 20:
                    if long:
                        trig = any(lv <= c[i] and l[i] <= lv + 0.25 * ai and c[i] - lv < 0.8 * ai for lv, _ in levels)
                    else:
                        trig = any(lv >= c[i] and h[i] >= lv - 0.25 * ai and lv - c[i] < 0.8 * ai for lv, _ in levels)
            elif kind == "breakout":
                if long and up and last_high is not None:
                    trig = c[i] > last_high >= c[i - 1]
                elif not long and dn and last_low is not None:
                    trig = c[i] < last_low <= c[i - 1]
            elif kind == "random":  # baseline: enter every 5th bar regardless of conditions
                trig = i % 5 == 0
        if not trig:
            i += 1
            continue
        entry = c[i]
        risk = sl_atr * ai
        sgn = 1 if long else -1
        end = min(n, i + 1 + max_hold)
        r, used, tp1_hit = _exits(long, entry, risk, entry + sgn * tp_atr * ai, entry + sgn * tp2_atr * ai,
                                  h[i + 1:end], l[i + 1:end], c[i + 1:end])
        cost_r = cost * entry / risk
        stopped = r["tp1"] <= -1.0
        if not tp1_hit and not stopped:
            expired += 1
        trades.append({"t": int(times[i]), "hit": tp1_hit, "stopped": stopped, **{pl: v - cost_r for pl, v in r.items()}})
        i = i + used + 1

    decided = [t for t in trades if t["hit"] or t["stopped"]]
    hits = sum(t["hit"] for t in decided)
    nn = len(decided)
    lo, hi = _wilson(hits, nn)
    plans = {pl: _stats([t[pl] for t in trades]) for pl in PLANS}
    # Choose the exit plan on the older 70% of trades only, so the recent 30% is a fair out-of-sample check.
    best = max(PLANS, key=lambda pl: (plans[pl]["exp_in"] if plans[pl]["n"] else -9))
    sessions = {}
    for name, _, _ in SESSIONS:
        rs = [t[best] for t in trades if session_of(t["t"]) == name]
        if rs:
            sessions[name] = {"n": len(rs), "exp": round(float(np.mean(rs)), 3), "win_rate": round(float(np.mean([x > 0 for x in rs])), 3)}
    return {
        # TP1-before-stop statistics (what the "chance" gauge shows)
        "wins": hits, "losses": nn - hits, "expired": expired, "n": nn,
        "win_rate": round(hits / nn, 3) if nn else None,
        "p": round((hits + 5) / (nn + 10), 3),  # shrunk toward 50% so a lucky 4/5 doesn't read as 80%
        "ci90": [round(lo, 2), round(hi, 2)],
        # net-of-cost results per exit plan, best plan, and per-session results of that plan
        "trades": len(trades), "cost_r": round(cost * float(np.nanmean(c[-200:])) / max(1e-12, sl_atr * float(np.nanmean(a[-200:]))), 3),
        "plans": plans, "best_plan": best, "sessions": sessions,
    }


EDGE_TFS = ["15m", "1h", "4h"]
EDGE_KINDS = [(k, d) for k in ("pullback", "breakout", "range") for d in ("long", "short")]
DEFAULT_PLAN = "trail"  # the exit that held up best out of sample across markets (see reports/backtest.md)


def market_edge(hists: dict, ticker: str, data_symbol: str) -> dict:
    """How well this whole setup family has worked on this market: all 6 setup types on 15m/1h/4h,
    trailing exit, after costs, pooled. In forward tests this market-level number predicted future
    results; a single setup's own history did not."""
    cost = cost_pct(ticker, data_symbol)
    tot_n, tot_r, by_tf = 0, 0.0, {}
    for iv, df in hists.items():
        if df is None or len(df) < 400:
            continue
        k, hold = an.pivot_k(iv), MAX_HOLD.get(iv, 60)
        n_tf = r_tf = 0
        for kind, d in EDGE_KINDS:
            st = backtest(df, kind, d, 1.2, 2.4, k, hold, cost, 3.6)["plans"][DEFAULT_PLAN]
            n_tf += st["n"]
            r_tf += st["exp"] * st["n"]
        if n_tf:
            by_tf[iv] = {"n": n_tf, "exp": round(r_tf / n_tf, 3)}
            tot_n += n_tf
            tot_r += r_tf
    edge = round(tot_r / tot_n, 3) if tot_n else 0.0
    g = "A" if edge >= 0.10 else "B" if edge >= 0.05 else "C" if edge >= 0 else "D"
    return {"edge": edge, "n": tot_n, "by_tf": by_tf, "grade": g, "cost_pct": cost}


def grade(bt: dict, edge: dict | None = None) -> tuple[str, str]:
    """Grade = the market edge (A >= +0.10R, B >= +0.05R, C >= 0, D < 0 per trade after costs), lowered
    one step when this exact setup has clearly lost money here. X = hidden (clearly losing)."""
    st = bt["plans"][DEFAULT_PLAN]
    n, e = st["n"], st["exp"]
    if edge is None:  # no market data: fall back to the setup's own history, marked unproven
        return ("C", f"own history {e:+.2f}R over {n} trades (market edge unknown)") if e > 0 else ("X", f"lost {e:+.2f}R per trade over {n} trades")
    g = edge["grade"]
    why = f"this method made {edge['edge']:+.2f}R per trade on this market over {edge['n']} trades (after costs)"
    if n >= 30 and e <= -0.10:
        if g in ("C", "D"):
            return "X", f"{why}; this setup lost {e:+.2f}R per trade over {n} trades"
        g = {"A": "B", "B": "C"}[g]
        why += f"; this exact setup lost {e:+.2f}R over {n} trades here"
    if g == "D":
        return "D", f"{why}: no edge on this market, better to skip it"
    return g, why


# ---------------------------------------------------------------- live setups
def _htf_bias(mtf: dict, interval: str) -> tuple[float, list[str]]:
    idx = TF_ORDER.index(interval) if interval in TF_ORDER else 5
    higher = [(tf, v["score"]) for tf, v in mtf.items() if tf in TF_ORDER and TF_ORDER.index(tf) > idx and "error" not in v]
    if not higher:
        return 0.0, []
    return float(np.mean([s for _, s in higher])), [f"{tf} {s:+d}" for tf, s in higher]


def _targets(entry: float, risk: float, zones: list[dict], long: bool) -> tuple[float, float, str]:
    """TP1 at the first opposing zone that gives >= 1.2R, else 1.5R. TP2 at the next zone or 3R."""
    if long:
        opp = sorted([z["bottom"] for z in zones if z["kind"] in ("resistance", "supply") and z["bottom"] > entry])
    else:
        opp = sorted([z["top"] for z in zones if z["kind"] in ("support", "demand") and z["top"] < entry], reverse=True)
    sign = 1 if long else -1
    # TP1: first opposing zone between 1.2R and 3.5R away; otherwise a plain 2R target.
    good = [p for p in opp if 1.2 * risk <= abs(p - entry) <= 3.5 * risk]
    tp1 = good[0] if good else entry + sign * 2.0 * risk
    src = "next zone" if good else "2R"
    # TP2: the next zone beyond TP1 (max 6R), else 3R.
    further = [p for p in opp if abs(tp1 - entry) + 0.5 * risk < abs(p - entry) <= 6 * risk]
    tp2 = further[0] if further else entry + sign * max(3.0 * risk, abs(tp1 - entry) + risk)
    return tp1, tp2, src


def _make(kind, direction, entry, sl, zones, a, price, reasons, order_type, zone=None) -> dict | None:
    long = direction == "long"
    risk = (entry - sl) if long else (sl - entry)
    if risk <= 0:
        return None
    if (long and price <= sl + 0.1 * a) or (not long and price >= sl - 0.1 * a):
        return None  # price is already at or through the stop: the setup has failed
    # Order type from where the entry sits relative to the current price.
    if abs(entry - price) <= 0.05 * a:
        order_type, entry = "market", price
    elif long:
        order_type = "limit" if entry < price else "stop"
    else:
        order_type = "limit" if entry > price else "stop"
    tp1, tp2, tp_src = _targets(entry, risk, zones, long)
    if (long and price >= tp1) or (not long and price <= tp1):
        return None  # already ran to the target
    risk = abs(entry - sl)
    rr1, rr2 = abs(tp1 - entry) / risk, abs(tp2 - entry) / risk
    if rr1 < 1.0:
        return None
    return {
        "kind": kind, "direction": direction, "order": order_type,
        "entry": entry, "sl": sl, "tp1": tp1, "tp2": tp2, "rr1": round(rr1, 2), "rr2": round(rr2, 2),
        "risk_atr": round(risk / a, 2), "tp1_atr": round(abs(tp1 - entry) / a, 2),
        "entry_distance_atr": round(abs(entry - price) / a, 2), "tp1_source": tp_src,
        "reasons": reasons,
        "zone_strength": zone["strength"] if zone else None,
        "zone_flip": bool(zone and zone.get("flipped")),
    }


GRADE_ORDER = {"A": 0, "B": 1, "C": 2, "D": 3, "X": 4}
INTRADAY = {"1m", "3m", "5m", "15m", "30m", "1h", "2h"}


def build_setups(df: pd.DataFrame, analysis: dict, mtf: dict, interval: str, max_n: int = 3,
                 hist: pd.DataFrame | None = None, ticker: str = "", data_symbol: str = "",
                 now_ts: int | None = None, edge: dict | None = None) -> dict:
    a = analysis["atr"]
    price = analysis["price"]
    zones = analysis["zones"]
    t = analysis["trend"]
    htf, htf_list = _htf_bias(mtf, interval)
    bias = 0.5 * t["score"] + 0.5 * (htf if htf_list else t["score"])
    hist = hist if hist is not None and len(hist) > len(df) else df
    cost = cost_pct(ticker, data_symbol)

    sup = sorted([z for z in zones if z["kind"] in ("support", "demand") and z["bottom"] < price + 0.2 * a and price - z["top"] < 3 * a],
                 key=lambda z: -z["top"])
    res = sorted([z for z in zones if z["kind"] in ("resistance", "supply") and z["top"] > price - 0.2 * a and z["bottom"] - price < 3 * a],
                 key=lambda z: z["bottom"])
    pick = lambda zs: next((z for z in zs if z["strength"] >= 45), zs[0] if zs else None)

    def zone_reasons(z):
        r = [f"{z['kind']} zone {an.fmt(z['bottom'])}–{an.fmt(z['top'])} (strength {z['strength']}, {z['touches']} touches)"]
        if z.get("flipped"):
            r.append("level has flipped role (S/R flip)")
        if z["kind"] in ("supply", "demand"):
            r.append("fresh, untested supply/demand")
        return r

    trend_txt = f"chart trend {t['label']} ({t['score']:+d})" + (f"; higher TFs {', '.join(htf_list)}" if htf_list else "")
    cands = []

    z = pick(sup)
    if z and bias >= 15:
        entry = price if z["bottom"] <= price <= z["top"] + 0.1 * a else z["top"]
        cands.append(_make("pullback", "long", entry, z["bottom"] - 0.3 * a, zones, a, price,
                           [f"with-trend pullback: {trend_txt}"] + zone_reasons(z), "market" if entry == price else "limit", z))
    z = pick(res)
    if z and bias <= -15:
        entry = price if z["bottom"] - 0.1 * a <= price <= z["top"] else z["bottom"]
        cands.append(_make("pullback", "short", entry, z["top"] + 0.3 * a, zones, a, price,
                           [f"with-trend pullback: {trend_txt}"] + zone_reasons(z), "market" if entry == price else "limit", z))

    recent = [b for b in analysis.get("structure_breaks", []) if b["time"] >= int(df["time"].iat[max(0, len(df) - 8)])]
    for b in recent:
        if b["direction"] == "bullish" and bias > 0:
            cands.append(_make("breakout", "long", b["price"] + 0.1 * a, b["price"] - 1.0 * a, zones, a, price,
                               [f"{b['type']} above {an.fmt(b['price'])} — buy the retest", trend_txt], "limit"))
        if b["direction"] == "bearish" and bias < 0:
            cands.append(_make("breakout", "short", b["price"] - 0.1 * a, b["price"] + 1.0 * a, zones, a, price,
                               [f"{b['type']} below {an.fmt(b['price'])} — sell the retest", trend_txt], "limit"))

    if abs(bias) < 30:
        zs, zr = pick(sup), pick(res)
        if zs:
            cands.append(_make("range", "long", min(price, zs["top"]), zs["bottom"] - 0.3 * a, zones, a, price,
                               [f"range play at support; {trend_txt}"] + zone_reasons(zs), "limit" if price > zs["top"] else "market", zs))
        if zr:
            cands.append(_make("range", "short", max(price, zr["bottom"]), zr["top"] + 0.3 * a, zones, a, price,
                               [f"range play at resistance; {trend_txt}"] + zone_reasons(zr), "limit" if price < zr["bottom"] else "market", zr))

    cands = [c for c in cands if c and c["entry_distance_atr"] <= 3.0]

    k = an.pivot_k(interval)
    hold = MAX_HOLD.get(interval, 60)
    now_session = session_of(now_ts if now_ts is not None else int(df["time"].iat[-1])) if interval in INTRADAY else None
    cache: dict = {}
    for c in cands:
        tp2_atr = abs(c["tp2"] - c["entry"]) / a
        key = (c["kind"], c["direction"], round(c["risk_atr"], 1), round(c["tp1_atr"], 1), round(tp2_atr, 1))
        if key not in cache:
            cache[key] = backtest(hist, c["kind"], c["direction"], c["risk_atr"], c["tp1_atr"], k, hold, cost, tp2_atr)
        bt = cache[key]
        c["backtest"] = bt
        best = DEFAULT_PLAN  # robust default; the per-setup "best" exit did not hold up out of sample
        c["best_plan"], c["best_plan_text"] = best, PLANS[best]
        c["expectancy_r"] = bt["plans"][best]["exp"]           # average R per trade after costs, best exit
        c["expectancy_tp1_r"] = bt["plans"]["tp1"]["exp"]
        c["cost_r"] = round(cost * c["entry"] / abs(c["entry"] - c["sl"]), 3)
        g, why = grade(bt, edge)
        # Session results are shown for information only: they did not prove predictive in testing.
        c["session"] = None
        if now_session:
            ss = bt["sessions"].get(now_session)
            good = [nm for nm, v in bt["sessions"].items() if v["n"] >= 6 and v["exp"] > 0]
            c["session"] = {"now": now_session, "now_stats": ss, "best": sorted(good, key=lambda nm: -bt["sessions"][nm]["exp"])[:2]}
            if ss and ss["n"] >= 6 and ss["exp"] < 0:
                c["session"]["weak"] = True
        c["grade"], c["grade_reason"] = g, why
        # Confluence: agreement with higher timeframes, zone quality, reward:risk.
        agree = (bias > 0) == (c["direction"] == "long")
        conf = 50 + (15 if agree and abs(bias) >= 25 else -15 if not agree and abs(bias) >= 25 else 0)
        conf += 10 if c["rr1"] >= 2 else 0
        conf += 10 if (c["zone_strength"] or 0) >= 70 else 0
        conf += 5 if c["zone_flip"] else 0
        conf -= 10 if c["entry_distance_atr"] > 1.5 else 0
        c["confluence"] = int(max(0, min(100, conf)))
        for f in ("entry", "sl", "tp1", "tp2"):
            c[f] = float(c[f])

    # Hide setups that lost money after costs; rank the rest by grade, then expectancy, then confluence.
    hidden = [c for c in cands if c["grade"] == "X"]
    seen, out = set(), []
    for c in sorted([c for c in cands if c["grade"] != "X"], key=lambda c: (GRADE_ORDER[c["grade"]], -c["expectancy_r"], -c["confluence"])):
        sig = (c["direction"], round(c["entry"] / (a * 0.25)))  # same side, ~same entry = same trade
        if sig in seen:
            continue
        seen.add(sig)
        out.append(c)
    return {"bias": round(bias, 1), "htf": htf_list, "setups": out[:max_n],
            "hidden": [{"kind": c["kind"], "direction": c["direction"], "reason": c["grade_reason"]} for c in hidden],
            "history_bars": len(hist), "cost_pct": cost, "session_now": now_session, "edge": edge,
            "note": "Grade = how well this method has worked on this market (all setup types, 15m/1h/4h, after costs); "
                    "in forward tests this predicted results better than a single setup's history. Win rate = TP1 "
                    "reached before the stop. History, not a guarantee."}
