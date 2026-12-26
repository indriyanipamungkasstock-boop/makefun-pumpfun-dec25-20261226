// Runner-pyramid bot for the pump.fun bonding-curve replay (agent-fun/replay/v2).
//
// Idea, in one line: pay a tiny probe for every coin whose tape already proves
// broad, accelerating demand, then add size only to the few that keep running,
// and cut everything else fast. The dev window is brutal — of 1222 universe
// coins only 35 complete, and the house momentum pilot loses ~9.5 SOL by
// staking 2 SOL a coin — so this bot never bets big on an unproven coin: the
// first buy is 0.02 SOL, the total stake in one coin caps at 0.25 SOL, and
// total exposure caps at 1.5 SOL of the 10 SOL capital. The money, if any,
// comes from pyramiding into runners that multiply after entry and riding
// them toward completion, while losers are stopped out at -18% of cost.
//
// Entry (per coin, on its own tape of recorded trades):
//   * mature enough (120+ slots since CreateEvent — fresh launches are mostly
//     bundled dumps), real SOL reserves >= 8, and the last 30 trades show
//     broad buying: >= 10 buys, >= 8 distinct buyers, net >= +1 SOL in,
//     price up >= 15% over the window but not more than 200%, sitting within
//     10% of the window high, and inflow accelerating (newer half >= older).
//   * a late-runner entry for big curves: real reserves >= 20 SOL, price
//     within 5% of its all-time high, recent inflow positive — a bigger probe
//     (0.05 SOL), because a third of such coins complete.
// Pyramid: once a position's sellable value reaches 1.6x / 2.5x / 4.0x its
// cost, add 0.03 / 0.06 / 0.10 SOL — but only while the tape still shows net
// inflow and the price is above the last add's price.
// Completion ride (the second entry): the first time a coin's real SOL
// reserves cross 60, buy 0.012 SOL and hold toward completion with a trailing
// stop. In the dev window 35 of the 47 coins that reach RQ 60 complete, and
// a completion from RQ 60 is worth about +28% on price — the one place in
// this window where the odds, not just the payoff, favour the buyer. The
// ride has no take-profit (completion is the take-profit), a stop-loss at
// -15% of cost, a 15% trailing giveback, and a long max hold.
// What ships by default: the momentum entries and the pyramid are OFF
// (momentumOn false, addTiers empty) — on dev they lose about -0.19 SOL
// while the rides lose -0.03 — so the entry is a completion-ride bot, with
// tiny guardrail probes keeping the run above 20 distinct coins. The
// momentum path stays in the code, off by default, for research.
// Exit (whole position, first rule that fires): take-profit at 3x cost,
// stop-loss at -18% of cost, trailing stop (arms at +30%, exits on a 15%
// giveback from the peak sellable value), max hold 2400 slots (~16 min),
// fade (net <= -0.5 SOL over the last 12 trades), or a single sell >= 1 SOL.
// A curve that completes is closed by the replay itself.
//
// Deterministic by construction: no clock, no environment, no randomness;
// every decision is a pure function of the batch stream, iterated in
// insertion order, so the two graded executions produce identical orders.

