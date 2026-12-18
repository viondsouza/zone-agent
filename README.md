# Zone Agent: live support/resistance, trend and structure for your trading

An analysis agent that watches the live market and marks the zones that matter:

- **Support / resistance zones**: swing highs and lows grouped into price bands about one ATR wide, then scored 0–100 by number of touches, wick rejections, how recent they are, volume, and whether the level has flipped between support and resistance.
- **Supply / demand zones**: a quiet "base" candle followed by a big displacement candle, kept only while price hasn't come back to it.
- **Trend**: EMA 20/50/200 alignment, EMA slope, market structure (HH/HL vs LH/LL) and ADX, combined into a score from −100 to +100. It's computed on the chart timeframe and on 15m, 1h, 4h and 1d.
- **BOS / CHoCH**: a close through the last swing high or low. It's a break of structure (BOS) when it goes with the trend and a change of character (CHoCH) when it goes against it.
- **Alerts**: price inside a zone, price within 0.5 ATR of the nearest support or resistance, and fresh structure breaks. Repeats are suppressed.
- **AI analyst brief** (optional): Claude turns the computed levels into a short brief with scenarios. It only uses the computed levels and doesn't make up prices.

It's an analysis tool. It doesn't place trades and it isn't financial advice.

## Ways to use it

### ★ Chrome extension on TradingView (recommended, uses no indicator slot)
A floating **Zone Agent** panel on your TradingView chart. It follows whatever symbol and timeframe you're viewing. It doesn't count toward TradingView's indicator limit, and it doesn't need Pine.

**Install once:**
1. Start the analysis server and leave it running: `./start.sh`
2. In Chrome, open `chrome://extensions`, turn on **Developer mode** (top right) and click **Load unpacked**.
3. Select the [`extension/`](extension/) folder in this project.
4. Open or refresh a TradingView chart. The panel appears on the right. You can drag it by its header, and **–** minimises it.

**What the panel shows:** the header always has the symbol, live price and trend. Below it are four tabs:
- **Signal**: the AI decision card and up to 3 trade options. The decision card shows BUY, SELL or NO TRADE with a chance gauge, entry, stop, TP1 and TP2, and sections you can expand for why, risks, news, events and sources. Each option has its win-rate bar. Your tracked trade sits on top, with a live bar running from the stop to TP1.
- **Levels**: trend on 15m/1h/4h/1D, nearest support and resistance, a price map with the trade levels drawn on it, all zones with your price marked among them (click one to copy its price, then press Alt+H to draw it), and alerts.
- **Ask AI**: chat about the chart, with suggested questions.
- **Journal**: your tracked trades with win rate and total R.

The panel follows TradingView's light or dark theme. Drag it by the header, drag its bottom-right corner to resize, and click **–** to shrink it to a small pill. ⚙ holds the server URL, position sizing and notifications.

**Trade plan: buy/sell signals with entry, stop and targets**

The panel's **Trade plan** section lists up to 3 setups for the chart you're on. Each one shows:
- direction (BUY/SELL), type and order type (at market, or a buy/sell limit at a zone)
- entry, stop, TP1 and TP2, plus reward:risk
- **win %**: how often TP1 was hit before the stop when the same setup appeared earlier on this chart's history. The history is replayed bar by bar with no look-ahead, and if a bar touches both levels the stop counts first. `n` is the number of past cases; below 15 the estimate is weak.
- expectancy in R, a confluence score, and the reasons for the setup
- position size, if you set your balance and risk % under ⚙

There are three setup types:
- **Pullback**: buy support in an uptrend, or sell resistance in a downtrend.
- **Breakout retest**: after a BOS or CHoCH, trade the retest of the broken level.
- **Range fade**: when ADX is low, fade the edges of the range.

**Analyze & decide** asks Claude for the final call: **BUY, SELL or NO TRADE**. It looks at:
- the setups and the 15m/1h/4h/1D trend
- the latest **news and upcoming events** (live web search; toggle **News**)
- **your screen**, sent as a capture of the chart and the values in its indicator legends, such as TRAMA and RSI (toggle **Screen**)

The decision includes:
- a chance %, which starts from the historical win rate. Claude can move it by at most ±10 points, must say why, and it's capped at 75%.
- reasons, risks, what would prove the trade wrong, how to manage it, and news with sources.

Claude only chooses among the computed setups; it never makes up price levels. Without credentials on the server, the setups and win rates still work and only the AI decision is unavailable.

**Grades (A/B/C/D):** the grade measures how well this whole method has worked **on this market**: all 6 setup types on 15m, 1h and 4h, trailing exit, after trading costs. A ≥ +0.10R per trade, B ≥ +0.05R, C about break-even, D loses money (better to skip). A setup that clearly lost money on its own is downgraded one step or hidden. Why grade by market and not by setup: in a forward test (grade on the older 70% of history, check on the newer 30%), a single setup's past result did not predict its future (correlation about 0), while the market grade did. Markets graded A made +0.17R per trade afterwards, B +0.09R, C −0.03R and D −0.05R. See `reports/backtest.md`.

