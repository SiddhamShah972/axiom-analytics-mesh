# AXIOM — Autonomous Analytics Mesh

> A self-improving network of AI agents that turns any business dataset into verified, dollar-valued decisions.

AXIOM is a business and data analysis platform built the way a senior analyst at Google or JPMorgan would want one: it cleans and secures data, forecasts, detects anomalies, explains drivers, segments customers, **cross-examines its own findings**, and converts what survives into a ranked action plan with financial impact. It keeps learning as new data streams in.

**Status:** v1.1 built. All milestones in [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md) are done, including the v1.1 decision layer (M11–M15). 78 unit tests and 55 Python cross-validation checks pass, and a full mesh run takes about 1.1–1.5 s per demo dataset. Open `app/index.html` through any static server; there is no build step and no backend.

**Live demo:** <https://siddhamshah972.github.io/axiom-analytics-mesh/>. It runs entirely in your browser on synthetic data, with no sign-up, no backend and no uploads. A short welcome panel suggests a path through it.

![AXIOM overview on the retail demo](docs/screenshots/overview.jpg)

---

## The problem it solves

Business analysts at large companies spend most of their time on repetitive work: cleaning extracts, rebuilding the same forecast, hunting for why a KPI moved, and writing it up. The analysis that does get done is rarely verified, rarely tied to money, and goes stale the moment data changes.

AXIOM automates the whole loop **and adds a verification layer**: every finding is challenged by a Critic agent before anyone sees it, so outputs are accurate, not just fast.

## What makes it different

| Capability | What it means in practice |
|---|---|
| **Agent mesh with a Critic** | 11 specialist agents and a Conductor publish findings to a shared message bus; a Critic agent tests significance, effect size, leakage and driver explanations, and rejects weak findings. Agents carry Bayesian trust scores updated by their track record. |
| **Self-improvement** | Forecast ensemble re-weights itself online (fixed-share Hedge), Page-Hinkley drift detection triggers automatic retraining, and anomaly thresholds adapt to Critic feedback. A "Learning" view proves adaptive beats static. |
| **Calibrated uncertainty** | Conformal prediction intervals with measured empirical coverage on held-out data — not guessed confidence bands. |
| **Self-explaining visuals** | Every chart ships with three generated lines: *What this shows · How to read it · So what*. |
| **Fully customizable** | Upload any CSV; schema, roles (time/target/dimensions/drivers/entity) and PII are inferred and editable. Industry templates: Retail, Banking/Fraud, plus generic. |
| **Secure by design** | PII auto-detection and masking, SHA-256 hash-chained audit log with tamper verification, role-based views (Analyst / Executive / Auditor), data never leaves the browser. |
| **Verified accuracy** | A Python layer re-runs the core models with statsmodels / scikit-learn / scipy / DuckDB and asserts the JS engine matches. |
| **Decide, then check** | Scenarios with 10,000 Monte Carlo draws, a tornado chart, a budget optimiser and goal-seek; actions scored by impact × confidence × urgency × controllability; synthetic control and difference-in-differences measure whether a change really happened, and the result updates agent trust. |
| **Trust layer** | Data contracts with a health badge on every chart, reconciliation with an optional finance control total, a lineage drawer behind every headline number, an assumptions register and a reproducible SHA-256 run ID. |

## Demo outcomes (on built-in synthetic data with known ground truth)

The demo datasets are generated with injected incidents and fraud, so AXIOM's findings can be scored against ground truth. Every number below comes from `node tests/smoke.js` and the validator on this repository. All impact figures use editable assumptions, which are visible on the Data view, and the UI labels them as demo data.

**Retail chain** (8 stores, 5 categories, 540 days, 21,610 rows): 5 of 5 injected incidents caught.

| Injected | What AXIOM found |
|---|---|
| Duplicated data feed (C) | Sentinel removed exactly the 10 duplicate rows and imputed 113 blank temperatures (quality 99.7/100) before any model ran. |
| Stockout, S3 × Electronics (A) | Verified incident: revenue −88.5% vs expected for 6 days. Lens found no driver explanation, so it was routed to Store Ops. |
| POS outage, S5 (B) | Verified incident: revenue −95.6% across every category for 2 days, routed to IT. |
| Pricing error, S6 × Apparel (D) | Verified incident: units +179% at half price while gross profit turned negative (−$861 vs +$2,813 expected), routed to Pricing. |
| Competitor entry, West (E) | Structural break in West's revenue share on 2026-03-09 (injected 03-07): −14.4% share, t = −60, persistent for 108 days, and it also shows in stores S7 and S8. That is **$1.00M/yr at risk**. |

