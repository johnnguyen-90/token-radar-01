// The token radar's model, version radar-2: one snapshot of the protocol universe in, one ranked
// board out. It replaces the starter's flat TVL multiple with a multiple calibrated from the
// snapshot itself, and it screens the early rows with the watchlist's own rule at every size.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// pre-token protocols below the floor that pass the same launch screen the watchlist was drawn with:
// a protocol is a launch still to come only when it records no token (no market cap, no CoinGecko id,
// no symbol) and is not a wrapped, staked or bridged product of a token that already trades, not an
// exchange's own entry, and not a versioned pool of another protocol. The snapshot's live-token
// protocols are kept apart and shown at the market's own values, never mixed into the ranked board.
//
// Implied value is calibrated, not asserted. The snapshot's own live-token protocols (a recorded
// market cap over a recorded TVL) say what the market pays per dollar of TVL:
//
//   ratio        = mcap_usd / tvl_usd for each live peer, winsorized to [0.02, 8]
//   G            = the median ratio over all peers (the global multiple)
//   M(category)  = the category's median ratio shrunk toward G in log space,
//                  M = exp((n x ln(median_c) + K x ln(G)) / (n + K)), K = 6,
//                  clamped to [0.04, 3]; a category with no peers takes G
//
// and each pre-token protocol is then scored from its own figures alone:
//
//   growthMult   = 1 + 0.45 x tanh(change_7d / 50)     (change_7d unreported: 1)
//   maturityMult = 0.78 + 0.37 x (1 - exp(-age_days / 540))
//   breadthMult  = 1 + 0.025 x min(chains - 1, 6)
//   implied      = round(tvl_usd x M x growthMult x maturityMult x breadthMult)
//
// with every multiplier rounded to 4 decimals before the product, so the dashboard recomputes the
// same number from the same figures. Age is the days since DefiLlama first listed the protocol; an
// unlisted age takes the median age of the snapshot's dated pre-token protocols. No protocol name
// is ever special-cased: the same functions score every row, and the calibration is recomputed
// from whatever snapshot the program is handed.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them and the calibration reports them. */
export interface ModelConstants {
  winsor_low: number;
  winsor_high: number;
  shrink_k: number;
  multiple_floor: number;
  multiple_cap: number;
  growth_weight: number;
  growth_scale: number;
  maturity_base: number;
  maturity_gain: number;
  maturity_tau: number;
  breadth_step: number;
  breadth_max_extra: number;
}

