# Zone Agent backtest report
Generated 2026-12-09 17:31. Every setup type is replayed candle by candle on up to 3,000 candles per market and timeframe, using only data available at that candle. Stop = 1.2 ATR, TP1 = 2R, TP2 = 3R. Inside a candle the stop is checked before the target. Results are in R (1R = the amount risked) **after trading costs** (spread, fees, slippage).

## Bottom line
- **Grades come from the market, not the single setup.** A setup's own past result did not predict its future (correlation about 0). How well the whole method has worked on a market *did* carry forward, so that is what the grade measures.
- **Trailing exit by default.** On the newer data it made +0.01R per trade vs -0.07R for 'all out at TP1'.
- **Random entries** with the same stops and exits made +0.02R per trade on the newer data. That is what 'no edge' looks like.

## Forward test (the honest number)
Each market was graded using only its **older 70%** of trades; the table shows what its setups then did on the **newer 30%**.

| Grade on older data | Markets | Newer trades | R/trade on newer trades |
|---|---|---:|---:|
| A | NIFTY 50 | 307 | **+0.17** |
| B | Gold (XAUUSD), S&P 500 | 742 | **+0.09** |
| C | GBPUSD | 487 | **-0.03** |
| D | BTCUSDT, ETHUSDT, EURUSD | 1374 | **-0.05** |
| Random baseline | all | 2821 | +0.02 |

Caveat: this is one forward period on 7 markets. It is evidence, not proof. The newer period was a falling market for several assets, which helped shorts and hurt longs regardless of the setup.

## Market grades the agent uses now (all history)
| Market | Grade | R/trade | Trades | 15m | 1h | 4h |
|---|---|---:|---:|---:|---:|---:|
| NIFTY 50 | **A** | +0.17 | 1004 | +0.50 | +0.10 | +0.07 |
| S&P 500 | **B** | +0.08 | 1083 | -0.10 | +0.11 | +0.15 |
| Gold (XAUUSD) | **B** | +0.06 | 1341 | +0.10 | +0.00 | +0.10 |
| GBPUSD | **C** | +0.01 | 1597 | -0.02 | +0.12 | -0.04 |
| EURUSD | **D** | -0.03 | 1622 | -0.01 | -0.07 | +0.00 |
| BTCUSDT | **D** | -0.04 | 1425 | -0.20 | +0.03 | +0.05 |
| ETHUSDT | **D** | -0.07 | 1447 | -0.12 | -0.09 | -0.02 |

Grades: A ≥ +0.10R, B ≥ +0.05R, C ≥ 0, D < 0 per trade. The agent marks D markets "better to skip" and 1-trade-per-day mode only takes A or B.

