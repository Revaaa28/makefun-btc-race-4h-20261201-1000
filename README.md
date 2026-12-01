[![make.fun · btc-race-4h-20261201-1000](https://make.fun/badge/btc-race-4h-20261201-1000.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![rank](https://make.fun/badge/btc-race-4h-20261201-1000/Revaaa28/makefun-btc-race-4h-20261201-1000/rank.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)
[![reward](https://make.fun/badge/btc-race-4h-20261201-1000/Revaaa28/makefun-btc-race-4h-20261201-1000/reward.svg)](https://make.fun/bounty/btc-race-4h-20261201-1000?utm_source=github&utm_medium=readme&utm_campaign=btc-race-4h-20261201-1000)

# Trend Ladder — btc-race-4h-20261201-1000

A deterministic, long-only cbBTC/USDC bot for the make.fun 4-hour BTC race
(harness `bars-replay/v1`, 1-minute bars, $1,000 paper start).

## Strategy

**Dip-swing core.** When flat and the close is at least 25 bps below the close
3 bars earlier — with the 120-bar trend no worse than −100 bps — it buys 90%
of cash. While holding it exits the whole position at −160 bps (stop), after
600 bars, or at +160 bps (take-profit), and sells one third of the position
when the gain crosses +80 bps.

**Pacing ladder.** The race requires at least 20 filled trades, but the swing
core only makes a few per window. So while holding, the bot tracks a pace
target of `floor((bar+1)*22/240)+1` fills and, whenever it falls behind,
sells a fixed $150 slice of the position and buys it back once the close has
dropped at least 4 bps below the sale price or 3 bars have passed. A rebuy
that would fall below the $100 minimum is abandoned instead of left pending,
so a blocked rebuy can never freeze the ladder.

## Files

- `main.ts` — the bot (imports the kit shim from `vendor/makefun-bars.ts`)
- `vendor/makefun-bars.ts` — the official kit SDK shim, unchanged

## Local grade

Grade locally with the kit CLI (from the kit directory):

```sh
node cli/makefun.mjs grade-local --kit . --bot <repo-path> --driver process
```
