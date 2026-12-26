# Pump.fun 6H Paper Sprint bot — completion rides

[![make.fun](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![rank](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/indriyanipamungkasstock-boop/makefun-pumpfun-dec25-20261226/rank.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)
[![reward](https://make.fun/badge/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899/indriyanipamungkasstock-boop/makefun-pumpfun-dec25-20261226/reward.svg)](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899)

Entry for [Pump.fun 6H Paper Sprint (Dec 25): Free Entry, Top 10 Paid](https://make.fun/bounty/u-anhtan7d123-pump-fun-6h-paper-sprint-dec-25-192eb899) — a paper-trading bot for pump.fun bonding curves, scored by Net PnL on the house replay.

## Strategy

The dev window is brutal: of 1222 universe coins only 35 complete, and
buying momentum broadly loses money to fees and dumps. So this bot bets
small and only where the odds favour it:

- **Completion ride (the entry):** the first time a coin's real SOL
  reserves cross 60, buy 0.012 SOL and hold toward completion with a 15%
  trailing stop, a -15% stop-loss and a long max hold. In the dev window 35
  of the 47 coins that reach RQ 60 complete, and a completion from RQ 60 is
  worth about +28% on price. No take-profit — completion is the take-profit.
- **Guardrail probes:** tiny 0.012 SOL round trips on the most liquid
  recently-active coins, only when the run is behind pace for the 20-coin
  minimum bar (target 25 coins).
- **Momentum entries and pyramiding** are implemented in `strategy.ts` but
  OFF by default — on the dev window they lose about -0.19 SOL while the
  rides lose -0.03.

Everything is deterministic: no clock, no environment, no randomness, so
the two graded executions produce identical orders.

## Local result (dev window, kit replay port, mean of 4 fail-key draws)

- Net PnL: **-0.042 SOL** (28 coins, 38 round trips, max drawdown 0.5%)
- The best single round trip is +0.007 SOL, so the score does not lean on
  one lucky coin.

## Files

- `main.ts` — entrypoint (`node main.ts`, Node 22+)
- `strategy.ts` — the strategy
- `vendor/makefun-bot.ts` — the kit's replay-v2 shim, vendored byte for byte
- `LICENSE` — MIT