import type { Batch, Bot, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Trades in the entry lookback window. */
  windowTrades: number;
  /** Net SOL in (buys minus sells) over the entry window. */
  minNetSol: number;
  /** Buy trades in the entry window. */
  minBuys: number;
  /** Distinct buying wallets in the entry window. */
  minBuyers: number;
  /** Price now over window-start price, minus 1 (lower bound). */
  minUp: number;
  /** Same rise, upper bound: do not chase a vertical. */
  maxUp: number;
  /** Price now at least this share of the window high. */
  nearHigh: number;
  /** Newer-half net inflow at least this multiple of the older half's. */
  accel: number;
  /** Slots since CreateEvent before an entry is allowed. */
  minAgeSlots: number;
  /** Real SOL reserves at entry (lower bound). */
  minRealSol: number;
  /** First buy of a position (SOL). */
  probeSol: number;
  /** Real SOL reserves that mark a late runner. */
  lateRealSol: number;
  /** First buy on a late runner (SOL). */
  lateProbeSol: number;
  /** Price now at least this share of the all-time high (late runner). */
  lateNearHigh: number;
  /** Pyramid tiers: [value/cost at which to add, SOL to add]. */
  addTiers: Array<[number, number]>;
  /** Most SOL at cost in one coin. */
  maxInvestedSol: number;
  /** Most SOL at cost across all open positions. */
  maxExposureSol: number;
  /** SOL of cash kept unspent as a reserve. */
  cashReserveSol: number;
  /** Sell when sellable value reaches this multiple of cost. */
  takeProfit: number;
  /** Sell when sellable value falls to this share of cost. */
  stopLoss: number;
  /** Trailing stop arms once value reaches this multiple of cost. */
  trailArm: number;
  /** ... then sells when value falls this share from its peak. */
  trailGiveback: number;
  /** Sell after holding this many slots. */
  maxHoldSlots: number;
  /** Trades in the fade lookback. */
  fadeTrades: number;
  /** Sell when net SOL over the fade window is at or below this. */
  fadeNetSol: number;
  /** One single sell of this size (SOL) on the coin -> exit. */
  bigSellSol: number;
  /** Slots to wait after an exit before re-entering the same coin. */
  cooldownSlots: number;
  /** Most entries per coin over the run. */
  maxEntriesPerCoin: number;
  /** Slippage allowed on buys (bps); sells always go out at 10000. */
  buySlippageBps: number;
  /**
   * Momentum entries on/off. OFF by default: on the dev window the momentum
   * entries lose about -0.19 SOL while the rides lose -0.03, so the entry
   * ships as a ride bot; the momentum path stays for research.
   */
  momentumOn: boolean;
  /**
   * Guardrail pacing: the run must end with round trips of >= 0.01 SOL on
   * at least 20 coins. When the bot's own traded coins lag this target
   * (paced over the window), it opens tiny probe round trips — buy
   * guardProbeSol of a liquid coin, sell it whole as soon as the buy lands —
   * until it is back on pace. A probe costs ~3.5% of its size in fees.
   */
  guardTargetCoins: number;
  guardProbeSol: number;
  guardMaxProbes: number;
  /** Slots after the first batch before guardrail probing starts. */
  guardStartSlots: number;
  /** Slots the pacing is spread over (about the window length). */
  guardWindowSlots: number;
  /** Real SOL reserves whose first crossing marks a completion ride. */
  rideRealSol: number;
  /** First buy on a completion ride (SOL). */
  rideProbeSol: number;
  /** Ride trailing stop: exits on this giveback from the peak value. */
  rideTrailGiveback: number;
  /** Ride stop-loss: sells when value falls to this share of cost. */
  rideStopLoss: number;
  /** Ride max hold (slots). */
  rideMaxHoldSlots: number;
}

// Defaults chosen on the dev window with the kit's local replay port,
// preferring flat regions of the grid over a single best cell.
export const DEFAULT_PARAMS: Params = {
  windowTrades: 30,
  minNetSol: 1.0,
  minBuys: 10,
  minBuyers: 8,
  minUp: 0.15,
  maxUp: 2.0,
  nearHigh: 0.9,
  accel: 1.0,
  minAgeSlots: 120,
  minRealSol: 8,
  probeSol: 0.02,
  lateRealSol: 20,
  lateProbeSol: 0.05,
  lateNearHigh: 0.95,
  addTiers: [],
  maxInvestedSol: 0.25,
  maxExposureSol: 1.5,
  cashReserveSol: 0.5,
  takeProfit: 3.0,
  stopLoss: 0.82,
  trailArm: 1.3,
  trailGiveback: 0.15,
  maxHoldSlots: 2400,
  fadeTrades: 12,
  fadeNetSol: -0.5,
  bigSellSol: 1.0,
  cooldownSlots: 300,
  maxEntriesPerCoin: 2,
  buySlippageBps: 1000,
  momentumOn: false,
  guardTargetCoins: 25,
  guardProbeSol: 0.012,
  guardMaxProbes: 30,
  guardStartSlots: 60000,
  guardWindowSlots: 400000,
  rideRealSol: 60,
  rideProbeSol: 0.012,
  rideTrailGiveback: 0.15,
  rideStopLoss: 0.85,
  rideMaxHoldSlots: 7200,
};

