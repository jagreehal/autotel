import { readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';

const budgets = [
  // gzip +1 KB: issue status in the Errors tab, plus registering Tailwind's
  // @property variables on the document (without it every transform, border
  // and ring utility is a no-op inside the shadow root). 145,085 measured.
  // gzip +1 KB: sized for Node 24, the release runtime. 146,273 measured.
  // +4 KB raw / +1 KB gzip for the waterfall's N+1 (×N) and FULL SCAN badges
  // and indented MongoDB statements; plan diagnosis and the Queries tab stay
  // full-page only (db-panels.lean.ts). Main measured 500,399 / 146,423 (raw
  // already over); with them 502,780 / 147,200.
  // +2 KB raw / +1 KB gzip for #361-#366 (genai signals, MCP Apps waterfall
  // sharing widget code): 505,072 / 147,818 measured.
  // +6 KB raw / +1 KB gzip for #380 (trace logs under the waterfall,
  // histogram merge, service map edges): 509,944 / 149,173 measured.
  // +1 KB raw for the trace list's hover card (services, where the failure
  // started, spans by self time, root attributes) and Space to peek:
  // 512,140 / 149,900 measured.
  // +0.5 KB gzip for the card's section rules shared with the trace list,
  // "where the time went" in start order, and Resource & auto opening on a
  // span the app set nothing on: 512,603 / 150,075 measured.
  // +2 KB raw for exact-span feature flag decision logs beside errors and
  // latency. The embedded gzip budget is unchanged: 514,343 / 149,860 measured.
  // +0.2 KB gzip for the GenAI view reading gen_ai.{request,response}.service_tier
  // and the `mistral` provider value: 514,295 / 150,517 measured.
  { file: 'widget.global.js', raw: 515_000, gzip: 150_700 },
  // +15 KB raw for the Issues automations UI (destinations, triggers, runs),
  // which only the full viewer carries: 698,127 → 708,754 bytes measured.
  // +20 KB raw / +5 KB gzip for the Queries tab (statements grouped by hash,
  // plans, N+1, trends) and span-detail plan diagnosis: 711,414 / 209,819 →
  // 730,453 / 216,039 measured.
  // +5 KB raw / +3 KB gzip for query-plan diagnosis (PlanDiagnosis): capture
  // states with setup, plan provenance, stage chains, index advice with the
  // reason and per-field roles. Mostly explanatory copy: 739,975 / 219,479.
  // +2 KB raw / +1 KB gzip for explain guidance per instrumentation (setup,
  // the manual driver path, or "no plan capture"): 742,281 / 220,295.
  // +2 KB raw / +1 KB gzip for #361-#366: 746,169 / 221,550 measured.
  // +8 KB raw / +2 KB gzip for #380: 752,676 / 223,407 measured.
  // +11 KB raw / +4 KB gzip for the GenAI run waterfall (time axis, cost per
  // step, folds that keep their children's bars, slowest/error marks, a live
  // clock for parents still running, the tree keyboard pattern). GenAI is
  // full-page only; the embedded widget pays only the keyframes. Main
  // 752,920 / 223,511; with it 763,969 / 227,069 measured.
  // +1 KB raw / +0.5 KB gzip for the same hover card: 766,373 / 228,090.
  // +2 KB raw / +0.5 KB gzip for comparing feature flag variants in Compare
  // (#443) and the statement identity from #445: 766,852 / 228,222 before
  // both, 767,860 / 228,587 measured.
  // +6 KB raw / +2 KB gzip for the Agents tab's flagged replies, side-call
  // spend, and per-request "added to the context" with the change since the
  // previous request (full-page only): 774,197 / 230,388 measured.
  // +6 KB raw / +1 KB gzip for all-flag log cohorts (including off and second
  // flags), exact span outcomes, and their evidence links: 780,255 / 231,157.
  // +9 KB raw / +3.5 KB gzip for the Web Vitals tab, the steps and logs around
  // an error, and "Copy for AI" (the issue brief): 788,770 / 234,824 measured.
  { file: 'fullpage.global.js', raw: 790_000, gzip: 235_500 },
];

let failed = false;
for (const budget of budgets) {
  const content = readFileSync(resolve('dist', budget.file));
  const gzip = gzipSync(content).byteLength;
  const withinBudget = content.byteLength <= budget.raw && gzip <= budget.gzip;
  const status = withinBudget ? 'OK' : 'OVER';
  console.log(
    `${status} ${budget.file}: ${content.byteLength}/${budget.raw} raw, ${gzip}/${budget.gzip} gzip`,
  );
  failed ||= !withinBudget;
}

if (failed) process.exitCode = 1;
