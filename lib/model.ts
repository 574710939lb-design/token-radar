// Token launch radar — value model.
//
// Everything below is derived from the snapshot's own figures: TVL,
// seven-day TVL change, listing age, and whether a token is recorded.
// No protocol name is hardcoded anywhere; the same code ranks any
// snapshot with the same shape.
//
// The implied value of a pre-token protocol is:
//   expected = compsValue(TVL) x launchOdds(category, age) x growthFactor(7d)
// where compsValue comes from a log-log curve fitted on the protocols
// that already trade (log mcap against log TVL), launchOdds is the
// empirical share of similar protocols that already have a token, and
// growthFactor is a small tilt from the last seven days.
//
// Eligibility: the board ranks protocols that could plausibly launch a
// token of their own. The watchlist members are always in (they are the
// floor), and every other row must also pass the watchlist's own rule:
// no exchange, bridge, wrapped/staked product, or versioned product,
// however large its TVL is. Without that filter the top of the board
// would be exchanges and bridges, which are not launch candidates.
//
// The three display dimensions are explanatory scores (0-100) shown
// beside each row, not the ranking itself:
//   unhyped      — steady TVL, no recent spike, not brand new.
//   demand       — size (TVL percentile) plus recent growth.
//   tradability  — how many chains it runs on, TVL depth, category.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface Fit {
  intercept: number;
  slope: number;
  r2: number;
  n: number;
}

export interface Scores {
  unhyped: number;
  demand: number;
  tradability: number;
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  watchlist: boolean;
  launch_odds: number;
  growth_factor: number;
  implied_raw_usd: number;
  scores: Scores;
}

export interface Board {
  snapshot_as_of: string;
  snapshot_source: string;
  model: {
    comps_fit: Fit;
    launch_odds_global: number;
    odds_buckets: string[];
    formula: string;
  };
  rows: BoardRow[];
}

const DAY_MS = 86_400_000;
const MAX_VALUE_USD = 100_000_000_000_000;
const SHRINK_K = 10; // pseudo-count shrinking cohort odds toward the global rate

function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

function parseDay(s: string | null): number | null {
  if (!s) return null;
  const t = Date.parse(s + "T00:00:00Z");
  return Number.isFinite(t) ? t : null;
}

/** Whole days between the snapshot date and the listing date. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  const a = parseDay(asOf);
  const b = parseDay(listedAt);
  if (a === null || b === null) return null;
  const d = Math.floor((a - b) / DAY_MS);
  return d < 0 ? 0 : d;
}

export function ageBucket(age: number | null): string {
  if (age === null) return "unknown";
  if (age < 180) return "0-179d";
  if (age < 365) return "180-364d";
  if (age < 730) return "365-729d";
  if (age < 1100) return "730-1099d";
  return "1100d+";
}

/** Least-squares fit of log(mcap) = a + b * log(tvl) over traded protocols. */
export function fitComps(protocols: SnapshotProtocol[]): Fit {
  const pts: Array<[number, number]> = [];
  for (const p of protocols) {
    if (p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0) {
      pts.push([Math.log(p.tvl_usd), Math.log(p.mcap_usd)]);
    }
  }
  const n = pts.length;
  if (n < 10) {
    // Too few comps to fit: fall back to a flat 0.5x multiple of TVL.
    return { intercept: Math.log(0.5), slope: 1, r2: 0, n };
  }
  let sx = 0;
  let sy = 0;
  for (const [x, y] of pts) {
    sx += x;
    sy += y;
  }
  const mx = sx / n;
  const my = sy / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const [x, y] of pts) {
    const dx = x - mx;
    const dy = y - my;
    sxx += dx * dx;
    sxy += dx * dy;
    syy += dy * dy;
  }
  const slope = sxx === 0 ? 0 : sxy / sxx;
  const intercept = my - slope * mx;
  const r2 = syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);
  return { intercept, slope, r2, n };
}

/**
 * Empirical launch odds: within each (category, age bucket) cohort, the
 * share of protocols that already record a token, shrunk toward the
 * global rate so small cohorts do not swing wildly.
 */
export function launchOddsTable(
  protocols: SnapshotProtocol[],
  asOf: string,
): { table: Map<string, number>; global: number; buckets: string[] } {
  let launched = 0;
  for (const p of protocols) if (p.mcap_usd !== null) launched += 1;
  const global = protocols.length === 0 ? 0 : launched / protocols.length;
  const groups = new Map<string, { launched: number; total: number }>();
  for (const p of protocols) {
    const key = (p.category ?? "Unknown") + "|" + ageBucket(ageDays(asOf, p.listed_at));
    const g = groups.get(key) ?? { launched: 0, total: 0 };
    g.total += 1;
    if (p.mcap_usd !== null) g.launched += 1;
    groups.set(key, g);
  }
  const table = new Map<string, number>();
  for (const [key, g] of groups) {
    const odds = (g.launched + SHRINK_K * global) / (g.total + SHRINK_K);
    table.set(key, clamp(odds, 0.02, 0.95));
  }
  const buckets = ["0-179d", "180-364d", "365-729d", "730-1099d", "1100d+", "unknown"];
  return { table, global, buckets };
}