**Exit plan:** every setup uses a **trailing stop**. Once the trade is +1R, the stop follows 1R behind the best price and never moves back. On newer data this made +0.01R per trade across all setups, against −0.07R for "all out at TP1"; trailing kept the big winners. The panel also shows how this setup did with the other exits.

**Risk guards** (⚙ settings):
- **Position size in lots** comes from your balance and risk %: gold is 100 oz per lot, silver 5,000 oz, FX 100k. It warns above 2% risk.
- **Daily loss limit:** default −2R. Once reached, new trades are locked until tomorrow.
- **Max trades per day:** default 3.
- **Pause after a loss:** default 60 min, to stop revenge trading.

The Today bar shows your R and trade count.

**1 trade per day:** tick **1 trade/day**. Then:
1. **Find today's best trade** only accepts grade A or B; otherwise the answer is NO TRADE. Grade D is never traded in any mode.
2. **Take as today's trade** tracks the trade from your chart's live price: waiting for entry, then in trade, with the trailing stop moved for you, then closed. Each step sends a desktop notification. Buy/sell **stop** orders fill when price breaks to the entry; **limit** orders fill on a pullback to it.
3. New trades stay locked until tomorrow. Results go into the **Journal**, which shows your win rate and total R.

**Journal:** every trade lands here with its result in R and in dollars (set your balance and risk % in ⚙). Tap a trade to edit it:
- Change the result: won, lost, break-even or **didn't take**. A trade you didn't take is kept but left out of the stats.
- Fix the entry, stop or exit price. The exit price fills in R and dollars for you.
- Tag what happened (followed plan, exited early, moved stop, FOMO…) and write what you learned.
- Delete the trade.

**+ Add trade** records trades you placed yourself. The top of the journal shows your net P/L, an equity curve, win rate, profit factor, average win and loss, and **What your trades say**: plain-language lessons such as your best and worst setup, your costliest mistake tag, and losing streaks.

Tracking only runs while a TradingView tab shows that symbol. Place and manage the real order in your broker yourself.

> The win rates are measured on past data, not a promise. Markets change, and a 55% setup still loses 45% of the time. Size every trade so a loss is affordable. This is a decision-support tool, not financial advice.

**How symbols are matched to a data feed:** TradingView's own price feed can't be read by an extension, so the server pulls candles from a free source:

| On your chart | Data used | |
|---|---|---|
| BTCUSDT, ETHUSDT… (Binance) | Binance, real time | exact |
| BTCUSD (Coinbase, Bitstamp…) | Binance BTCUSDT | shifted to your chart price |
| **XAUUSD / GOLD** | Binance PAXGUSDT (real-time gold token) | shifted to your chart price |
| XAGUSD, USOIL, UKOIL | COMEX/NYMEX futures (Yahoo) | shifted |
| EURUSD, GBPJPY… | Yahoo `=X` | shifted |
| NSE:RELIANCE, NIFTY, BANKNIFTY | Yahoo `.NS` / `^NSEI` / `^NSEBANK` | delayed |
| US stocks, SPX, NDX, US30, NAS100 | Yahoo | delayed / shifted |

"Shifted" means the candles are moved by the gap between the source and your chart's live price, so zone prices match what you see. The panel always shows the source it used. To analyse a different symbol, click the symbol name in the panel header.

### 1. Live dashboard (any symbol)
```bash
./start.sh            # first run creates .venv and installs requirements
```
This opens http://localhost:8000. Type a symbol and pick a timeframe.

| Market | Example symbols | Feed |
|---|---|---|
| Crypto | `BTCUSDT`, `ETHUSDT`, `SOLUSDT` | Binance WebSocket, real time |
| US stocks | `AAPL`, `NVDA`, `SPY` | Yahoo Finance, polled every 15 s (may be delayed) |
| India | `RELIANCE.NS`, `^NSEI`, `^NSEBANK` | Yahoo Finance |
| Forex / commodities | `EURUSD=X`, `GC=F`, `CL=F` | Yahoo Finance |

Click **🔔 Alerts** to get desktop notifications.

### 2. Inside TradingView (your terminal)
**Install, about 1 minute:**
1. Open any chart on TradingView. In the bottom panel, click **Pine Editor**.
2. Open [`tradingview/zone_agent.pine`](tradingview/zone_agent.pine), copy all of it, and paste it over the editor's contents.
3. Click **Save** and name it "Zone Agent", then click **Add to chart**.
4. If the editor console shows an error, copy the error line and send it to Claude.

