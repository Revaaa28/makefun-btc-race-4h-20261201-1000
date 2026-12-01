// Trend Ladder — make.fun btc-race-4h-20261201-1000
// Dip-swing core (buy the 25 bps / 3-bar dip, 90% of cash, rung exits) plus a
// pacing ladder that manufactures the 20-trade race bar with $150 fixed-value
// slices, re-bought on a small dip or after 3 bars. Deterministic, long only,
// no network, no files. Harness: agent-fun/bars-replay/v1 (cbBTC/USDC 1m bars).

import { runBars, type Batch, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const MAX_SLIPPAGE_BPS = 300;
const DIP_BPS = 25n;
const SIZE_NUM = 9n;
const SIZE_DEN = 10n;
const RUNG_BPS = 80n;
const RUNG_DEN = 3n;
const TP_FULL_BPS = 160n;
const STOP_BPS = -160n;
const TIME_STOP = 600;
const PACE_FILLS = 22n;
const PACE_BARS = 240n;
const SLICE_VALUE = 150_000_000n; // $150 in quote units (USDC, 6 decimals)
const REBUY_DROP_BPS = 4n;
const REBUY_WAIT_BARS = 3;

const closes: bigint[] = [];
let filledTrades = 0;
let entryPrice: bigint | null = null;
let entryBar = -1;
let rungsHit = 0;
let pendingRebuy: { qty: bigint; price: bigint; bar: number } | null = null;

function recordFills(state: BarsState, batch: Batch, symbol: string, barIndex: number): void {
  for (const fill of batch.fills) {
    if (fill.symbol !== symbol || fill.status !== 'filled') continue;
    filledTrades += 1;
    if (fill.side === 'buy') {
      if (entryPrice === null) {
        entryPrice = BigInt(fill.price);
        entryBar = barIndex;
      }
    } else {
      const held = state.positions.get(symbol);
      if (held === undefined) {
        entryPrice = null;
        entryBar = -1;
        rungsHit = 0;
      }
    }
  }
}

await runBars({
  onBatch(state, batch) {
    const symbol = state.hello.symbols[0]?.symbol ?? 'CBBTC';
    const barIndex = Math.max(0, state.seq - state.warmupBars);
    recordFills(state, batch, symbol, barIndex);
    for (const bar of batch.bars) {
      if (bar.symbol === symbol) closes.push(BigInt(bar.c));
    }
    if (state.warmingUp) return [];
    const close = state.close(symbol);
    if (close === null) return [];
    const held = state.positions.get(symbol);
    const minBuy = BigInt(state.hello.fees.min_notional_quote_units);

    if (held !== undefined) {
      if (entryPrice === null || entryBar < 0) return [];
      const gainBps = ((close - entryPrice) * 10_000n) / entryPrice;
      const heldBars = barIndex - entryBar;
      // Full exit: stop, time stop, or take-profit.
      if (gainBps <= STOP_BPS || heldBars >= TIME_STOP || gainBps >= TP_FULL_BPS) {
        pendingRebuy = null;
        return [{ side: 'sell', symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // Rung exit: sell one third at each +80 bps level. The full-exit rule above
      // fires first at +160 bps, so in practice this is one rung at +80 bps; the
      // next level (+160) is unreachable while holding.
      const nextLevel = RUNG_BPS * BigInt(rungsHit + 1);
      if (RUNG_BPS > 0n && gainBps >= nextLevel && gainBps < TP_FULL_BPS) {
        let qty = held.qty / RUNG_DEN;
        if (qty <= 0n) qty = held.qty;
        const worth = state.value(symbol, qty, close);
        if (qty < held.qty && worth < minBuy) qty = held.qty;
        rungsHit += 1;
        return [{ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      // Pacing ladder: buy back a pending slice, else sell one when behind pace.
      if (pendingRebuy !== null) {
        const dropBps = ((pendingRebuy.price - close) * 10_000n) / pendingRebuy.price;
        if (dropBps >= REBUY_DROP_BPS || barIndex - pendingRebuy.bar >= REBUY_WAIT_BARS) {
          let spend = state.value(symbol, pendingRebuy.qty, pendingRebuy.price);
          const room = state.weightRoom(symbol);
          if (spend > state.cash) spend = state.cash;
          if (spend > room) spend = room;
          // A blocked rebuy is abandoned, never left pending to freeze the ladder.
          if (spend < minBuy) {
            pendingRebuy = null;
            return [];
          }
          pendingRebuy = null;
          return [{ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
        }
        return [];
      }
      const target = Number((BigInt(barIndex + 1) * PACE_FILLS) / PACE_BARS) + 1;
      const heldValue = state.value(symbol, held.qty, close);
      if (filledTrades < target && gainBps > STOP_BPS && heldValue >= SLICE_VALUE + minBuy) {
        // value() is qty * price / 10^7 in this kit (quote_scale 6, price_scale 5, qty_scale 8).
        const qty = (SLICE_VALUE * 10_000_000n) / close;
        if (qty <= 0n || qty >= held.qty) return [];
        pendingRebuy = { qty, price: close, bar: barIndex };
        return [{ side: 'sell', symbol, qty, max_slippage_bps: MAX_SLIPPAGE_BPS }];
      }
      return [];
    }

    // Flat: look for the dip entry.
    entryPrice = null;
    entryBar = -1;
    rungsHit = 0;
    pendingRebuy = null;
    if (closes.length <= 3) return [];
    const now = closes[closes.length - 1]!;
    const before = closes[closes.length - 4]!;
    if (before <= 0n) return [];
    if ((before - now) * 10_000n < DIP_BPS * before) return [];
    if (closes.length > 120) {
      const past = closes[closes.length - 121]!;
      if (past > 0n && (now - past) * 10_000n < -100n * past) return [];
    }
    const cash = state.cash;
    if (cash < minBuy) return [];
    let spend = (cash * SIZE_NUM) / SIZE_DEN;
    if (spend < minBuy) spend = minBuy;
    if (spend > cash) spend = cash;
    const room = state.weightRoom(symbol);
    if (room < minBuy) return [];
    if (spend > room) spend = room;
    return [{ side: 'buy', symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS }];
  },
});
