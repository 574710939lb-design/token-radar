# Token Launch Radar

[![Make.fun bounty](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/574710939lb-design/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/574710939lb-design/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar for make.fun's `token-radar-01` bounty ("Build the best
token launch radar"). It reads a sealed DefiLlama protocol snapshot and writes
a web dashboard that ranks the protocols that record no token by what their
launch would be worth, each with concrete steps to farm it.

## What it does

`main.ts` (Node 22, standard library only) reads a snapshot JSON and writes:

- `board.json` — up to 200 ranked rows: all 40 watchlist protocols plus
  the other eligible pre-token protocols with the highest implied value
  (198 rows on the sealed snapshot — that is every eligible pre-token
  protocol in it).
- `dashboard/` — a static page (index.html, app.css, app.js, data.js) that
  renders with no network: sortable board, filters, a detail view per
  protocol. It shows the top 20 by default with a "show all" control.
- `screenshots/` — three screenshots of the dashboard (board, detail,
  filtered view), copied from this repository's `screenshots/`.

`dossier.json` is written by this program with the kit's `buildDossier` (see `vendor/makefun-board.ts`).

## The model

All figures come from the snapshot itself. No protocol name is hardcoded.

```
expected = exp(a + b*ln(TVL)) x launchOdds(category, age) x growthFactor(7d)
```

- **Comps value**: `log(mcap) = a + b*log(TVL)` fitted by least squares on
  the protocols that already trade. On the sealed snapshot (2026-11-14)
  the fit is roughly `log(mcap) = 6.96 + 0.52*log(TVL)` (R² ≈ 0.19,
  128 comps). The exact fitted values are printed on every run and
  stored in `board.json`'s `model` block.
- **Launch odds**: the empirical share of protocols in the same
  (category, age bucket) cohort that already record a token, shrunk
  toward the global rate with a pseudo-count of 10, clamped to [0.02, 0.95].
  Age buckets: 0–179d, 180–364d, 365–729d, 730–1099d, 1100d+, unknown.
- **Eligibility**: the 40 watchlist protocols are always in. Every other
  row must also pass the watchlist's own rule — no exchange, bridge,
  wrapped/staked product, or versioned product — however large its TVL
  is. Without this the top of the board would be exchanges (Bybit,
  Bitfinex) and bridges (WBTC), which are not launch candidates.
- **Growth tilt**: `1 + clamp(change_7d, -50, +200) / 400`, so +50% over
  seven days adds 12.5%.

The three display dimensions (0–100, shown beside each row) explain a row;
they do not rank it:

- **Unhyped** — steady TVL, no recent spike, not brand new.
- **Real demand** — TVL percentile among pre-token protocols plus recent growth.
- **Tradability** — number of chains, TVL depth, and whether the category
  is trading-shaped (Dexs, Lending, Derivatives, Yield, CDP, Options,
  Leveraged Farming).

Farm steps (5–6 per row, 20–600 chars each) are generated from the
protocol's own chain, category and TVL, with gas costs and timing.

"Records no token" means the DefiLlama record carries no token
(`mcap_usd`, `gecko_id` and `symbol` all null). That is not proof the
protocol has no token.

## Run it

```sh
node main.ts --input <snapshot.json> --output <dir>
# output defaults to $MAKEFUN_OUTPUT_DIR or ./out
# input defaults to /input/snapshot.json
```

Two runs on the same input write the same bytes (no clock, no randomness,
no network). `tools/check-gate.mjs` validates the output against the
bounty's gate (except the dossier row, see below).
`tools/make-sample-snapshot.mjs` builds a fresh snapshot-shaped file from
DefiLlama's public API to prove the program works on public data.

## Tests run (2026-12-04)

All on Node v24.22.1, no network except the one DefiLlama fetch:

- **Sealed snapshot** (`kit/input/snapshot.json`, as_of 2026-11-14):
  `node main.ts` writes 198 rows, watchlist 40/40, model
  `log(mcap) = 6.9646 + 0.5223*log(TVL)`, R²=0.1939, n=128 comps.
  Top row: BitFi Basis, $8,322,495 implied.
- **Determinism**: two consecutive runs on the sealed snapshot are
  byte-identical (`diff -r` clean, board.json + dashboard + screenshots).
- **Fresh public data**: `tools/make-sample-snapshot.mjs` fetched
  DefiLlama's public API (705 protocols, 32 watchlist, as_of 2026-12-04)
  and `main.ts` ran on it cleanly (model `7.2512 + 0.5086*log(TVL)`,
  R²=0.197, n=121; top row USDD, $8,376,146).
- **Gate** (`tools/check-gate.mjs`): 7 passed, 0 failed on both the
  sealed and the fresh snapshot builds — dashboard files, board rows,
  sorted-by-value (ranks 1..N consecutive, implied nonincreasing, not
  all equal), watchlist coverage, farm steps (6 per row, 116–192 chars),
  screenshots. The dossier row is skipped: not verifiable locally.
- **Screenshots**: each verified by eye after rendering — 01 board
  (top 20), 02 detail (#1 BitFi Basis, model breakdown + 6 farm steps),
  03 watchlist-only filter (40 rows, checkbox checked). All 1440×900,
  149–198 KiB.

## Screenshots

Taken with headless Chromium at 1440×900 (see `tools/shot/`):

- `01-board.png` — the board (top 20)
- `02-detail.png` — a protocol's detail view
- `03-filtered.png` — the watchlist-only filtered view

## Notes on the brief vs. the official spec

The task brief I was given described this bounty as: 50 paid places, 1st
place $500, first round 2026-12-05 04:00, final deadline 2026-12-05 22:00,
ranked by "unhyped / real demand / tradability" and showing the top 20.
The official competition spec (sealed 2026-11-14, `competition.yaml` in the
public kit) says something different, and this build follows the official
spec where they conflict:

- **Deadline: 2026-12-14T10:00:00Z** (not Dec 5). Entries opened
  2026-11-14T10:00:00Z for 30 days.
- **Rewards: 10 paid places, 1st $1,000**, 2nd–5th $50, 6th–10th $25
  (total $1,325, USDC on Solana). Not 50 places / $500 first.
- **The board must hold 100–4,000 rows** (this build writes 198 on this
  snapshot), cover the whole 40-protocol watchlist, and rank by an implied
  value derived from the snapshot's figures (TVL, 7-day growth, time with
  no token).
  The brief's three dimensions are kept as explanatory scores on each row,
  and the board view shows the top 20 by default.
- **Screenshots: 3–4 images, each ≤512 KiB, long side ≤1,440 px,
  short side ≥800 px** — this build takes 1440×900.

## License

MIT. See `LICENSE`.