**What it draws on every chart:**
- Red and green boxes for resistance and support. Labels read `R | 3x`, meaning resistance with 3 touches. `flip` marks a level that changed role. Stronger zones are drawn darker.
- Dashed blue and orange boxes for fresh **demand** and **supply** zones. A box disappears once price trades back into it.
- Dashed lines labelled **BOS** or **CHoCH** where structure breaks.
- EMA 20, 50 and 200.
- A table in the top right with the trend for the chart and for 1h, 4h and 1D, plus the nearest support and resistance.

Settings are under the gear icon: swing length, zone width, merge distance, how many zones to keep, which timeframes the table shows, and toggles for each layer.

**Alerts that reach your phone:**
1. Click **Create Alert** (the alarm clock icon, or Alt+A).
2. Set Condition to **Zone Agent** and choose **Any alert() function call**.
3. Under Notifications, turn on **app push** and/or **email**. Webhook URL needs a paid plan.

You'll get alerts like *"BTCUSDT: price entered support 47,169–47,458"* and *"BTCUSDT: bearish CHoCH"*, at most once per closed bar.

**The TradingView indicator and the Python engine:** the Pine script runs the same method inside TradingView, using whatever symbol and data feed your TradingView account has. The Python dashboard is the one with the Claude analyst brief and the background watcher. Zones can differ a little between the two because the data feeds differ.

### 3. Headless watcher (agent runs in the background)
```bash
.venv/bin/python -m agent.watch BTCUSDT:15m ETHUSDT:1h AAPL:1h
```
On macOS it sends a notification with sound when price enters a zone, approaches support or resistance, breaks structure, or the trend changes.

## AI setup (decision, brief and chat)
The AI features use whichever of these the server finds first:

1. **Claude**: `ant auth login`, or `ANTHROPIC_API_KEY` set in the environment. It uses `claude-opus-5-5`, with web search built in.
2. **OpenRouter** (Gemini by default): put your key in a `.env` file in the project folder.
   ```
   OPENROUTER_API_KEY=sk-or-...
   OPENROUTER_MODEL=google/gemini-4-argon
   ```
   For a decision, the agent first runs a web search for news and events on the instrument. It then sends the setups, timeframes, your indicator values and the chart capture to the model.

Restart `./start.sh` after changing either one. `GET /api/health` shows which AI and model are in use.

`.env` is readable only by your user account and is listed in `.gitignore`. It never goes to the browser extension.

Some OpenRouter accounts block certain models. On the account tested, Gemini 4 Neon and Carbon were blocked, while Argon, Hydrogen and the 3.x Flash models worked. If you get "model is banned", set `OPENROUTER_MODEL` to another model.

## API
- `GET /api/analysis?symbol=BTCUSDT&interval=1h` returns the zones, trend, breaks, alerts and the multi-timeframe trend as JSON.
- `GET /api/brief?symbol=...&interval=...` returns the AI brief.
- `GET /api/setups?ticker=XAUUSD&exchange=FXCM&interval=15&price=...` returns trade setups with historical win rates (no AI).
- `POST /api/decide` with `{ticker, exchange, interval, price, news, one_per_day, screenshot?, screen_text?}` returns the setups plus Claude's decision.
- `WS /ws?symbol=...&interval=...` sends a `snapshot`, then a `tick` for each price update, an `analysis` on each recompute and an `alert` for each new alert.

## Backtest report
```bash
.venv/bin/python -m agent.report
```
This replays every setup on gold, EURUSD, GBPUSD, BTC, ETH, NIFTY and the S&P 500, on 15m, 1h and 4h (up to 3,000 candles each). It includes trading costs, uses no look-ahead and compares against a random-entry baseline, then writes `reports/backtest.md`. The trading costs assumed, per trade, as a share of price:

| Asset | Cost per trade |
|---|---|
| Gold and silver | 0.015% |
| Forex | 0.01% |
| Futures | 0.025% |
| Indices | 0.03% |
| US stocks | 0.05% |
| Indian stocks | 0.08% |
| Crypto | 0.1% |

Re-run the report every few weeks; markets change.

## Files
```
agent/analysis.py   zone, trend and structure engine (pure pandas, no look-ahead)
agent/data.py       Binance and Yahoo feeds
agent/server.py     FastAPI and WebSocket live server
agent/brain.py      Claude brief and chat
agent/setups.py     trade setups, backtest engine, exit plans, market grade
agent/report.py     multi-market backtest report -> reports/backtest.md
agent/decide.py     the AI's BUY / SELL / NO TRADE decision (news, timeframes, screen)
agent/llm.py        picks Claude or OpenRouter (Gemini) and reads .env
agent/watch.py      headless notifier
web/index.html      chart (TradingView Lightweight Charts) with zone overlay
tradingview/zone_agent.pine   TradingView indicator
```

## Tuning
In `agent/analysis.py`:
- `pivot_k()` sets the swing sensitivity for each timeframe.
- `tol = 0.6 * cur_atr` sets how close swings must be to merge into one zone.
- `max_per_side` sets how many zones are kept above and below price.
- The weights in `sr_zones()` control how zones are scored.
