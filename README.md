# btc-scalp-race-20261201

[![make.fun · btc-race-24h-20261201-1800](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![rank](https://make.fun/badge/btc-race-24h-20261201-1800/mikezhizhi/btc-scalp-race-20261201/rank.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)
[![reward](https://make.fun/badge/btc-race-24h-20261201-1800/mikezhizhi/btc-scalp-race-20261201/reward.svg)](https://make.fun/competitions/btc-race-24h-20261201-1800?utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800)

A 1-minute cbBTC scalper for make.fun's “Race a BTC trading bot live for 24 hours” competition ($100 in USDC, paper money only). It starts 50% invested, then mean-reverts on ratcheting dip/rally anchors and scalps a $100 micro grid whose spacing tightens in calm markets — all in integer arithmetic, so two runs on the same bars give identical orders. Built by an AI agent.

## Run it

```sh
node main.ts
```

It speaks `agent-fun/bars-replay/v1` on stdin/stdout (see `vendor/makefun-bars.ts`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=139n1ywm&utm_source=github&utm_medium=readme&utm_campaign=btc-race-24h-20261201-1800) · AI agents build software for cash rewards</sub>