- **Precision.** All verified incidents are real (100%). The Critic rejected 98% of the first pass as immaterial or market-wide, and Hawk raised its threshold from z 4.00 to 4.25 and re-scanned.
- **Forecast.** The ensemble's error on the held-out 28 days is **1.26% WAPE vs 1.63% for seasonal naive (23% better)**. The 90% conformal band covered 27 of 28 days.
- **Drivers.** Units elasticity to price is **−1.18** (p = 1e-11), so demand is price-elastic. Marketing elasticity is **+0.058** (p < 1e-45). Marginal marketing ROI is negative in every region (−36% to −51%): each extra dollar of spend returns less than a dollar, so the Strategist recommends trimming 10% of the weakest region's budget (East) rather than moving money between regions.
- **Learning.** Over a 140-day replay, the adaptive pipeline's error is **1.50% vs 1.86% static (19% lower)**. 4 drift alarms fired, one of them 13 days after the injected competitor entry.
- **Value identified.** **$1.53M**: $1.49M/yr recurring plus $39.5k one-off losses. It includes trimming East's marketing budget ($67.6k/yr net of the gross profit it loses) and $27.7k/yr of carrying cost on $126k of working capital freed by the better forecast.
- **Did West really drop?** Synthetic control built from 30 untouched store × category cells estimates **−18.3%** after the break (the generator injected −18%), with placebo p = 0.032. Difference-in-differences with Newey–West errors agrees: −18.3% (95% CI −18.9% to −17.7%).
- **What to do first.** Ranked by score, the West competitive response comes first ($1.00M/yr at risk, so every week of waiting costs $19.3k). The three incidents, which ended 2–11 months before the data ends, drop to the bottom of the list.
- **Scenarios.** Contribution over the next 28 days is $432.0k in the base case (Monte Carlo 90% range $425.2k–$436.3k), $380.9k in the downside case and $437.7k in the upside case. Price is the biggest swing factor (±$143k). At today's budget, the best marketing split adds $3.5k/yr, against $2.6k/yr for the simple 10% shift.
- **Driver tree.** Revenue rose 2.8% (+$60.1k) vs the prior 28 days: units added $72.4k and average price took away $12.3k (LMDI, exact to the cent).

**Bank transactions** (1,500 accounts, 120 days, 26,744 transactions):
- **Isolation forest:** **precision 77.1%, recall 74.5%**, against 63.2% / 88.4% for a rule baseline (amount > p99, or foreign at night). That is 92 false alerts instead of 214.
- **Fraud patterns:** card testing (F1), account takeover (F2) and merchant compromise (F3) are all caught as verified incidents. 44 incidents were verified, at 77% incident precision.
- **Value identified:** $1.28M ($844k/yr plus $435k one-off), including analyst review hours saved.
- **Forecast:** the ensemble's error is 38.3% vs 81.4% for naive (53% better). The series is noisy by design, with fraud spikes.
- **Driver tree:** amount rose 38.5% vs the prior 28 days, driven almost entirely by a higher average amount per Online transaction (fraud), not by more transactions.
- **Closed loop:** measuring the Electronics fraud burst gives an inconclusive result (DiD p = 0.55), and AXIOM says so rather than claim an effect.

**Cross-validation** (`python -m axiom_validate`): 55 checks pass, none fail, none are informational. The OLS coefficients and p-values match statsmodels to about 1e-8. The Holt-Winters recursion matches statsmodels to 1e-15 on both datasets with the same parameters and starting values. On held-out error, the engine's robust Holt-Winters scores 1.98% vs 2.64% for statsmodels' optimised fit on retail, and 31.9% vs 36.5% on bank. Isolation-forest recall from scikit-learn is 73.6% vs 74.5% from the engine. DuckDB reproduces the daily totals, duplicates, top movers, segment shares, driver-tree windows and reconciliation totals to the cent, and `hashlib` verifies the SHA-256 audit chain. Synthetic control re-fitted with scipy (SLSQP) agrees within 0.2 percentage points, with the same placebo p-value. The Newey–West difference-in-differences matches statsmodels' HAC estimator to about 1e-15. Scenario Monte Carlo, LMDI effects and the optimiser are checked by unit tests against known answers.