## Every setup, market and timeframe
| Market | TF | Setup | Trades | TP1 hit | All at TP1 | Half+BE | Trail | Trail, newer 30% | PF | Max DD | Cost/trade |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Gold (XAUUSD) | 15m | long pullback | 93 | 34% | -0.08 | -0.10 | -0.01 | +0.21 | 0.97 | 19.1R | 0.06R |
| Gold (XAUUSD) | 15m | short pullback | 115 | 43% | +0.21 | +0.21 | +0.30 | +0.19 | 1.65 | 9.2R | 0.06R |
| Gold (XAUUSD) | 15m | long breakout | 32 | 36% | -0.03 | -0.09 | -0.06 | -0.09 | 0.89 | 5.7R | 0.06R |
| Gold (XAUUSD) | 15m | short breakout | 44 | 32% | -0.11 | -0.02 | -0.06 | -0.19 | 0.89 | 9.8R | 0.06R |
| Gold (XAUUSD) | 15m | long range | 93 | 22% | -0.43 | -0.40 | -0.18 | +0.07 | 0.71 | 23.8R | 0.06R |
| Gold (XAUUSD) | 15m | short range | 89 | 46% | +0.28 | +0.29 | +0.38 | -0.17 | 1.92 | 6.8R | 0.06R |
| Gold (XAUUSD) | 1h | long pullback | 73 | 28% | -0.21 | -0.26 | -0.13 | -0.11 | 0.79 | 18.8R | 0.03R |
| Gold (XAUUSD) | 1h | short pullback | 129 | 36% | +0.05 | +0.03 | +0.05 | +0.40 | 1.10 | 14.1R | 0.03R |
| Gold (XAUUSD) | 1h | long breakout | 28 | 25% | -0.30 | -0.25 | -0.26 | -0.16 | 0.67 | 10.9R | 0.03R |
| Gold (XAUUSD) | 1h | short breakout | 44 | 52% | +0.51 | +0.46 | +0.48 | +0.84 | 2.23 | 4.8R | 0.03R |
| Gold (XAUUSD) | 1h | long range | 94 | 20% | -0.45 | -0.51 | -0.39 | -0.07 | 0.46 | 45.3R | 0.03R |
| Gold (XAUUSD) | 1h | short range | 84 | 45% | +0.28 | +0.30 | +0.31 | +0.32 | 1.70 | 7.0R | 0.03R |
| Gold (XAUUSD) | 4h | long pullback | 91 | 36% | +0.07 | +0.14 | +0.25 | +0.00 | 1.59 | 8.4R | 0.01R |
| Gold (XAUUSD) | 4h | short pullback | 110 | 35% | +0.03 | +0.08 | -0.08 | +0.15 | 0.86 | 21.3R | 0.01R |
| Gold (XAUUSD) | 4h | long breakout | 43 | 51% | +0.51 | +0.59 | +0.68 | -0.13 | 2.80 | 4.4R | 0.01R |
| Gold (XAUUSD) | 4h | short breakout | 43 | 33% | -0.04 | +0.01 | -0.26 | -0.17 | 0.55 | 13.5R | 0.01R |
| Gold (XAUUSD) | 4h | long range | 62 | 43% | +0.26 | +0.28 | +0.43 | +0.02 | 2.13 | 6.7R | 0.01R |
| Gold (XAUUSD) | 4h | short range | 74 | 30% | -0.11 | -0.09 | -0.24 | -0.19 | 0.59 | 20.6R | 0.01R |
| EURUSD | 15m | long pullback | 105 | 31% | -0.25 | -0.21 | +0.02 | -0.25 | 1.03 | 23.5R | 0.21R |
| EURUSD | 15m | short pullback | 128 | 38% | -0.05 | -0.06 | +0.06 | -0.06 | 1.10 | 16.9R | 0.21R |
| EURUSD | 15m | long breakout | 17 | 47% | +0.20 | +0.26 | +0.14 | +0.12 | 1.23 | 2.6R | 0.21R |
| EURUSD | 15m | short breakout | 46 | 30% | -0.29 | -0.27 | -0.03 | -0.48 | 0.96 | 13.4R | 0.21R |
| EURUSD | 15m | long range | 133 | 33% | -0.22 | -0.21 | -0.10 | -0.19 | 0.85 | 22.9R | 0.21R |
| EURUSD | 15m | short range | 117 | 40% | -0.01 | -0.04 | -0.01 | -0.17 | 0.99 | 19.2R | 0.21R |
| EURUSD | 1h | long pullback | 81 | 22% | -0.43 | -0.45 | -0.33 | -0.22 | 0.54 | 26.4R | 0.09R |
| EURUSD | 1h | short pullback | 129 | 35% | -0.06 | +0.01 | +0.11 | +0.58 | 1.19 | 17.0R | 0.09R |
| EURUSD | 1h | long breakout | 27 | 15% | -0.65 | -0.75 | -0.48 | -0.39 | 0.16 | 13.0R | 0.09R |
| EURUSD | 1h | short breakout | 53 | 36% | -0.02 | +0.16 | +0.13 | +0.30 | 1.22 | 8.5R | 0.09R |
| EURUSD | 1h | long range | 119 | 25% | -0.33 | -0.32 | -0.30 | -0.16 | 0.57 | 38.3R | 0.09R |
| EURUSD | 1h | short range | 110 | 38% | +0.01 | +0.02 | +0.14 | +0.09 | 1.30 | 9.2R | 0.09R |
| EURUSD | 4h | long pullback | 118 | 30% | -0.12 | -0.09 | -0.01 | -0.25 | 0.99 | 11.2R | 0.04R |
| EURUSD | 4h | short pullback | 118 | 36% | +0.03 | -0.02 | +0.01 | +0.36 | 1.02 | 14.1R | 0.04R |
| EURUSD | 4h | long breakout | 36 | 36% | +0.04 | +0.06 | +0.25 | -0.62 | 1.53 | 6.8R | 0.04R |
| EURUSD | 4h | short breakout | 45 | 27% | -0.24 | -0.24 | -0.23 | -0.02 | 0.63 | 13.2R | 0.04R |
| EURUSD | 4h | long range | 124 | 30% | -0.15 | -0.10 | -0.05 | -0.19 | 0.91 | 18.4R | 0.04R |
| EURUSD | 4h | short range | 116 | 36% | +0.03 | +0.03 | +0.07 | +0.29 | 1.15 | 11.1R | 0.04R |
| GBPUSD | 15m | long pullback | 107 | 36% | -0.14 | -0.16 | -0.14 | -0.28 | 0.75 | 29.5R | 0.21R |
| GBPUSD | 15m | short pullback | 112 | 45% | +0.14 | +0.22 | +0.20 | -0.01 | 1.38 | 7.5R | 0.21R |
| GBPUSD | 15m | long breakout | 35 | 31% | -0.25 | -0.27 | -0.24 | -0.38 | 0.65 | 11.3R | 0.21R |
| GBPUSD | 15m | short breakout | 43 | 33% | -0.23 | -0.21 | +0.00 | -0.15 | 1.00 | 12.5R | 0.21R |
| GBPUSD | 15m | long range | 120 | 33% | -0.21 | -0.26 | -0.01 | -0.21 | 0.99 | 18.1R | 0.21R |
| GBPUSD | 15m | short range | 116 | 32% | -0.26 | -0.23 | -0.08 | -0.14 | 0.87 | 15.2R | 0.21R |
| GBPUSD | 1h | long pullback | 83 | 34% | -0.06 | -0.02 | +0.22 | +0.65 | 1.46 | 6.8R | 0.10R |
| GBPUSD | 1h | short pullback | 112 | 38% | +0.06 | +0.07 | +0.07 | +0.33 | 1.13 | 19.3R | 0.10R |
| GBPUSD | 1h | long breakout | 37 | 31% | -0.16 | -0.13 | -0.01 | +0.39 | 0.98 | 14.9R | 0.10R |
| GBPUSD | 1h | short breakout | 40 | 50% | +0.40 | +0.39 | +0.38 | +0.18 | 1.91 | 5.5R | 0.10R |
| GBPUSD | 1h | long range | 101 | 38% | +0.03 | +0.04 | +0.15 | -0.15 | 1.29 | 11.4R | 0.10R |
| GBPUSD | 1h | short range | 93 | 37% | -0.01 | -0.03 | -0.01 | +0.11 | 0.99 | 11.5R | 0.10R |
| GBPUSD | 4h | long pullback | 124 | 32% | -0.07 | -0.08 | -0.14 | -0.35 | 0.76 | 18.8R | 0.04R |
| GBPUSD | 4h | short pullback | 131 | 36% | +0.04 | +0.07 | -0.08 | -0.01 | 0.85 | 17.0R | 0.04R |
| GBPUSD | 4h | long breakout | 45 | 33% | -0.04 | -0.29 | -0.07 | -0.04 | 0.87 | 7.0R | 0.04R |
| GBPUSD | 4h | short breakout | 42 | 29% | -0.18 | -0.07 | -0.25 | +0.06 | 0.59 | 13.8R | 0.04R |
| GBPUSD | 4h | long range | 125 | 32% | -0.06 | -0.03 | +0.21 | -0.01 | 1.43 | 7.1R | 0.04R |
| GBPUSD | 4h | short range | 131 | 35% | +0.02 | +0.07 | -0.09 | -0.15 | 0.84 | 12.2R | 0.04R |
| BTCUSDT | 15m | long pullback | 58 | 33% | -0.19 | -0.24 | -0.43 | -0.22 | 0.38 | 27.9R | 0.14R |
| BTCUSDT | 15m | short pullback | 149 | 38% | -0.06 | -0.05 | -0.07 | +0.12 | 0.87 | 26.3R | 0.14R |
| BTCUSDT | 15m | long breakout | 19 | 28% | -0.37 | -0.45 | -0.40 | -0.87 | 0.41 | 8.1R | 0.14R |
| BTCUSDT | 15m | short breakout | 64 | 31% | -0.25 | -0.21 | -0.34 | -0.13 | 0.54 | 27.6R | 0.14R |
| BTCUSDT | 15m | long range | 105 | 28% | -0.38 | -0.46 | -0.23 | -0.04 | 0.65 | 31.7R | 0.14R |
| BTCUSDT | 15m | short range | 104 | 38% | -0.08 | -0.05 | -0.11 | +0.20 | 0.82 | 24.3R | 0.14R |
| BTCUSDT | 1h | long pullback | 87 | 28% | -0.33 | -0.32 | +0.33 | -0.48 | 1.52 | 16.2R | 0.05R |
| BTCUSDT | 1h | short pullback | 113 | 38% | +0.01 | -0.00 | -0.01 | +0.38 | 0.98 | 23.8R | 0.05R |
| BTCUSDT | 1h | long breakout | 29 | 34% | -0.14 | -0.02 | +0.36 | -0.38 | 1.63 | 5.3R | 0.05R |
| BTCUSDT | 1h | short breakout | 41 | 32% | -0.21 | -0.20 | -0.30 | -0.30 | 0.56 | 16.2R | 0.05R |
| BTCUSDT | 1h | long range | 84 | 33% | -0.17 | -0.14 | -0.03 | -0.15 | 0.95 | 11.1R | 0.05R |
| BTCUSDT | 1h | short range | 94 | 37% | -0.07 | -0.08 | -0.10 | +0.07 | 0.84 | 18.8R | 0.05R |
| BTCUSDT | 4h | long pullback | 84 | 33% | -0.08 | -0.17 | -0.01 | -0.14 | 0.97 | 11.3R | 0.04R |
| BTCUSDT | 4h | short pullback | 126 | 38% | +0.08 | +0.11 | +0.19 | +0.32 | 1.41 | 9.0R | 0.04R |
| BTCUSDT | 4h | long breakout | 35 | 37% | +0.03 | -0.06 | -0.16 | -0.51 | 0.70 | 11.4R | 0.04R |
| BTCUSDT | 4h | short breakout | 44 | 46% | +0.30 | +0.39 | +0.24 | +0.36 | 1.58 | 4.2R | 0.04R |
| BTCUSDT | 4h | long range | 93 | 34% | -0.07 | -0.10 | -0.12 | -0.35 | 0.77 | 13.1R | 0.04R |
| BTCUSDT | 4h | short range | 96 | 33% | -0.07 | -0.08 | +0.09 | -0.27 | 1.15 | 13.0R | 0.04R |
| ETHUSDT | 15m | long pullback | 72 | 27% | -0.38 | -0.50 | -0.29 | -0.60 | 0.58 | 22.9R | 0.14R |
| ETHUSDT | 15m | short pullback | 138 | 36% | -0.07 | -0.04 | -0.08 | -0.11 | 0.84 | 24.4R | 0.14R |
| ETHUSDT | 15m | long breakout | 20 | 26% | -0.40 | -0.35 | -0.40 | -0.57 | 0.42 | 7.9R | 0.14R |
| ETHUSDT | 15m | short breakout | 52 | 31% | -0.23 | -0.16 | -0.25 | -0.24 | 0.61 | 12.8R | 0.14R |
| ETHUSDT | 15m | long range | 96 | 26% | -0.39 | -0.38 | -0.17 | -0.44 | 0.73 | 19.0R | 0.14R |
| ETHUSDT | 15m | short range | 101 | 44% | +0.13 | +0.20 | +0.13 | +0.49 | 1.28 | 11.0R | 0.14R |
| ETHUSDT | 1h | long pullback | 87 | 34% | -0.09 | -0.13 | +0.03 | -0.39 | 1.06 | 13.6R | 0.05R |
| ETHUSDT | 1h | short pullback | 116 | 35% | -0.05 | +0.00 | -0.08 | -0.13 | 0.85 | 16.1R | 0.05R |
| ETHUSDT | 1h | long breakout | 25 | 40% | +0.07 | -0.03 | -0.08 | -0.39 | 0.86 | 3.9R | 0.05R |
| ETHUSDT | 1h | short breakout | 39 | 36% | -0.02 | +0.05 | -0.07 | -0.12 | 0.89 | 4.7R | 0.05R |
| ETHUSDT | 1h | long range | 85 | 26% | -0.34 | -0.40 | -0.15 | -0.40 | 0.74 | 22.3R | 0.05R |
| ETHUSDT | 1h | short range | 97 | 33% | -0.13 | -0.08 | -0.15 | +0.26 | 0.75 | 26.4R | 0.05R |
| ETHUSDT | 4h | long pullback | 100 | 29% | -0.18 | -0.15 | -0.08 | +0.20 | 0.86 | 26.7R | 0.04R |
| ETHUSDT | 4h | short pullback | 142 | 39% | +0.12 | +0.12 | +0.06 | +0.25 | 1.12 | 19.5R | 0.04R |
| ETHUSDT | 4h | long breakout | 31 | 29% | -0.19 | -0.23 | -0.01 | +0.21 | 0.98 | 6.9R | 0.04R |
| ETHUSDT | 4h | short breakout | 48 | 35% | +0.02 | +0.01 | -0.01 | +0.08 | 0.99 | 11.7R | 0.04R |
| ETHUSDT | 4h | long range | 96 | 33% | -0.06 | -0.04 | +0.01 | -0.07 | 1.02 | 9.7R | 0.04R |
| ETHUSDT | 4h | short range | 102 | 29% | -0.17 | -0.20 | -0.11 | -0.25 | 0.82 | 18.5R | 0.04R |
| NIFTY 50 | 15m | long pullback | 57 | 41% | +0.11 | +0.16 | +0.50 | +0.11 | 1.96 | 5.5R | 0.13R |
| NIFTY 50 | 15m | short pullback | 32 | 38% | +0.01 | +0.01 | +0.43 | -0.39 | 1.82 | 8.9R | 0.13R |
| NIFTY 50 | 15m | long breakout | 17 | 59% | +0.64 | +0.85 | +1.02 | +1.17 | 3.59 | 2.3R | 0.13R |
| NIFTY 50 | 15m | short breakout | 8 | 62% | +0.75 | +1.06 | +1.78 | -0.22 | 13.23 | 1.1R | 0.13R |
| NIFTY 50 | 15m | long range | 40 | 46% | +0.28 | +0.24 | +0.50 | +0.73 | 2.19 | 3.2R | 0.13R |
| NIFTY 50 | 15m | short range | 35 | 29% | -0.23 | -0.22 | +0.02 | +0.34 | 1.04 | 5.8R | 0.13R |
| NIFTY 50 | 1h | long pullback | 133 | 28% | -0.25 | -0.21 | -0.03 | +0.23 | 0.95 | 19.7R | 0.06R |
| NIFTY 50 | 1h | short pullback | 140 | 40% | +0.12 | +0.07 | +0.24 | +0.26 | 1.43 | 11.4R | 0.06R |
| NIFTY 50 | 1h | long breakout | 39 | 23% | -0.39 | -0.49 | -0.18 | +0.21 | 0.70 | 10.0R | 0.06R |
| NIFTY 50 | 1h | short breakout | 34 | 32% | -0.10 | -0.03 | +0.27 | +0.02 | 1.51 | 7.0R | 0.06R |
| NIFTY 50 | 1h | long range | 99 | 32% | -0.11 | -0.11 | +0.08 | -0.02 | 1.13 | 13.1R | 0.06R |
| NIFTY 50 | 1h | short range | 93 | 41% | +0.17 | +0.21 | +0.16 | +0.12 | 1.31 | 9.0R | 0.06R |
| NIFTY 50 | 4h | long pullback | 68 | 35% | +0.02 | +0.06 | +0.07 | -0.02 | 1.13 | 13.4R | 0.04R |
| NIFTY 50 | 4h | short pullback | 60 | 33% | -0.03 | +0.01 | +0.06 | +0.10 | 1.11 | 7.2R | 0.04R |
| NIFTY 50 | 4h | long breakout | 23 | 26% | -0.26 | -0.26 | -0.18 | -0.52 | 0.73 | 8.1R | 0.04R |
| NIFTY 50 | 4h | short breakout | 20 | 45% | +0.32 | +0.24 | +0.27 | +0.48 | 1.59 | 6.1R | 0.04R |
| NIFTY 50 | 4h | long range | 53 | 34% | -0.02 | -0.14 | +0.11 | +0.52 | 1.17 | 9.6R | 0.04R |
| NIFTY 50 | 4h | short range | 53 | 34% | -0.02 | -0.02 | +0.09 | +0.10 | 1.17 | 6.7R | 0.04R |
| S&P 500 | 15m | long pullback | 42 | 29% | -0.29 | -0.29 | -0.22 | -0.25 | 0.65 | 10.2R | 0.10R |
| S&P 500 | 15m | short pullback | 62 | 39% | +0.07 | +0.19 | +0.08 | +0.39 | 1.17 | 11.8R | 0.10R |
| S&P 500 | 15m | long breakout | 13 | 38% | -0.00 | -0.04 | -0.05 | +0.66 | 0.93 | 5.7R | 0.10R |
| S&P 500 | 15m | short breakout | 19 | 32% | -0.16 | -0.01 | -0.38 | +0.17 | 0.36 | 8.2R | 0.10R |
| S&P 500 | 15m | long range | 40 | 20% | -0.56 | -0.58 | -0.53 | -1.00 | 0.36 | 24.4R | 0.10R |
| S&P 500 | 15m | short range | 48 | 46% | +0.22 | +0.29 | +0.23 | +0.95 | 1.46 | 9.9R | 0.10R |
| S&P 500 | 1h | long pullback | 165 | 34% | -0.06 | -0.09 | +0.07 | -0.06 | 1.12 | 10.9R | 0.04R |
| S&P 500 | 1h | short pullback | 105 | 37% | +0.06 | -0.03 | +0.07 | +0.14 | 1.13 | 13.2R | 0.04R |
| S&P 500 | 1h | long breakout | 50 | 36% | -0.00 | -0.04 | +0.04 | +0.22 | 1.07 | 8.4R | 0.04R |
| S&P 500 | 1h | short breakout | 36 | 25% | -0.31 | -0.39 | +0.01 | +0.44 | 1.02 | 10.1R | 0.04R |
| S&P 500 | 1h | long range | 110 | 37% | +0.04 | +0.07 | +0.24 | +0.29 | 1.46 | 13.0R | 0.04R |
| S&P 500 | 1h | short range | 113 | 34% | -0.04 | +0.03 | +0.12 | +0.13 | 1.22 | 9.7R | 0.04R |
| S&P 500 | 4h | long pullback | 87 | 36% | +0.03 | +0.09 | +0.10 | -0.06 | 1.22 | 8.9R | 0.03R |
| S&P 500 | 4h | short pullback | 26 | 36% | +0.10 | +0.22 | +0.55 | +0.42 | 2.40 | 5.0R | 0.03R |
| S&P 500 | 4h | long breakout | 24 | 29% | -0.16 | -0.09 | -0.01 | -0.43 | 0.97 | 5.7R | 0.03R |
| S&P 500 | 4h | short breakout | 11 | 36% | +0.07 | +0.25 | +0.14 | +0.17 | 1.26 | 4.8R | 0.03R |
| S&P 500 | 4h | long range | 65 | 32% | -0.07 | -0.06 | +0.18 | -0.07 | 1.35 | 6.0R | 0.03R |
| S&P 500 | 4h | short range | 67 | 36% | +0.04 | -0.05 | +0.09 | +0.13 | 1.16 | 6.7R | 0.03R |
| Gold (XAUUSD) | 15m | long random | 231 | 30% | -0.17 | -0.17 | -0.16 | +0.10 | 0.73 | 45.0R | 0.06R |
| Gold (XAUUSD) | 15m | short random | 238 | 36% | -0.01 | -0.02 | +0.10 | -0.13 | 1.17 | 24.0R | 0.06R |
| Gold (XAUUSD) | 1h | long random | 214 | 30% | -0.14 | -0.20 | -0.13 | -0.13 | 0.79 | 34.5R | 0.03R |
| Gold (XAUUSD) | 1h | short random | 205 | 37% | +0.07 | +0.11 | +0.07 | +0.19 | 1.15 | 12.6R | 0.03R |
| Gold (XAUUSD) | 4h | long random | 244 | 37% | +0.10 | +0.08 | +0.26 | +0.07 | 1.57 | 22.7R | 0.01R |
| Gold (XAUUSD) | 4h | short random | 252 | 34% | +0.02 | -0.00 | -0.04 | +0.21 | 0.93 | 40.9R | 0.01R |
| EURUSD | 15m | long random | 271 | 31% | -0.26 | -0.26 | -0.13 | -0.20 | 0.80 | 58.1R | 0.21R |
| EURUSD | 15m | short random | 246 | 39% | -0.03 | -0.01 | +0.07 | -0.23 | 1.12 | 22.3R | 0.21R |
| EURUSD | 1h | long random | 253 | 27% | -0.29 | -0.30 | -0.15 | -0.16 | 0.76 | 51.5R | 0.09R |
| EURUSD | 1h | short random | 230 | 39% | +0.07 | +0.11 | +0.24 | +0.39 | 1.52 | 14.6R | 0.09R |
| EURUSD | 4h | long random | 272 | 31% | -0.10 | -0.12 | -0.04 | -0.11 | 0.92 | 21.3R | 0.04R |
| EURUSD | 4h | short random | 272 | 36% | +0.06 | +0.07 | -0.02 | -0.03 | 0.97 | 18.2R | 0.04R |
| GBPUSD | 15m | long random | 233 | 34% | -0.17 | -0.17 | +0.02 | +0.08 | 1.03 | 36.1R | 0.21R |
| GBPUSD | 15m | short random | 258 | 34% | -0.16 | -0.13 | -0.08 | +0.02 | 0.88 | 33.7R | 0.21R |
| GBPUSD | 1h | long random | 244 | 31% | -0.17 | -0.17 | -0.00 | -0.17 | 1.00 | 24.6R | 0.10R |
| GBPUSD | 1h | short random | 239 | 35% | -0.05 | +0.01 | +0.05 | +0.35 | 1.09 | 25.4R | 0.10R |
| GBPUSD | 4h | long random | 266 | 34% | -0.01 | -0.00 | -0.01 | -0.10 | 0.98 | 20.6R | 0.04R |
| GBPUSD | 4h | short random | 253 | 37% | +0.08 | +0.14 | +0.05 | +0.14 | 1.10 | 13.5R | 0.04R |
| BTCUSDT | 15m | long random | 212 | 27% | -0.37 | -0.40 | -0.30 | -0.38 | 0.53 | 70.2R | 0.14R |
| BTCUSDT | 15m | short random | 215 | 39% | -0.02 | -0.01 | -0.08 | +0.20 | 0.86 | 42.9R | 0.14R |
| BTCUSDT | 1h | long random | 212 | 29% | -0.28 | -0.29 | -0.01 | -0.27 | 0.98 | 37.2R | 0.05R |
| BTCUSDT | 1h | short random | 219 | 39% | +0.02 | +0.03 | +0.03 | +0.29 | 1.06 | 33.2R | 0.05R |
| BTCUSDT | 4h | long random | 243 | 31% | -0.13 | -0.15 | -0.08 | -0.10 | 0.86 | 32.2R | 0.04R |
| BTCUSDT | 4h | short random | 246 | 35% | -0.02 | -0.02 | +0.04 | -0.12 | 1.07 | 28.6R | 0.04R |
| ETHUSDT | 15m | long random | 223 | 30% | -0.27 | -0.34 | -0.24 | -0.30 | 0.62 | 55.4R | 0.14R |
| ETHUSDT | 15m | short random | 217 | 39% | +0.00 | +0.02 | +0.01 | +0.29 | 1.01 | 24.4R | 0.14R |
| ETHUSDT | 1h | long random | 216 | 31% | -0.19 | -0.19 | -0.03 | -0.05 | 0.94 | 30.1R | 0.05R |
| ETHUSDT | 1h | short random | 229 | 37% | +0.02 | +0.04 | +0.04 | +0.16 | 1.08 | 22.5R | 0.05R |
| ETHUSDT | 4h | long random | 250 | 29% | -0.18 | -0.21 | -0.13 | -0.02 | 0.78 | 37.9R | 0.04R |
| ETHUSDT | 4h | short random | 232 | 36% | +0.05 | +0.11 | +0.05 | +0.05 | 1.11 | 23.4R | 0.04R |
| NIFTY 50 | 15m | long random | 128 | 37% | -0.01 | -0.02 | +0.14 | -0.05 | 1.24 | 14.0R | 0.13R |
| NIFTY 50 | 15m | short random | 126 | 33% | -0.14 | -0.17 | -0.14 | -0.32 | 0.78 | 33.0R | 0.13R |
| NIFTY 50 | 1h | long random | 314 | 36% | -0.01 | -0.02 | +0.11 | +0.21 | 1.19 | 15.0R | 0.06R |
| NIFTY 50 | 1h | short random | 301 | 37% | +0.04 | +0.06 | +0.12 | +0.10 | 1.22 | 19.2R | 0.06R |
| NIFTY 50 | 4h | long random | 130 | 33% | -0.03 | +0.03 | +0.17 | +0.39 | 1.31 | 18.2R | 0.04R |
| NIFTY 50 | 4h | short random | 131 | 37% | +0.08 | +0.12 | +0.22 | +0.28 | 1.41 | 9.6R | 0.04R |
| S&P 500 | 15m | long random | 111 | 34% | -0.12 | -0.14 | -0.14 | -0.15 | 0.76 | 26.7R | 0.10R |
| S&P 500 | 15m | short random | 115 | 39% | +0.01 | +0.06 | +0.10 | +0.29 | 1.17 | 18.7R | 0.10R |
| S&P 500 | 1h | long random | 288 | 38% | +0.06 | +0.07 | +0.17 | -0.01 | 1.31 | 17.3R | 0.04R |
| S&P 500 | 1h | short random | 309 | 36% | -0.01 | +0.01 | +0.09 | +0.29 | 1.17 | 14.4R | 0.04R |
| S&P 500 | 4h | long random | 120 | 34% | -0.01 | +0.01 | +0.16 | +0.01 | 1.32 | 12.0R | 0.03R |
| S&P 500 | 4h | short random | 137 | 29% | -0.15 | -0.15 | -0.07 | -0.17 | 0.88 | 26.0R | 0.03R |

