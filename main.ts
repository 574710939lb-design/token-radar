// Token launch radar — entry point.
//
// Reads a sealed DefiLlama protocol snapshot and writes:
//   <output>/board.json            the ranked board (200 rows)
//   <output>/dashboard/            the static page (index.html, app.css,
//                                  app.js, data.js) — renders with no network
//   <output>/dossier.json          the summary the judge reads, written
//                                  last with the kit's buildDossier
//                                  (vendor/makefun-board.ts)
// No network, no randomness, no clock: two runs on the same input
// write the same bytes.
//
// Usage (local):
//   node main.ts --input <snapshot.json> --output <dir>
//   MAKEFUN_OUTPUT_DIR=<dir> node main.ts --input <snapshot.json>
// Defaults: input /input/snapshot.json, output $MAKEFUN_OUTPUT_DIR or ./out.
// The dossier is written by this program with the kit's buildDossier,
// exactly as the scorer rebuilds it — so dossier_matches holds.

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync } from "node:fs";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBoard } from "./lib/model.ts";
import { buildDossier } from "./vendor/makefun-board.ts";
import type { Snapshot } from "./lib/model.ts";

const REPO_ROOT = dirname(fileURLToPath(import.meta.url));

function usage(): never {
  console.error("usage: node main.ts --input <snapshot.json> [--output <dir>]");
  console.error("  input defaults to /input/snapshot.json");
  console.error("  output defaults to $MAKEFUN_OUTPUT_DIR or ./out");
  process.exit(2);
}

function parseArgs(argv: string[]): { input: string; output: string } {
  let input = "/input/snapshot.json";
  let output = process.env.MAKEFUN_OUTPUT_DIR ?? "out";
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--input" && i + 1 < argv.length) input = argv[++i];
    else if (argv[i] === "--output" && i + 1 < argv.length) output = argv[++i];
    else if (argv[i] === "--help" || argv[i] === "-h") usage();
    else usage();
  }
  return { input, output };
}

function main(): void {
  const { input, output } = parseArgs(process.argv.slice(2));
  const outDir = resolve(output);

  const raw = readFileSync(resolve(input), "utf-8");
  const snapshot = JSON.parse(raw) as Snapshot;
  if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
    throw new Error("snapshot is not shaped like {protocols: [...], watchlist: [...]}");
  }

  const board = buildBoard(snapshot, 200);
  const watchlistCovered = board.rows.filter((r) => r.watchlist).length;

  mkdirSync(join(outDir, "dashboard"), { recursive: true });
  mkdirSync(join(outDir, "screenshots"), { recursive: true });

  // 1. The ranked board.
  writeFileSync(join(outDir, "board.json"), JSON.stringify(board, null, 2) + "\n", "utf-8");

  // 2. The dashboard: static files plus the generated data beside the page.
  for (const f of ["index.html", "app.css", "app.js"]) {
    const src = join(REPO_ROOT, "dashboard", f);
    writeFileSync(join(outDir, "dashboard", f), readFileSync(src, "utf-8"), "utf-8");
  }
  const dataJs =
    "window.BOARD = " + JSON.stringify(board, null, 2) + ";\n";
  writeFileSync(join(outDir, "dashboard", "data.js"), dataJs, "utf-8");

  // 3. Screenshots, copied unchanged from the repository.
  const shotsDir = join(REPO_ROOT, "screenshots");
  let copied = 0;
  if (existsSync(shotsDir)) {
    for (const f of readdirSync(shotsDir).sort()) {
      if (f.startsWith(".")) continue;
      cpSync(join(shotsDir, f), join(outDir, "screenshots", f));
      copied += 1;
    }
  }
  if (copied === 0) {
    console.error("warning: no screenshots found in ./screenshots — output/screenshots is empty");
  }

  // 4. The dossier, written last: the scorer rebuilds it from this
  // /output with the same call and compares bytes, so the caps must
  // match the scorer's (see the kit starter).
  writeFileSync(
    join(outDir, "dossier.json"),
    buildDossier(outDir, {
      text_max_bytes: 65536,
      screenshots: { max: 4, max_bytes: 524288 },
      dashboard: { max_files: 400, max_bytes: 4194304 },
    }),
  );

  const f = board.model.comps_fit;
  console.log(`snapshot: ${snapshot.protocols.length} protocols as of ${snapshot.as_of}`);
  console.log(`board: ${board.rows.length} rows, watchlist covered ${watchlistCovered}/${snapshot.watchlist.length}`);
  console.log(`model: log(mcap) = ${f.intercept} + ${f.slope}*log(TVL), R2=${f.r2}, n=${f.n}`);
  console.log(`top row: ${board.rows[0].name} ($${board.rows[0].implied_value_usd.toLocaleString("en-US")})`);
  console.log(`wrote ${outDir} (board.json, dashboard/, ${copied} screenshots, dossier.json)`);
}

main();