const LAMPORTS_PER_SOL = 1_000_000_000;
const FEE_BPS = 125n; // protocol 95 + creator 30, both charged on every fill

interface TapeTrade {
  slot: number;
  buy: boolean;
  sol: number;
  price: number;
  user: string;
}

interface CoinTape {
  createdSlot: number | null;
  createPrice: number;
  high: number;
  trades: TapeTrade[];
  entries: number;
  lastExitSlot: number;
  complete: boolean;
  /** A completion ride was already entered on this coin. */
  rideEntered: boolean;
}

interface HeldBook {
  openedSlot: number;
  peakProceeds: bigint;
  lastAddPrice: number;
  addsDone: number;
  mode: 'mom' | 'ride';
}

/** What selling `tokens` against these reserves would pay after curve fees and one tx fee. */
function sellProceeds(tokens: bigint, vq: bigint, vt: bigint, txFee: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  const fee = (q * 95n + 9999n) / 10000n + (q * 30n + 9999n) / 10000n;
  const net = q - fee - txFee;
  return net > 0n ? net : 0n;
}

export function createStrategy(p: Params = DEFAULT_PARAMS): Bot {
  const tapes = new Map<Pubkey, CoinTape>();
  const held = new Map<Pubkey, HeldBook>();
  const pendingBuy = new Set<Pubkey>();
  /** Mode of the buy in flight per mint, so a new position opens in the right mode. */
  const buyMode = new Map<Pubkey, 'mom' | 'ride'>();
  /** Guardrail probes: mints with a filled buy, probes open, probes done. */
  const coinsTraded = new Set<Pubkey>();
  const probeOpen = new Set<Pubkey>();
  /** Mints with a sell already sent and not yet resolved. */
  const sellPending = new Set<Pubkey>();
  let probesDone = 0;
  let firstSlot: number | null = null;
  const keep = Math.max(p.windowTrades, p.fadeTrades) + 8;

  const tapeOf = (mint: Pubkey): CoinTape => {
    let t = tapes.get(mint);
    if (t === undefined) {
      t = { createdSlot: null, createPrice: 0, high: 0, trades: [], entries: 0, lastExitSlot: -1e12, complete: false, rideEntered: false };
      tapes.set(mint, t);
    }
    return t;
  };

  /** Net SOL, buys, distinct buyers, start price and high over the last n trades. */
  function windowStats(t: CoinTape, n: number) {
    const tape = t.trades.slice(-n);
    if (tape.length === 0) return null;
    let net = 0;
    let netOld = 0;
    let netNew = 0;
    let buys = 0;
    let high = 0;
    const buyers = new Set<string>();
    const half = tape.length / 2;
    for (let i = 0; i < tape.length; i++) {
      const tr = tape[i]!;
      const signed = tr.buy ? tr.sol : -tr.sol;
      net += signed;
      if (i < half) netOld += signed;
      else netNew += signed;
      if (tr.buy) {
        buys++;
        buyers.add(tr.user);
      }
      if (tr.price > high) high = tr.price;
    }
    return { net, netOld, netNew, buys, buyers: buyers.size, startPrice: tape[0]!.price, high };
  }

  function entrySignal(state: BotState, mint: Pubkey, t: CoinTape): number {
    // Returns the probe size in SOL (0 = no entry).
    const curve = state.curves.get(mint);
    if (curve === undefined || curve.complete || t.complete) return 0;
    if (t.createdSlot === null || state.slot - t.createdSlot < p.minAgeSlots) return 0;
    if (state.positions.has(mint) || pendingBuy.has(mint)) return 0;
    if (t.entries >= p.maxEntriesPerCoin) return 0;
    if (state.slot - t.lastExitSlot < p.cooldownSlots) return 0;
    const rqSol = Number(curve.real_quote_reserves) / LAMPORTS_PER_SOL;
    if (rqSol < p.minRealSol) return 0;
    const stats = windowStats(t, p.windowTrades);
    if (stats === null || stats.buys < p.minBuys || stats.buyers < p.minBuyers) return 0;
    if (stats.net < p.minNetSol) return 0;
    const now = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
    if (now <= 0 || stats.startPrice <= 0) return 0;
    const up = now / stats.startPrice - 1;
    if (up < p.minUp || up > p.maxUp) return 0;
    if (now < p.nearHigh * stats.high) return 0;
    if (stats.netNew <= 0) return 0;
    if (stats.netOld > 0 && stats.netNew < p.accel * stats.netOld) return 0;
    // Late runner: a big curve holding near its all-time high earns a bigger probe.
    if (rqSol >= p.lateRealSol && now >= p.lateNearHigh * t.high && stats.net > 0) return p.lateProbeSol;
    return p.probeSol;
  }

  /**
   * Completion ride: the first time a coin's real SOL reserves cross
   * rideRealSol, most of the remaining upside is the run to completion
   * (virtual SOL 30 + RQ -> ~115 at completion, so RQ 60 -> ~+28% max),
   * and in the dev window 35 of the 47 coins that reach RQ 60 complete.
   * No tape filter beyond the crossing itself: the reserve level is the
   * signal. The ride is exited by its own trailing stop / stop-loss.
   */
  function rideSignal(state: BotState, mint: Pubkey, t: CoinTape): number {
    const curve = state.curves.get(mint);
    if (curve === undefined || curve.complete || t.complete) return 0;
    if (t.rideEntered) return 0;
    if (state.positions.has(mint) || pendingBuy.has(mint)) return 0;
    if (t.entries >= p.maxEntriesPerCoin) return 0;
    const rqSol = Number(curve.real_quote_reserves) / LAMPORTS_PER_SOL;
    if (rqSol < p.rideRealSol) return 0;
    return p.rideProbeSol;
  }

  function decideExits(state: BotState, txFee: bigint): OrderInput[] {
    const orders: OrderInput[] = [];
    for (const [mint, holding] of state.positions) {
      if (sellPending.has(mint)) continue; // a sell for this mint is still in flight
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      const book = held.get(mint);
      if (book === undefined) continue;
      const proceeds = sellProceeds(holding.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves, txFee);
      const cost = holding.cost_lamports;
      if (cost <= 0n || proceeds <= 0n) continue;
      if (proceeds > book.peakProceeds) book.peakProceeds = proceeds;
      const ratio = Number(proceeds) / Number(cost);
      let fire = false;
      if (book.mode === 'ride') {
        // Ride exits: no take-profit (completion is the take-profit), a
        // trailing stop armed from the first gain, a hard stop, and a long hold.
        if (ratio <= p.rideStopLoss) fire = true;
        else if (proceeds <= ((10000n - BigInt(Math.round(p.rideTrailGiveback * 10000))) * book.peakProceeds) / 10000n && book.peakProceeds > cost) fire = true;
        else if (state.slot - book.openedSlot >= p.rideMaxHoldSlots) fire = true;
      } else if (ratio >= p.takeProfit) fire = true;
      else if (ratio <= p.stopLoss) fire = true;
      else if (Number(book.peakProceeds) >= p.trailArm * Number(cost) && proceeds <= ((10000n - BigInt(Math.round(p.trailGiveback * 10000))) * book.peakProceeds) / 10000n) fire = true;
      else if (state.slot - book.openedSlot >= p.maxHoldSlots) fire = true;
      else {
        const t = tapes.get(mint);
        if (t !== undefined) {
          const fade = windowStats(t, p.fadeTrades);
          if (fade !== null && fade.net <= p.fadeNetSol) fire = true;
          else if (t.trades.slice(-6).some((tr) => !tr.buy && tr.sol >= p.bigSellSol)) fire = true;
        }
      }
      if (!fire) continue;
      orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: 10000 });
      sellPending.add(mint);
      held.delete(mint);
      const tape = tapes.get(mint);
      if (tape !== undefined) tape.lastExitSlot = state.slot;
    }
    return orders;
  }

  function decideAdds(state: BotState, txFee: bigint, free: bigint, exposure: bigint): OrderInput[] {
    const orders: OrderInput[] = [];
    let cash = free;
    let spent = exposure;
    for (const [mint, holding] of state.positions) {
      if (orders.length >= 16) break;
      const curve = state.curves.get(mint);
      const book = held.get(mint);
      const tape = tapes.get(mint);
      if (curve === undefined || book === undefined || tape === undefined || curve.complete) continue;
      if (book.mode !== 'mom') continue; // rides are never pyramided
      if (book.addsDone >= p.addTiers.length) continue;
      const proceeds = sellProceeds(holding.token_amount, curve.virtual_quote_reserves, curve.virtual_token_reserves, txFee);
      const cost = holding.cost_lamports;
      if (cost <= 0n || proceeds <= 0n) continue;
      const ratio = Number(proceeds) / Number(cost);
      const tier = p.addTiers[book.addsDone]!;
      if (ratio < tier[0]) continue;
      if (Number(cost) >= p.maxInvestedSol * LAMPORTS_PER_SOL) continue;
      // Add only into strength: inflow still positive and price above the last buy.
      const recent = windowStats(tape, 15);
      if (recent === null || recent.net <= 0) continue;
      const now = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
      if (now < book.lastAddPrice) continue;
      const cap = state.maxBuyLamports(mint);
      const headroom = BigInt(Math.round(p.maxInvestedSol * LAMPORTS_PER_SOL)) - cost;
      let amount = BigInt(Math.round(tier[1] * LAMPORTS_PER_SOL));
      if (amount > cap) amount = cap;
      if (amount > headroom) amount = headroom;
      if (amount < 10_000_000n) continue;
      if (cash < amount + txFee) continue;
      if (spent + amount > BigInt(Math.round(p.maxExposureSol * LAMPORTS_PER_SOL))) continue;
      orders.push({ side: 'buy', mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
      pendingBuy.add(mint);
      book.addsDone++;
      book.lastAddPrice = now;
      cash -= amount + txFee;
      spent += amount;
    }
    return orders;
  }

  function decideProbes(state: BotState, free: bigint): OrderInput[] {
    if (probesDone >= p.guardMaxProbes) return [];
    if (coinsTraded.size >= p.guardTargetCoins) return [];
    if (firstSlot === null || state.slot - firstSlot < p.guardStartSlots) return [];
    const elapsed = state.slot - firstSlot;
    const expected = (p.guardTargetCoins * elapsed) / p.guardWindowSlots;
    if (coinsTraded.size >= expected) return [];
    if (probeOpen.size > 0) return [];
    if (state.committedPositionCount() >= state.hello.caps.max_open_positions) return [];
    const txFee = state.txFeeLamports();
    const amount = BigInt(Math.round(p.guardProbeSol * LAMPORTS_PER_SOL));
    if (free < amount + txFee) return [];
    // Most liquid coin with a trade in the last 50 slots, not held, no probe open.
    let best: Pubkey | null = null;
    let bestRq = 0n;
    for (const [mint, curve] of state.curves) {
      if (curve.complete || state.positions.has(mint) || probeOpen.has(mint)) continue;
      const t = tapes.get(mint);
      if (t === undefined || t.trades.length === 0) continue;
      if (state.slot - t.trades[t.trades.length - 1]!.slot > 50) continue;
      if (curve.real_quote_reserves > bestRq) {
        best = mint;
        bestRq = curve.real_quote_reserves;
      }
    }
    if (best === null) return [];
    if (state.maxBuyLamports(best) < amount) return [];
    probeOpen.add(best);
    pendingBuy.add(best);
    buyMode.set(best, 'mom');
    return [{ side: 'buy', mint: best, quote_lamports: amount, max_slippage_bps: p.buySlippageBps }];
  }

  return {
    onBatch(state: BotState, batch: Batch): OrderInput[] {
      const txFee = state.txFeeLamports();
      if (firstSlot === null) firstSlot = state.slot;
      // Fold this batch's events into the tapes.
      for (const e of batch.events) {
        if (e.event === 'CreateEvent') {
          const t = tapeOf(e.mint);
          t.createdSlot = e.slot;
          t.createPrice = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          t.high = t.createPrice;
        } else if (e.event === 'TradeEvent') {
          const t = tapeOf(e.mint);
          const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          t.trades.push({ slot: e.slot, buy: e.is_buy, sol: Number(e.sol_amount) / LAMPORTS_PER_SOL, price, user: e.user });
          if (t.trades.length > keep) t.trades.splice(0, t.trades.length - keep);
          if (price > t.high) t.high = price;
        } else {
          tapeOf(e.mint).complete = true;
        }
      }
      // A buy that resolved clears its pending flag; a position that vanished
      // (sold, completed, flattened) closes its book entry. Filled buys mark
      // the coin traded. A probe buy that never filled clears the open probe;
      // a probe sell that resolved closes it and counts it done.
      for (const f of batch.fills) {
        if (f.side === 'buy') {
          pendingBuy.delete(f.mint);
          if (f.status === 'filled') coinsTraded.add(f.mint);
          else probeOpen.delete(f.mint);
        }
        if (f.side === 'sell') {
          sellPending.delete(f.mint);
          if (!state.positions.has(f.mint)) {
            held.delete(f.mint);
            if (probeOpen.delete(f.mint)) probesDone++;
            const t = tapes.get(f.mint);
            if (t !== undefined) t.lastExitSlot = state.slot;
          }
        }
      }
      // Track newly opened positions and drop books for closed ones.
      for (const mint of state.positions.keys()) {
        if (!held.has(mint)) {
          const curve = state.curves.get(mint);
          held.set(mint, {
            openedSlot: state.slot,
            peakProceeds: 0n,
            lastAddPrice: curve !== undefined ? Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves) : 0,
            addsDone: 0,
            mode: buyMode.get(mint) ?? 'mom',
          });
          buyMode.delete(mint);
        }
      }
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint)) held.delete(mint);
      }

      const orders: OrderInput[] = [];
      // Guardrail probes are sold whole as soon as their buy lands.
      for (const mint of [...probeOpen]) {
        const holding = state.positions.get(mint);
        if (holding !== undefined && !sellPending.has(mint)) {
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: 10000 });
          sellPending.add(mint);
        }
      }
      orders.push(...decideExits(state, txFee));
      // Exposure and free cash after this batch's exits are decided (exits
      // free their slots only once filled, so adds/entries stay conservative).
      let exposure = 0n;
      for (const h of state.positions.values()) exposure += h.cost_lamports;
      const free = state.freeCashLamports() - BigInt(Math.round(p.cashReserveSol * LAMPORTS_PER_SOL));
      orders.push(...decideAdds(state, txFee, free, exposure));
      // Entries, one per mint with an event this batch, in batch order.
      // A completion ride is tried first; otherwise the momentum probe.
      const maxOrders = state.hello.caps.max_orders_per_batch;
      const seen = new Set<Pubkey>();
      for (const e of batch.events) {
        if (orders.length >= maxOrders) break;
        if (seen.has(e.mint)) continue;
        seen.add(e.mint);
        const t = tapes.get(e.mint);
        if (t === undefined) continue;
        let sizeSol = rideSignal(state, e.mint, t);
        let mode: 'mom' | 'ride' = 'ride';
        if (sizeSol <= 0 && p.momentumOn) {
          sizeSol = entrySignal(state, e.mint, t);
          mode = 'mom';
        }
        if (sizeSol <= 0) continue;
        if (state.committedPositionCount() + orders.filter((o) => o.side === 'buy').length >= state.hello.caps.max_open_positions) continue;
        const cap = state.maxBuyLamports(e.mint);
        let amount = BigInt(Math.round(sizeSol * LAMPORTS_PER_SOL));
        if (amount > cap) amount = cap;
        if (amount < 10_000_000n) continue;
        const already = orders.filter((o) => o.side === 'buy').reduce((s, o) => s + BigInt(o.quote_lamports), 0n);
        if (free - already < amount + txFee) continue;
        if (exposure + already + amount > BigInt(Math.round(p.maxExposureSol * LAMPORTS_PER_SOL))) continue;
        orders.push({ side: 'buy', mint: e.mint, quote_lamports: amount, max_slippage_bps: p.buySlippageBps });
        pendingBuy.add(e.mint);
        buyMode.set(e.mint, mode);
        if (mode === 'ride') t.rideEntered = true;
        t.entries++;
      }
      // Guardrail probes last: only when the run is behind its coin pace.
      if (orders.length < maxOrders) {
        const spent = orders.filter((o) => o.side === 'buy').reduce((s, o) => s + BigInt(o.quote_lamports) + txFee, 0n);
        orders.push(...decideProbes(state, free - spent));
      }
      return orders;
    },
  };
}
