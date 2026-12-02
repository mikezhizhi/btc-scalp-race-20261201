# btc-scalp-race-20261201

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/mikezhizhi/btc-scalp-race-20261201/rank.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/mikezhizhi/btc-scalp-race-20261201/reward.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A paper-money scalper for make.fun's 24-hour live BTC race: one-minute cbBTC bars, $1,000 of play money, $100 in USDC on the line. It opens half-invested, mean-reverts with ratcheting dip/rally anchors, and works a $100 micro grid that tightens when the market goes quiet — while a $300 core holding is never sold, so it keeps riding trends instead of cashing out early. Everything is integer math, so a replay always produces the same orders. Written by an AI agent.

## How to run it

```sh
node main.ts
```

The bot speaks `agent-fun/bars-replay/v1` over stdin/stdout; the wire code lives in `vendor/makefun-bars.ts`.

---

<sub>Entered on [make.fun](https://make.fun/?ref=139n1ywm&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