export function oddsFor(
  table: Map<string, number>,
  global: number,
  category: string | null,
  age: number | null,
): number {
  const key = (category ?? "Unknown") + "|" + ageBucket(age);
  const v = table.get(key);
  if (v !== undefined) return v;
  return clamp(global, 0.02, 0.95);
}

/** Small tilt from the last seven days: +50% over 7d adds 12.5%. */
export function growthFactor(change7d: number | null): number {
  const g = change7d ?? 0;
  return 1 + clamp(g, -50, 200) / 400;
}

const TRADABLE_CATEGORIES = new Set([
  "Dexs",
  "Lending",
  "Derivatives",
  "Yield",
  "CDP",
  "Options",
  "Leveraged Farming",
]);

/** Explanatory 0-100 scores. These describe a row; they do not rank it. */
export function scoreDimensions(
  p: SnapshotProtocol,
  age: number | null,
  tvlPercentile: number,
): Scores {
  const g = p.change_7d ?? 0;
  const spike = clamp((g - 25) * 1.5, 0, 60);
  const youth = age === null ? 10 : age < 180 ? 25 : age < 365 ? 10 : 0;
  const unhyped = Math.round(clamp(100 - spike - youth, 5, 100));

  const growth = clamp((g + 30) / 90, 0, 1);
  const demand = Math.round(clamp(50 * tvlPercentile + 50 * growth, 0, 100));

  const chainsScore = (Math.min(p.chains.length, 5) / 5) * 40;
  const depthScore = p.tvl_usd >= 50_000_000 ? 30 : p.tvl_usd >= 10_000_000 ? 20 : 10;
  const catScore = p.category !== null && TRADABLE_CATEGORIES.has(p.category) ? 30 : 15;
  const tradability = Math.round(clamp(chainsScore + depthScore + catScore, 0, 100));

  return { unhyped, demand, tradability };
}

const GAS_BY_CHAIN: Record<string, string> = {
  Ethereum: "$3–$20 per transaction",
  Solana: "about $0.01 per transaction",
  Base: "$0.10–$1 per transaction",
  Arbitrum: "$0.20–$2 per transaction",
  Optimism: "$0.20–$2 per transaction",
  "BNB Chain": "$0.10–$1 per transaction",
  Polygon: "$0.05–$0.50 per transaction",
  Avalanche: "$0.20–$2 per transaction",
};

const ACTION_BY_CATEGORY: Record<string, string> = {
  Dexs: "swap tokens and add a small liquidity position",
  Lending: "supply collateral and borrow a small amount against it",
  Yield: "deposit into a yield vault",
  Derivatives: "open a small hedged position",
  CDP: "mint the stable asset against a small amount of collateral",
  "Liquid Staking": "stake and hold the receipt token",
};

function gasFor(chain: string): string {
  return GAS_BY_CHAIN[chain] ?? "a few dollars per transaction";
}

function actionFor(category: string | null): string {
  if (category !== null && ACTION_BY_CATEGORY[category] !== undefined) {
    return ACTION_BY_CATEGORY[category];
  }
  return "use the protocol's main feature with a modest position";
}

function fmtUsd(n: number): string {
  if (n >= 1_000_000_000) return "$" + (n / 1_000_000_000).toFixed(2) + "B";
  if (n >= 1_000_000) return "$" + (n / 1_000_000).toFixed(1) + "M";
  if (n >= 1_000) return "$" + (n / 1_000).toFixed(1) + "K";
  return "$" + Math.round(n);
}

/** Concrete farm steps with costs and timing, 20-600 chars each. */
export function farmSteps(p: SnapshotProtocol): string[] {
  const chain0 = p.chains.length > 0 ? p.chains[0] : "its home chain";
  const chainList = p.chains.slice(0, 3).join(", ");
  const gas = gasFor(chain0);
  const action = actionFor(p.category);
  const tvl = fmtUsd(p.tvl_usd);
  return [
    `Set up a wallet on ${chain0} first and keep gas money aside (${gas}); allow about 10 minutes for the setup and one test transaction.`,
    `${action.charAt(0).toUpperCase() + action.slice(1)} on ${p.name} with a modest amount such as $100–$500; its TVL is ${tvl}, so a position of this size moves nothing.`,
    `Repeat the core action once a week for 4–8 weeks so the activity reads as steady use rather than a single visit before a snapshot.`,
    `Check ${p.name}'s announcements and any points or quest page once a week (about 15 minutes) and write down what you did and when.`,
    `If ${p.name} announces a token, read the claim rules before anything else, and never pay a third party to claim it for you.`,
    `Plan the exit in advance: unstake or withdraw in stages, budget ${gas} in gas, and allow 1–3 days for any unlock or cooldown period on ${chainList}.`,
  ];
}

