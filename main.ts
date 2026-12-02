// btc-scalp-race-20261201: a 1-minute cbBTC scalper for make.fun's
// btc-race-24h-20261201-1800 ("Race a BTC trading bot live for 24 hours").
//
// Strategy, all in integer (bigint) arithmetic on the raw bar prices, so two
// runs on the same bars give the same orders byte for byte:
//
//   - Start 50% invested: buy $500 of CBBTC on the first tradeable batch.
//   - Core mean-reversion on two ratcheting anchors, both seeded at the first
//     tradeable close: dip-buy $200 when the close falls 25 bps below the buy
//     anchor (the anchor then ratchets down to that close, and resets to the
//     close after a core sell); rally-sell $200 worth when the close rises
//     80 bps above the sell anchor (the anchor then ratchets up to that close,
//     and resets to the close after a core buy).
//   - Micro grid on absolute levels struck from the first tradeable close:
//     $100 slices, at most one grid buy and one grid sell per bar. The grid
//     spacing is 15 bps while the 120-bar close range is under 60 bps and
//     40 bps otherwise; each spacing keeps its own rung (the level index the
//     close last sat on), and every rung the close crosses trades once: down
//     a rung buys $100, up a rung sells $100 worth. A multi-rung bar trades
//     one rung, and the next bars catch the rest up while the close stays
//     past them. Each round trip so captures one spacing of move.
//   - A sell is skipped unless the position is worth something; a buy unless
//     the cash covers it. Every order caps slippage at 100 bps. Nothing trades
//     during warm-up. A sell of $100/$200 worth sells the whole position when
//     it is worth less than that.
//
// All amounts are quote units (1 USDC = 1,000,000 units). Sells are sized by
// inverting state.value at the latest close.

import { runBars, type BarsState, type BuyInput, type SellInput } from './vendor/makefun-bars.ts';

const SYMBOL = 'CBBTC';
const BPS = 10_000n;
const MAX_SLIPPAGE_BPS = 100;
const INITIAL_BUY = 500_000_000n; // $500
const CORE_BUY = 200_000_000n; // $200
const CORE_SELL = 200_000_000n; // $200 worth
//   - A $300 core holding is never sold: grid and core sells stop at the
//     floor, so the bot keeps riding a trend instead of selling out early
//     and then sitting in cash while the price runs away (on the 24h dev
//     window the no-floor version banked its gains by hour 8 and then made
//     nothing for 15 hours; the floor roughly doubles dev PnL and also
//     improves the earlier 4h race's dev window).
const GRID_SLICE = 100_000_000n; // $100
const POSITION_FLOOR = 300_000_000n; // $300
const CORE_DIP_BPS = 25n;
const CORE_RALLY_BPS = 80n;
const RANGE_BARS = 120;
const CALM_RANGE_BPS = 60n;
const CALM_SPACING_BPS = 15n;
const WIDE_SPACING_BPS = 40n;

/** Quantity of the symbol worth `notional` quote units at `price`. */
function qtyFor(state: BarsState, price: bigint, notional: bigint): bigint {
  const s = state.symbols.get(SYMBOL)!;
  const quoteScale = BigInt(state.hello.capital.quote_scale);
  return (notional * 10n ** BigInt(s.qty_scale + s.price_scale)) / (price * 10n ** quoteScale);
}

let started = false;
let firstClose: bigint | null = null;
let buyAnchor: bigint | null = null;
let sellAnchor: bigint | null = null;
/** Grid rung per spacing (bps as key): the level index the close last sat on. */
const gridRung = new Map<bigint, bigint>();
const closes: bigint[] = [];

function gridStep(spacing: bigint): bigint {
  return (firstClose! * spacing) / BPS;
}

/** Floor division for bigints (BigInt / truncates toward zero). */
function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  return a % b === 0n || a >= 0n ? q : q - 1n;
}

await runBars({
  onBatch(state, batch) {
    const bar = batch.bars.find((b) => b.symbol === SYMBOL);
    if (bar === undefined) return [];
    const close = BigInt(bar.c);
    closes.push(close);
    if (closes.length > RANGE_BARS) closes.shift();
    if (state.warmingUp) {
      return [];
    }

    const held = state.positions.get(SYMBOL);
    const heldQty = held?.qty ?? 0n;
    const heldValue = state.value(SYMBOL, heldQty, close);
    let cash = state.cash;
    const orders: (BuyInput | SellInput)[] = [];
    let bought = false;
    let sold = false;

    const buyNotional = (n: bigint): void => {
      if (cash < n) return;
      orders.push({ side: 'buy', symbol: SYMBOL, notional_quote_units: n, max_slippage_bps: MAX_SLIPPAGE_BPS });
      cash -= n;
      bought = true;
    };
    const sellWorth = (n: bigint): void => {
      if (heldQty === 0n || heldValue === 0n) return;
      // Never sell the $300 core holding: keep riding the trend.
      if (heldValue <= POSITION_FLOOR + n) return;
      // Size 1% over the target: qtyFor truncates, and a sell worth a hair
      // under the $100 minimum is rejected (below_min_notional), so the
      // quantity must clear the minimum at the latest close. When the whole
      // position is worth no more than that, sell it all instead (selling
      // out is exempt from the minimum).
      const target = (n * 101n) / 100n;
      const qty = heldValue <= target ? heldQty : qtyFor(state, close, target);
      if (qty === 0n) return;
      orders.push({ side: 'sell', symbol: SYMBOL, qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
      sold = true;
    };

    if (!started) {
      // First tradeable batch: seed the anchors and the grid, buy $500.
      started = true;
      firstClose = close;
      buyAnchor = close;
      sellAnchor = close;
      buyNotional(INITIAL_BUY);
      return orders;
    }

    // --- core: rally-sell first, then dip-buy (sells before buys) ---
    if (sellAnchor !== null && close * BPS >= sellAnchor * (BPS + CORE_RALLY_BPS)) {
      sellWorth(CORE_SELL);
      if (sold) {
        sellAnchor = close;
        buyAnchor = close;
      }
    }
    if (!bought && buyAnchor !== null && close * BPS <= buyAnchor * (BPS - CORE_DIP_BPS)) {
      buyNotional(CORE_BUY);
      if (bought) {
        buyAnchor = close;
        sellAnchor = close;
      }
    }

    // --- micro grid: spacing from the 120-bar close range ---
    let lo = closes[0]!;
    let hi = closes[0]!;
    for (const c of closes) {
      if (c < lo) lo = c;
      if (c > hi) hi = c;
    }
    const rangeBps = ((hi - lo) * BPS) / close;
    const spacing = rangeBps < CALM_RANGE_BPS ? CALM_SPACING_BPS : WIDE_SPACING_BPS;
    const rung = gridRung.get(spacing) ?? 0n;
    const now = floorDiv(close - firstClose!, gridStep(spacing));
    // One rung crossed trades once: down a rung buys $100, up a rung sells
    // $100 worth. A multi-rung bar trades one rung; later bars catch up.
    if (!sold && now > rung) {
      sellWorth(GRID_SLICE);
      if (sold) gridRung.set(spacing, rung + 1n);
    }
    if (!bought && now < rung) {
      buyNotional(GRID_SLICE);
      if (bought) gridRung.set(spacing, rung - 1n);
    }

    return orders;
  },
});