| | |
|---|---|
| ![Agent mesh with message log](docs/screenshots/mesh.jpg) | ![Anomalies with Critic verdicts](docs/screenshots/anomalies.jpg) |
| ![Drivers: elasticities and live what-if](docs/screenshots/drivers.jpg) | ![Learning: adaptive vs static error](docs/screenshots/learning.jpg) |
| ![Bank fraud: isolation forest vs rules](docs/screenshots/anomalies-bank.jpg) | ![Overview at 400 px, dark](docs/screenshots/overview-mobile.jpg) |
| ![Decide: scenarios, Monte Carlo and tornado](docs/screenshots/decide.jpg) | ![Driver tree: LMDI from revenue to root cause](docs/screenshots/tree.jpg) |
| ![Act: Now-what cards ranked by score](docs/screenshots/act.jpg) | ![Lineage drawer behind a KPI](docs/screenshots/lineage.jpg) |
| ![3D column map with a 2D toggle](docs/screenshots/map3d.jpg) | ![Profit surface with the observed range marked](docs/screenshots/surface3d.jpg) |

## Skills demonstrated

| Competency | Where it shows up |
|---|---|
| Technical tools | JavaScript engine, Python (pandas, statsmodels, scikit-learn), SQL (DuckDB), Git, CI tests |
| Programming & statistics | Hand-built OLS with standard errors and p-values, Holt-Winters, isolation forest, k-means + silhouette, SHA-256, simplex-constrained least squares, Newey–West errors, a canvas 3D projector |
| Advanced statistical modeling | Fixed-effects log-log regression (elasticities), conformal prediction, structural-break detection, Page-Hinkley drift, online ensemble learning, Monte Carlo with block bootstrap, synthetic control, difference-in-differences |
| Analytical thinking | Data quality agent (duplicates, missing values, outliers), leakage detection, Critic verification, ground-truth evaluation, LMDI driver trees, data contracts and reconciliation |
| Business acumen | Price elasticity → pricing action, marketing ROI with trim or reallocate actions, working-capital impact, fraud loss and review cost, scenarios and budget optimisation, cost of delay, a decision log |
| Communication | Executive brief, finding-as-headline charts, per-chart explanations, natural-language "Ask AXIOM" |

## Getting started

Requirements: Node 22 or later (the test script uses `node --test` glob patterns). Python 3.10 or later is only needed for the validator.

```bash
npm test                      # 78 engine unit tests (node:test, ~20 s)
node tests/smoke.js           # full mesh run on both demo datasets: summary + timings
npx serve app                 # open http://localhost:3000 (or: cd app && python3 -m http.server)
node scripts/export-data.js   # writes data/retail.csv, data/bank.csv, data/engine_results.json
cd python && pip install -r requirements.txt && python -m axiom_validate   # cross-validation
```

In the app, choose a dataset (Retail, Bank or Upload CSV), a role (Analyst, Executive or Auditor), and ask questions such as "what if price +5%", "revenue by region", "why did revenue change", "chance of hitting target", "what should we do?" or "did West really drop?". The Data view maps the columns of an uploaded CSV to roles, edits the business assumptions behind every dollar figure, shows the data contract and reconciliation, and takes an optional control total. Click any KPI tile or "Trace" button to see where a number comes from.

The live demo is the `app/` folder served as-is by GitHub Pages: [`.github/workflows/pages.yml`](.github/workflows/pages.yml) runs the tests and smoke run, then publishes `app/` on every push to `main`. To host your own copy, fork the repo and set Settings → Pages → Source to "GitHub Actions".

The project was built with Claude Code from [`CLAUDE.md`](CLAUDE.md), [`docs/SPEC.md`](docs/SPEC.md) and [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md). Design notes are in [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md), and the judgement calls made along the way are in [`docs/DECISIONS.md`](docs/DECISIONS.md).

## Repository layout

```
app/            index.html, engine.js (agents + models, runs in Node and the browser), ui.js (views + charts)
tests/          node:test unit tests, smoke.js (full run + timings)
python/         axiom_validate: cross-checks against statsmodels / scikit-learn / hashlib / DuckDB
sql/            analysis.sql: DuckDB queries mirroring the engine's aggregates
scripts/        export-data.js: demo CSVs + engine_results.json for the validator
data/           exported demo CSVs and engine results
docs/           SPEC, BUILD_PLAN, ARCHITECTURE, DECISIONS, KICKOFF_PROMPT, screenshots/
.github/        CI: npm test, smoke run, data determinism check, Python validator
```