/** A protocol records no token when all three token fields are null. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

// The watchlist rule, applied to every non-watchlist row as well: a
// wrapped, staked or bridged product of a token that already trades, an
// exchange, or a versioned product is not a protocol still waiting on a
// launch of its own, however large its TVL is. (The watchlist members
// already passed this rule at the house; they are always included.)
// parentProtocol cannot be checked here: it is not one of the snapshot's
// ten fields, so the check below is the rule as far as the file allows.
const EXCLUDED_CATEGORIES = new Set([
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
  "CEX",
]);
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category)) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  if (EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/**
 * Build the board: every watchlist protocol plus the other pre-token
 * protocols with the highest implied value, up to 200 rows, ranked by
 * implied value, ties broken by TVL then slug so runs are deterministic.
 */
export function buildBoard(snapshot: Snapshot, maxRows = 200): Board {
  const fit = fitComps(snapshot.protocols);
  const { table, global, buckets } = launchOddsTable(snapshot.protocols, snapshot.as_of);

  const preToken = snapshot.protocols.filter(recordsNoToken);
  const tvlSorted = [...preToken].sort((a, b) => a.tvl_usd - b.tvl_usd);
  const tvlRank = new Map<string, number>();
  tvlSorted.forEach((p, i) => tvlRank.set(p.slug, tvlSorted.length <= 1 ? 1 : i / (tvlSorted.length - 1)));

  const watchlist = new Set(snapshot.watchlist);
  const scored: BoardRow[] = [];
  for (const p of preToken) {
    const age = ageDays(snapshot.as_of, p.listed_at);
    const odds = oddsFor(table, global, p.category, age);
    const gf = growthFactor(p.change_7d);
    const raw = Math.exp(fit.intercept + fit.slope * Math.log(Math.max(p.tvl_usd, 1)));
    let value = Math.round(raw * odds * gf);
    if (!Number.isFinite(value) || value < 1) value = 1;
    if (value > MAX_VALUE_USD) value = MAX_VALUE_USD;
    scored.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: value,
      farm_steps: farmSteps(p),
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      listed_at: p.listed_at,
      watchlist: watchlist.has(p.slug),
      launch_odds: Math.round(odds * 1000) / 1000,
      growth_factor: Math.round(gf * 1000) / 1000,
      implied_raw_usd: Math.round(raw),
      scores: scoreDimensions(p, age, tvlRank.get(p.slug) ?? 0),
    });
  }
  scored.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });

  const bySlug = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const inWatchlist = scored.filter((r) => r.watchlist);
  // Non-watchlist rows must also be plausible launch candidates: the
  // watchlist rule (no exchange, bridge, wrapped/staked product, or
  // versioned product) applies to them too.
  const rest = scored.filter((r) => {
    if (r.watchlist) return false;
    const p = bySlug.get(r.slug);
    return p !== undefined && isLaunchCandidate(p);
  });
  const picked = [...inWatchlist, ...rest].slice(0, maxRows);
  // Re-sort the picked set by value so ranks are consecutive by value.
  picked.sort((a, b) => {
    if (b.implied_value_usd !== a.implied_value_usd) return b.implied_value_usd - a.implied_value_usd;
    if (b.tvl_usd !== a.tvl_usd) return b.tvl_usd - a.tvl_usd;
    return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
  });
  picked.forEach((r, i) => {
    r.rank = i + 1;
  });

  return {
    snapshot_as_of: snapshot.as_of,
    snapshot_source: snapshot.source,
    model: {
      comps_fit: {
        intercept: Math.round(fit.intercept * 10000) / 10000,
        slope: Math.round(fit.slope * 10000) / 10000,
        r2: Math.round(fit.r2 * 10000) / 10000,
        n: fit.n,
      },
      launch_odds_global: Math.round(global * 1000) / 1000,
      odds_buckets: buckets,
      formula:
        "expected = exp(a + b*ln(TVL)) x launchOdds(category, age) x growthFactor(7d); " +
        "log(mcap) = a + b*log(TVL) fitted on traded protocols; odds are shrunk cohort rates",
    },
    rows: picked,
  };
}