export const MODEL: ModelConstants = {
  winsor_low: 0.02,
  winsor_high: 8,
  shrink_k: 6,
  multiple_floor: 0.04,
  multiple_cap: 3,
  growth_weight: 0.45,
  growth_scale: 50,
  maturity_base: 0.78,
  maturity_gain: 0.37,
  maturity_tau: 540,
  breadth_step: 0.025,
  breadth_max_extra: 6,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 32;

/** One category's calibrated multiple: its live peers and what the market pays per TVL dollar. */
export interface CalibrationCategory {
  category: string;
  peers: number;
  multiple: number;
}

/** The calibration the model ran on this snapshot: the dashboard states it in full. */
export interface Calibration {
  global_multiple: number;
  peer_count: number;
  median_age_days: number;
  categories: CalibrationCategory[];
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    peer_count: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row: the board row's figures plus its farm plan, word for word. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  farm_steps: string[];
  category_multiple: number;
  peer_count: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the calibration and the constants. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  calibration: Calibration;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a non-empty list, computed on a sorted copy so callers keep their order. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories whose entries are products of another asset or an exchange's own book. */
const CONDUIT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** Names that begin with an exchange's name: the exchange's product, not an independent launch. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** A whole word that marks a wrapped or staked product of an asset that already trades. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * The launch screen, the watchlist's own rule applied at every size: a pre-token protocol is a
 * launch still to come only when it is not a conduit product, not an exchange entry, not a
 * versioned pool and carries no wrapped or staked marker in its name.
 */
export function passesLaunchScreen(p: SnapshotProtocol): boolean {
  if (p.category !== null && CONDUIT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** Whether a protocol is one the board may rank as an early row: pre-token and through the screen. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && passesLaunchScreen(p);
}

/**
 * The calibration: what the market pays per dollar of TVL, from the snapshot's own live-token
 * protocols. Ratios are winsorized, the global multiple is their median, and each category's
 * multiple is its own median shrunk toward the global one in log space, so a category with two
 * loud peers cannot shout down two hundred quiet ones.
 */
export function calibrate(snapshot: Snapshot, model: ModelConstants = MODEL): Calibration {
  const peers = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratios = peers.map((p) => clamp(p.mcap_usd! / p.tvl_usd, model.winsor_low, model.winsor_high));
  const global = ratios.length > 0 ? median(ratios) : 0.2;
  const byCategory = new Map<string, number[]>();
  peers.forEach((p, i) => {
    if (p.category === null) return;
    const list = byCategory.get(p.category) ?? [];
    list.push(ratios[i]!);
    byCategory.set(p.category, list);
  });
  const categories: CalibrationCategory[] = [...byCategory.entries()]
    .map(([category, list]) => {
      const med = median(list);
      const shrunk = Math.exp((list.length * Math.log(med) + model.shrink_k * Math.log(global)) / (list.length + model.shrink_k));
      return { category, peers: list.length, multiple: round4(clamp(shrunk, model.multiple_floor, model.multiple_cap)) };
    })
    .sort((a, b) => (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const datedAges = snapshot.protocols
    .filter((p) => isPreToken(p))
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  return {
    global_multiple: round4(global),
    peer_count: peers.length,
    median_age_days: datedAges.length > 0 ? Math.round(median(datedAges)) : 365,
    categories,
  };
}

/** A category's calibrated multiple and the peers behind it; the global multiple when it has none. */
function multipleFor(calibration: Calibration, category: string | null): { multiple: number; peers: number } {
  if (category !== null) {
    const row = calibration.categories.find((c) => c.category === category);
    if (row !== undefined) return { multiple: row.multiple, peers: row.peers };
  }
  return { multiple: calibration.global_multiple, peers: calibration.peer_count };
}

/** The scored parts of one protocol: its implied value and every multiplier that made it. */
export interface Scored {
  implied: number;
  multiple: number;
  peers: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
}

/** One protocol's implied value under the calibration, from its own figures alone. */
export function impliedValue(p: SnapshotProtocol, asOf: string, calibration: Calibration, model: ModelConstants = MODEL): Scored {
  const age = ageDays(asOf, p.listed_at);
  const { multiple, peers } = multipleFor(calibration, p.category);
  const growthPct = finite(p.change_7d, 0);
  const growthMult = round4(1 + model.growth_weight * Math.tanh(growthPct / model.growth_scale));
  const ageForModel = age ?? calibration.median_age_days;
  const maturityMult = round4(model.maturity_base + model.maturity_gain * (1 - Math.exp(-Math.max(ageForModel, 0) / model.maturity_tau)));
  const breadthMult = round4(1 + model.breadth_step * Math.min(Math.max(p.chains.length - 1, 0), model.breadth_max_extra));
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
  return { implied, multiple, peers, growthPct, growthMult, maturityMult, breadthMult, age };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many early rows. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, calibration: Calibration, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const onWatchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the screen would leave out (the house kept it,
  // so the board keeps it; coverage is never gambled on the screen's judgement).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every pre-token protocol below the floor that passes the launch screen. No cap:
  // the radar exists to find these early, and a cap would only hide the tail it found.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => ({ p, s: impliedValue(p, snapshot.as_of, calibration, model) }));
  scored.sort((a, b) => b.s.implied - a.s.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map(({ p, s }, i) => ({
    rank: i + 1,
    slug: p.slug,
    name: p.name,
    category: p.category,
    chains: p.chains,
    tvl_usd: p.tvl_usd,
    change_7d: p.change_7d,
    mcap_usd: p.mcap_usd,
    listed_at: p.listed_at,
    gecko_id: p.gecko_id,
    symbol: p.symbol,
    token_status: 'pre-token',
    watchlist: onWatchlist.has(p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      category_multiple: s.multiple,
      peer_count: s.peers,
      growth_pct: s.growthPct,
      growth_multiplier: s.growthMult,
      maturity_multiplier: s.maturityMult,
      breadth_multiplier: s.breadthMult,
      age_days: s.age,
    },
    farm_steps: farmSteps(p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The second chain a protocol names, when it has one. */
function secondChainOf(p: SnapshotProtocol): string | null {
  return p.chains.length > 1 ? p.chains[1]! : null;
}

/**
 * What one on-chain action costs in gas on a chain, in dollars: mainnet is dear, rollups and
 * Solana are cheap. A table of chain families, matched by name, with a plain default.
 */
function gasFor(chain: string): number {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return 12;
  if (c === 'solana') return 0.1;
  if (c === 'polygon') return 0.05;
  if (c === 'bnb chain' || c === 'bsc') return 0.5;
  if (c === 'avalanche') return 0.3;
  if (c === 'bitcoin') return 2;
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'mode', 'blast', 'fantom', 'sonic', 'gnosis', 'celo', 'moonbeam', 'aurora', 'metis', 'boba', 'taiko', 'starknet'].includes(c)) return 0.4;
  return 1.5;
}

/** A gas figure as the plans write it: cents under a dollar, whole dollars above ten. */
function gasText(gas: number): string {
  if (gas < 1) return `about $${gas.toFixed(2)}`;
  if (gas >= 10) return `about $${Math.round(gas)}`;
  return `about $${gas.toFixed(2).replace(/0$/, '')}`;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 500;
  if (p.tvl_usd >= 1_000_000_000) return 250;
  if (p.tvl_usd >= 250_000_000) return 150;
  if (p.tvl_usd >= 50_000_000) return 100;
  return 50;
}

/** How many weeks to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdWeeksFor(age: number | null): number {
  if (age === null) return 8;
  if (age < 180) return 10;
  if (age < 365) return 8;
  return 6;
}

/** The category's two moves, in the words a farmer can follow: the main action, then the second one. */
function actionsFor(p: SnapshotProtocol, capital: number, chain: string): [string, string] {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('uncollateralized')) {
    return [
      `Supply $${capital} of USDC to ${name} on ${chain} and leave the deposit open.`,
      `Borrow about $${Math.round(capital / 3)} of USDC against the deposit, supply it back once, then repay within the same week so both sides of the market register.`,
    ];
  }
  if (c.includes('cdp')) {
    return [
      `Deposit $${capital} of collateral into a ${name} vault on ${chain} and mint its stablecoin against it, keeping the collateral ratio above 200%.`,
      `Supply the minted stablecoin to a lending market inside ${name}'s own app and leave it earning for the hold.`,
    ];
  }
  if (c.includes('dex')) {
    return [
      `Provide $${capital} of liquidity to ${name}'s highest-volume pool on ${chain}, split evenly between the pool's two assets.`,
      `Route two swaps a week through ${name} itself rather than an aggregator, so the volume is recorded on the protocol.`,
    ];
  }
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('options')) {
    return [
      `Deposit $${capital} of USDC as margin on ${name} and open one small position hedged with an equal spot buy, so the farm is the activity, not the price.`,
      `Deposit a further $${Math.round(capital / 2)} into ${name}'s house vault or options vault if it offers one, and leave the shares untouched.`,
    ];
  }
  if (c.includes('bridge')) {
    return [
      `Bridge $${capital} of USDC from Ethereum to ${chain} through ${name}, then spend or deposit the bridged funds in the destination app the same day.`,
      `Bridge a smaller $${Math.round(capital / 2)} back a week later rather than the same day, so both directions count as real use.`,
    ];
  }
  if (c.includes('staking') || c.includes('restak')) {
    return [
      `Stake $${capital} of the chain's native asset through ${name} on ${chain} and keep the staking receipt in the same wallet.`,
      `Claim and restake the rewards once midway through the hold instead of selling them, so the staked balance only grows.`,
    ];
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('collateral')) {
    return [
      `Deposit $${capital} into the largest ${name} vault on ${chain} and keep the vault shares in the wallet.`,
      `Split a second $${Math.round(capital / 2)} into a different ${name} vault with a different risk profile, so the farm is not one position.`,
    ];
  }
  if (c.includes('prediction')) {
    return [
      `Fund $${capital} on ${name} and take small positions in at least three open markets, sized so no single market holds more than a third.`,
      `Settle or roll each position as its market closes and place a fresh one the same week, keeping a continuous record of trades.`,
    ];
  }
  if (c.includes('rwa')) {
    return [
      `Mint or buy $${capital} of ${name}'s yield asset on ${chain} after reading its redemption terms, and hold the asset in the wallet.`,
      `Make one small second mint of $${Math.round(capital / 2)} a month later, so the holding period shows two separate entries.`,
    ];
  }
  if (c.includes('stable') || c.includes('algo')) {
    return [
      `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and hold it rather than swapping out.`,
      `Supply half the minted amount to a lending market that lists it, so the position earns while it waits.`,
    ];
  }
  if (c.includes('chain')) {
    return [
      `Bridge $${capital} of USDC onto ${chain} and make ${name}'s own explorer-verified contracts your first transactions: a transfer, a swap and a deposit.`,
      `Use two different native apps on ${chain} in the first week, so the wallet reads as a resident, not a passer-by.`,
    ];
  }
  if (c.includes('yield') || c.includes('farm') || c.includes('liquidity') || c.includes('basis')) {
    return [
      `Deposit $${capital} into ${name}'s main strategy on ${chain} and keep the strategy shares for the whole hold.`,
      `Add a second $${Math.round(capital / 2)} to a different ${name} strategy after the first weekly snapshot, rather than all on day one.`,
    ];
  }
  if (c.includes('launchpad')) {
    return [
      `Register the wallet on ${name} and complete its identity or allowlist steps before any sale opens, with $${capital} of USDC ready.`,
      `Take part in one launch at a size you can hold, and keep the allocation rather than flipping it on the first day.`,
    ];
  }
  if (c.includes('insurance')) {
    return [
      `Buy $${capital} of cover from ${name} on ${chain} against a position you actually hold, and keep the policy to expiry.`,
      `Stake a smaller $${Math.round(capital / 2)} into ${name}'s underwriting pool if it offers one, accepting the lock-up it states.`,
    ];
  }
  return [
    `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`,
    `Make a second, smaller deposit of $${Math.round(capital / 2)} after the first week, so the record shows a returning user, not a single touch.`,
  ];
}

/**
 * A protocol's farm plan: eight steps, each an action with a cost and a time. The plan is derived
 * from the protocol's own record (category, chains, TVL, age), never from a hand-written list of
 * names: the category picks the two moves, the first chain prices the gas, the TVL sizes the
 * capital, the age sets the hold, and a second chain, when there is one, earns a step of its own.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const second = secondChainOf(p);
  const capital = capitalFor(p);
  const weeks = holdWeeksFor(age);
  const gas = gasFor(chain);
  const [main, follow] = actionsFor(p, capital, chain);
  const weeklyGas = gas * 2;
  const allInGas = gas * (4 + weeks * 2);
  const breadthStep: FarmStep =
    second !== null
      ? {
          text: `${p.name} also runs on ${second}: open a second position of $${Math.round(capital / 2)} there in week two, so the farm is not riding on one chain.`,
          cost: `$${Math.round(capital / 2)} of capital and ${gasText(gasFor(second))} of gas`,
          time: '20 minutes in week two',
        }
      : {
          text: `Deepen the same position once, adding $${Math.round(capital / 2)} in week three, so the balance the snapshots see is a built one, not a single deposit.`,
          cost: `$${Math.round(capital / 2)} more capital and ${gasText(gas)} of gas`,
          time: '10 minutes in week three',
        };
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with, keep its seed phrase offline, and fund it with the position money plus a gas float.`,
      cost: `${gasText(gas)} of gas to make the first transaction on ${chain}`,
      time: '10 minutes',
    },
    {
      text: main,
      cost: `$${capital} of capital and ${gasText(gas)} of gas`,
      time: '20 minutes to set up',
    },
    {
      text: follow,
      cost: `the amounts stated, and ${gasText(gas)} of gas a move`,
      time: '15 minutes',
    },
    breadthStep,
    {
      text: `Repeat one qualifying action twice a week for the whole hold: a deposit, a borrow, a swap, a vote or a claim, varied rather than the same click twice.`,
      cost: `${gasText(weeklyGas)} of gas a week, ${gasText(allInGas)} of gas all-in over ${weeks} weeks`,
      time: `15 minutes a week for ${weeks} weeks`,
    },
    {
      text: `Hold every position for at least ${weeks} weeks so the activity spans several weekly snapshots; withdrawing early is what separates a farm from a visit.`,
      cost: `the $${capital} stays in the positions; the gas is already counted`,
      time: `${weeks} weeks`,
    },
    {
      text: `Each month, open the protocol's own points or rewards page from the link on its official site, check the wallet's standing, and never pay anyone to claim or boost it.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a month',
    },
    {
      text: `Keep a farm log of the wallet, the dates and every transaction hash; if a token launches, claim only from the protocol's official announcement and decide your hold and sell split the same day.`,
      cost: 'nothing but the log',
      time: '10 minutes, then 30 minutes on launch day',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    farm_steps: row.farm_steps,
    category_multiple: row.model.category_multiple,
    peer_count: row.model.peer_count,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const calibration = calibrate(snapshot, model);
  const board = buildBoard(snapshot, calibration, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    calibration,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: size, real slugs, coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not one of the snapshot's protocols`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears on the board twice';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) {
      const trimmed = s.trim();
      if (trimmed.length < 20 || trimmed.length > 600) return `${r.slug} has a farm step of ${trimmed.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