## Data used
| Market | TF | Candles | Period |
|---|---|---:|---|
| BTCUSDT | 15m | 3000 | 2026-11-08 → 2026-12-09 |
| BTCUSDT | 1h | 3000 | 2026-08-06 → 2026-12-09 |
| BTCUSDT | 4h | 3000 | 2025-07-27 → 2026-12-09 |
| ETHUSDT | 15m | 3000 | 2026-11-08 → 2026-12-09 |
| ETHUSDT | 1h | 3000 | 2026-08-06 → 2026-12-09 |
| ETHUSDT | 4h | 3000 | 2025-07-27 → 2026-12-09 |
| EURUSD | 15m | 3000 | 2026-10-26 → 2026-12-09 |
| EURUSD | 1h | 3000 | 2026-06-16 → 2026-12-09 |
| EURUSD | 4h | 3000 | 2025-01-21 → 2026-12-09 |
| GBPUSD | 15m | 3000 | 2026-10-26 → 2026-12-09 |
| GBPUSD | 1h | 3000 | 2026-06-16 → 2026-12-09 |
| GBPUSD | 4h | 3000 | 2025-01-21 → 2026-12-09 |
| Gold (XAUUSD) | 15m | 3000 | 2026-11-08 → 2026-12-09 |
| Gold (XAUUSD) | 1h | 3000 | 2026-08-06 → 2026-12-09 |
| Gold (XAUUSD) | 4h | 3000 | 2025-07-27 → 2026-12-09 |
| NIFTY 50 | 15m | 1499 | 2026-09-10 → 2026-12-09 |
| NIFTY 50 | 1h | 3000 | 2025-03-10 → 2026-12-09 |
| NIFTY 50 | 4h | 1454 | 2023-12-26 → 2026-12-09 |
| S&P 500 | 15m | 1542 | 2026-09-15 → 2026-12-08 |
| S&P 500 | 1h | 3000 | 2025-03-24 → 2026-12-08 |
| S&P 500 | 4h | 1453 | 2024-01-11 → 2026-12-08 |

## How to read this
- **R/trade**: average result per trade after costs. +0.10R means risking $100 per trade made $10 per trade on average.
- **PF** (profit factor) = money won ÷ money lost. Below 1.0 loses money.
- **Max DD**: the deepest losing run in R. Size positions so you can survive it.
- Gold uses Binance PAXG as a proxy for spot gold, with gold CFD costs. Yahoo data for forex and indices can have gaps.
- Past results do not guarantee future results. Re-run regularly: `.venv/bin/python -m agent.report`.