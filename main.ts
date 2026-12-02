// btc-scalp-race-20261201 — a one-minute cbBTC scalper built for the
// make.fun 24-hour live race (btc-race-24h-20261201-1800, $100 in USDC,
// paper money only: nothing here ever touches real funds).
//
// How it trades, in one paragraph: it opens half-invested, then works two
// mean-reversion mechanisms on top of that core holding. A ratcheting
// anchor pair buys $200 into dips and sells $200 into rallies, each trigger
// re-seating both anchors at the triggering close so the next trigger needs
// a fresh move. A micro grid struck from the first tradeable close buys or
// sells $100 every time the close crosses one rung of 15 bps (40 bps once
// the trailing 120-bar range widens past 60 bps). A $300 slice of the
// position is never sold, so the bot keeps riding a trend instead of
// banking everything early and then sitting in cash while the market runs
// away — on the frozen 24-hour dev window that floor is worth roughly
// double the PnL of the no-floor version, and it also improves the earlier
// four-hour race's dev window, so the gain is not a one-window fluke.
//
// Determinism: every price is handled as a bigint straight from the bar,
// every amount is an integer number of micro-USDC, and there is no clock,
// no network and no randomness anywhere. Two runs over the same bars emit
// the same orders byte for byte. Orders are capped at 100 bps of slippage,
// buys need the cash on hand, sells need a position worth selling, and
// nothing trades while the harness is still warming up.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const TICKER = 'CBBTC';
const TEN_K = 10_000n;
const SLIP_CAP_BPS = 100;
const OPEN_BUY = 500_000_000n; // $500 on the first tradeable batch
const ANCHOR_BUY = 200_000_000n; // $200 dip buy
const ANCHOR_SELL = 200_000_000n; // $200 rally sell
const RUNG_SIZE = 100_000_000n; // $100 grid slice
const DIP_BPS = 25n;
const RALLY_BPS = 80n;
const LOOKBACK = 120;
const CALM_BPS = 60n;
const TIGHT_BPS = 15n;
const LOOSE_BPS = 40n;
const KEEP_HOLDING = 300_000_000n; // $300 of the position is never sold

type Order = BuyInput | SellInput;

/** How much of the ticker `usd` micro-USDC buys at `price`. */
function sizeFor(state: BarsState, price: bigint, usd: bigint): bigint {
  const asset = state.symbols.get(TICKER)!;
  const quotePow = BigInt(state.hello.capital.quote_scale);
  return (usd * 10n ** BigInt(asset.qty_scale + asset.price_scale)) / (price * 10n ** quotePow);
}

/** Bigint floor division (plain `/` truncates toward zero). */
function divFloor(top: bigint, bottom: bigint): bigint {
  const q = top / bottom;
  return top % bottom === 0n || top >= 0n ? q : q - 1n;
}

// --- rolling state, reset only by a fresh process -------------------------
const recent: bigint[] = [];
const rungBySpacing = new Map<bigint, bigint>();
let live = false;
let base: bigint | null = null;
let dipAnchor: bigint | null = null;
let rallyAnchor: bigint | null = null;

function rungWidth(spacing: bigint): bigint {
  return (base! * spacing) / TEN_K;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === TICKER);
    if (bar === undefined) return [];
    const px = BigInt(bar.c);
    recent.push(px);
    if (recent.length > LOOKBACK) recent.shift();
    if (state.warmingUp) return [];

    const held = state.positions.get(TICKER);
    const heldQty = held?.qty ?? 0n;
    const heldUsd = state.value(TICKER, heldQty, px);
    let cashLeft = state.cash;
    const orders: Order[] = [];
    let didBuy = false;
    let didSell = false;

    const buyDollars = (usd: bigint): void => {
      if (cashLeft < usd) return;
      orders.push({ side: 'buy', symbol: TICKER, notional_quote_units: usd, max_slippage_bps: SLIP_CAP_BPS });
      cashLeft -= usd;
      didBuy = true;
    };
    const sellDollars = (usd: bigint): void => {
      if (heldQty === 0n || heldUsd === 0n) return;
      // Keep the $300 core holding: never sell down to it or through it.
      if (heldUsd <= KEEP_HOLDING + usd) return;
      // Aim a hair above the target so truncation in sizeFor can never
      // leave the fill under the $1 minimum notional; selling out entirely
      // is exempt from that minimum, so a position worth no more than the
      // target goes out whole instead.
      const aim = (usd * 101n) / 100n;
      const qty = heldUsd <= aim ? heldQty : sizeFor(state, px, aim);
      if (qty === 0n) return;
      orders.push({ side: 'sell', symbol: TICKER, qty, max_slippage_bps: SLIP_CAP_BPS });
      didSell = true;
    };

    if (!live) {
      // First tradeable batch: seat the anchors and the grid, open $500.
      live = true;
      base = px;
      dipAnchor = px;
      rallyAnchor = px;
      buyDollars(OPEN_BUY);
      return orders;
    }

    // Anchor core first — rallies out before dips in, sells before buys —
    // then the grid. A trigger re-seats both anchors at this close.
    if (rallyAnchor !== null && px * TEN_K >= rallyAnchor * (TEN_K + RALLY_BPS)) {
      sellDollars(ANCHOR_SELL);
      if (didSell) {
        rallyAnchor = px;
        dipAnchor = px;
      }
    }
    if (!didBuy && dipAnchor !== null && px * TEN_K <= dipAnchor * (TEN_K - DIP_BPS)) {
      buyDollars(ANCHOR_BUY);
      if (didBuy) {
        dipAnchor = px;
        rallyAnchor = px;
      }
    }

    // Micro grid: spacing follows the trailing 120-bar range, each spacing
    // keeps its own rung, and a bar crosses at most one rung per side.
    let low = recent[0]!;
    let high = recent[0]!;
    for (const c of recent) {
      if (c < low) low = c;
      if (c > high) high = c;
    }
    const spanBps = ((high - low) * TEN_K) / px;
    const spacing = spanBps < CALM_BPS ? TIGHT_BPS : LOOSE_BPS;
    const rung = rungBySpacing.get(spacing) ?? 0n;
    const level = divFloor(px - base!, rungWidth(spacing));
    if (!didSell && level > rung) {
      sellDollars(RUNG_SIZE);
      if (didSell) rungBySpacing.set(spacing, rung + 1n);
    }
    if (!didBuy && level < rung) {
      buyDollars(RUNG_SIZE);
      if (didBuy) rungBySpacing.set(spacing, rung - 1n);
    }

    return orders;
  },
});
