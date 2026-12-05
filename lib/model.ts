// Token Radar's value model: a sealed snapshot in, a ranked board out.
//
// A protocol's implied token value follows only from the snapshot's own figures:
//
//   multiple   = median(mcap_usd / tvl_usd) over the token protocols of its category
//                (fewer than 3 comparables: the global median over all token protocols)
//   base       = tvl_usd x multiple
//   growth     = 1 + 0.5 x clamp(change_7d, -30, +100) / 100, clamped to [0.85, 1.5]
//                (change_7d unreported: 1)
//   ageFactor  = 0.9 + 0.3 x min(ageDays, 1095) / 1095, range [0.9, 1.2]
//                (listed_at unknown: the snapshot's median age)
//   implied    = round(base x growth x ageFactor)
//
// The board ranks every pre-token protocol it can score by that implied value: all 40
// watchlist protocols, plus the 160 other pre-token protocols with the highest implied
// value. Token protocols are never ranked rows; they are only the comparables behind the
// multiples, shown in the dashboard's model section. No protocol name is special-cased.

/** One protocol of the sealed snapshot: exactly the ten fields it carries. */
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

/** The whole sealed snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  minComparables: number;
  growthWeight: number;
  growthFloor: number;
  growthCap: number;
  growthMin: number;
  growthMax: number;
  ageFloor: number;
  ageRange: number;
  ageDaysCap: number;
}

export const MODEL: ModelConstants = {
  minComparables: 3,
  growthWeight: 0.5,
  growthFloor: -30,
  growthCap: 100,
  growthMin: 0.85,
  growthMax: 1.5,
  ageFloor: 0.9,
  ageRange: 0.3,
  ageDaysCap: 1095,
};

/** The model's version label, shown on the dashboard. */
export const MODEL_VERSION = 'radar-2';

/** How many pre-token protocols below the watchlist the board adds, by implied value. */
export const EARLY_ROWS = 160;

/** One farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  implied_value_usd: number;
  model: {
    multiple: number;
    multipleSource: string;
    comparables: number;
    growth: number;
    ageFactor: number;
    ageDays: number | null;
  };
  farm_steps: string[];
}

/** One comparable behind a multiple: a category, its median multiple, how many token protocols set it. */
export interface Comparable {
  category: string;
  multiple: number;
  count: number;
  fallback: boolean;
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  cat: string | null;
  chains: string[];
  tvl: number;
  chg: number | null;
  age: number | null;
  val: number;
  mult: number;
  grow: number;
  agef: number;
  w: boolean;
  steps: string[];
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  floor: number;
  version: string;
  watchlist: number;
  board: number;
  early: number;
  multiples: Comparable[];
  globalMultiple: number;
  medianAge: number;
  rows: RadarRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** The median of a non-empty list of numbers. */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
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

/** A bridge moves tokens that already trade, so it is a wrapped product, not a launch of its own. */
const BRIDGE_CATEGORIES = new Set(['Bridge', 'Canonical Bridge']);
/** A name carrying a whole word wrapped, staked or staking is a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
/** A name beginning with an exchange's name is that exchange's product. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/**
 * Whether a protocol is a wrapped, staked or bridged product of a token that already
 * trades: WBTC is Bitcoin on Ethereum, USDT0 is USDT on another chain, and neither is a
 * protocol still waiting on a launch of its own. This is the watchlist's own product rule,
 * applied here to the protocols the board adds below the floor.
 */
export function isWrappedProduct(p: SnapshotProtocol): boolean {
  if (BRIDGE_CATEGORIES.has(p.category ?? '')) return true;
  if (WRAPPED_WORD.test(p.name)) return true;
  if (EXCHANGE_PREFIX.test(p.name)) return true;
  return false;
}

/** Whether a protocol is one the board may rank beyond the watchlist: pre-token, not an exchange, not a versioned pool, not a wrapped product. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name) && !isWrappedProduct(p);
}

/**
 * The category multiples of a snapshot: for each category, the median mcap/TVL over its
 * token protocols, and the global median over all token protocols. A category with fewer
 * than `minComparables` token protocols takes the global median, and says so.
 */
export function categoryMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, Comparable>; global: number } {
  const byCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(ratio)) continue;
    all.push(ratio);
    const key = p.category ?? '(no category)';
    const list = byCategory.get(key);
    if (list) list.push(ratio);
    else byCategory.set(key, [ratio]);
  }
  const global = all.length > 0 ? median(all) : 1;
  const out = new Map<string, Comparable>();
  for (const [category, ratios] of byCategory) {
    if (ratios.length >= model.minComparables) {
      out.set(category, { category, multiple: median(ratios), count: ratios.length, fallback: false });
    } else {
      out.set(category, { category, multiple: global, count: ratios.length, fallback: true });
    }
  }
  return { byCategory: out, global };
}

/** The multiple one category scores under: its own median, or the global median when it has too few comparables. */
export function categoryMultiple(category: string | null, multiples: { byCategory: Map<string, Comparable>; global: number }): Comparable {
  const key = category ?? '(no category)';
  const found = multiples.byCategory.get(key);
  if (found) return found;
  return { category: key, multiple: multiples.global, count: 0, fallback: true };
}

/** The growth factor of a 7-day change: 1 + half the clamped change, held to [0.85, 1.5]; unreported change scores 1. */
export function growthFactor(change7d: number | null, model: ModelConstants = MODEL): number {
  if (change7d === null) return 1;
  const clamped = Math.min(model.growthCap, Math.max(model.growthFloor, change7d));
  const factor = 1 + model.growthWeight * (clamped / 100);
  return Math.min(model.growthMax, Math.max(model.growthMin, factor));
}

/** The age factor of a track record: 0.9 plus up to 0.3 for up to three years with no token. */
export function ageFactor(age: number, model: ModelConstants = MODEL): number {
  return model.ageFloor + model.ageRange * (Math.min(Math.max(age, 0), model.ageDaysCap) / model.ageDaysCap);
}

/** The implied value of one protocol, and every factor behind it. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { byCategory: Map<string, Comparable>; global: number },
  medianAge: number,
  model: ModelConstants = MODEL,
): { implied: number; multiple: Comparable; growth: number; factor: number; age: number | null; ageUsed: number } {
  const multiple = categoryMultiple(p.category, multiples);
  const growth = growthFactor(p.change_7d, model);
  const age = ageDays(asOf, p.listed_at);
  const ageUsed = age ?? medianAge;
  const factor = ageFactor(ageUsed, model);
  const implied = Math.max(1, Math.round(p.tvl_usd * multiple.multiple * growth * factor));
  return { implied, multiple, growth, factor, age, ageUsed };
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function rankBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const ages = snapshot.protocols
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  const medianAge = ages.length > 0 ? median(ages) : 365;
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug it names, whatever its size.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: the other pre-token protocols with the highest implied value, capped at 160.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .map((p) => ({ p, value: impliedValue(p, snapshot.as_of, multiples, medianAge, model).implied }))
    .sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const e of early) chosen.set(e.p.slug, e.p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, multiples, medianAge, model);
    return { p, v };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    model: {
      multiple: s.v.multiple.multiple,
      multipleSource: s.v.multiple.fallback ? 'global median' : `median of ${s.v.multiple.count} ${s.p.category ?? 'uncategorised'} tokens`,
      comparables: s.v.multiple.count,
      growth: s.v.growth,
      ageFactor: s.v.factor,
      ageDays: s.v.ageUsed,
    },
    farm_steps: farmSteps(s.p, s.v.age).map(stepText),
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

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's main action, in the words a farmer can follow. */
function mainAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the loan position open.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged position.`;
  if (c.includes('yield')) return `Deposit $${capital} of USDC into ${name}'s main vault on ${chain} and keep the shares.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's second qualifying action, different from the first. */
function secondAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  const small = Math.max(10, Math.round(capital / 5));
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Borrow $${small} against the supply on ${name} and repay it within the week, so the position shows both sides.`;
  if (c.includes('dex') || c.includes('leveraged farm')) return `Swap $${small} through ${name}'s pool on ${chain} so the wallet shows trading activity as well as liquidity.`;
  if (c.includes('bridge')) return `Bridge $${small} back through ${name} so the wallet shows activity in both directions.`;
  if (c.includes('restak') || c.includes('staking')) return `Delegate or restake the receipt from ${name} once, so the wallet shows a second staking action.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Close the hedge on ${name} and open a fresh one, so the position is active rather than idle.`;
  if (c.includes('yield')) return `Compound the vault's yield on ${name} once, so the position grows instead of sitting still.`;
  if (c.includes('prediction')) return `Settle the market position on ${name} and place a second one on a different market.`;
  if (c.includes('curator') || c.includes('allocator')) return `Move $${small} into a second ${name} vault on ${chain} to widen the footprint.`;
  if (c.includes('stable')) return `Redeem $${small} of the stable asset through ${name} and mint it again, so the wallet shows a full cycle.`;
  if (c.includes('rwa')) return `Use the ${name} yield asset as collateral for a small borrow, then repay it the same week.`;
  if (c.includes('insurance')) return `Renew or top up the ${name} cover once, so the policy stays active.`;
  return `Use ${name}'s main feature a second time on ${chain} with $${small}, so the wallet shows more than one action.`;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, chains, TVL, age), never from a
 * hand-written list of names, and names no token, no points program and no reward.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    {
      text: mainAction(p, capital, chain),
      cost: `$${capital} of capital and about $${gas} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: secondAction(p, capital, chain),
      cost: `about $${Math.max(2, Math.round(gas / 2))} of gas`,
      time: '10 minutes',
    },
    {
      text: 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.',
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Keep a farm log of the wallet, the dates and every transaction, and watch ${p.name}'s own announcements for a token or a snapshot; claim only from links the protocol itself publishes.`,
      cost: 'no fee to check, and never pay to claim',
      time: '10 minutes a week',
    },
  ];
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = rankBoard(snapshot, model);
  const multiples = categoryMultiples(snapshot, model);
  const ages = snapshot.protocols
    .map((p) => ageDays(snapshot.as_of, p.listed_at))
    .filter((a): a is number => a !== null);
  const medianAge = ages.length > 0 ? median(ages) : 365;
  const comparables = [...multiples.byCategory.values()].sort((a, b) => b.count - a.count || (a.category < b.category ? -1 : 1));
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    floor: snapshot.floor_usd,
    version: MODEL_VERSION,
    watchlist: snapshot.watchlist.length,
    board: board.length,
    early,
    multiples: comparables,
    globalMultiple: multiples.global,
    medianAge,
    rows: board.map((r) => ({
      rank: r.rank,
      slug: r.slug,
      name: r.name,
      cat: r.category,
      chains: r.chains,
      tvl: r.tvl_usd,
      chg: r.change_7d,
      age: r.age_days,
      val: r.implied_value_usd,
      mult: r.model.multiple,
      grow: r.model.growth,
      agef: r.model.ageFactor,
      w: snapshot.watchlist.includes(r.slug),
      steps: r.farm_steps,
    })),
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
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
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
