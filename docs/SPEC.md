# AXIOM — Product & Technical Specification

Version 1.0 · December 2026

## 0. Summary

AXIOM is a static web application (HTML + vanilla JS) whose engine is a **mesh of 11 specialist agents plus a Conductor** communicating over a publish/subscribe message bus. Given any tabular dataset it infers the schema, masks PII, cleans the data, then runs forecasting, anomaly detection, driver analysis, segmentation and structural-break detection. A Critic agent verifies every finding; a Strategist converts verified findings into ranked, dollar-valued actions; a Narrator writes the executive brief and an explanation for every chart. A streaming mode replays recent data day by day to show the system learning and adapting.

Users: senior business analysts, finance/strategy teams, fraud and risk teams, executives (read-only brief), auditors.

---

## 1. Architecture

```
          ┌──────────────────────────── Message bus (pub/sub, logged) ───────────────────────────┐
 CSV /    │                                                                                      │
 demo ──► Guardian ─► Sentinel ─► Profiler ─┬─► Oracle (forecast) ──┐                            │
          (PII, audit) (clean)   (schema)   ├─► Hawk (anomalies) ───┤                            │
                                            ├─► Lens (drivers) ─────┼─► Critic ─► Strategist ─► Narrator
                                            ├─► Cartographer (segs)─┤   (verify)  (actions $)   (brief)
                                            └─► Tectonic (breaks) ──┘                            │
          └──────────────── Conductor: schedules, routes dialogues, triggers retraining ─────────┘
```

Files:

- `app/engine.js` — UMD module `AXIOM` exposing `U` (utils), `data` (generators), `stats` (models), `agents`, `Bus`, `run(dataset, config)`, `stream(state)`, `parseCSV(text)`, `inferSchema(rows)`.
- `app/ui.js` — routing, views, chart helpers, Ask box, role switch.
- `app/index.html` — shell, styles, loads engine.js then ui.js.

`run()` returns a single **state** object (see §7) that the UI renders. The UI never computes analytics itself.

---

## 2. Data layer

### 2.1 Dataset shape

```js
dataset = {
  name, rows: [ {col: value, ...} ],
  config: { time, target, metrics: [], dims: [], pairs: [dimA, dimB] | null,
            drivers: [], entity: [] , group: dim, currency: 'USD',
            contamination: 0.015, streamDays: 140,
            assumptions: {...} },     // template-specific, editable in UI
  truth: [ {id, type, label, start, end, keys:{dim:value}} ]   // demo only
}
```

Columns starting with `_` (e.g. `_truth`) are ground truth: hidden from every agent except the evaluator.
Metric `'__count'` means "row count per day".

### 2.2 Utilities (`U`)

Seeded RNG (Park–Miller: `s = s*16807 % 2147483647`), Box–Muller `randn`, `sum/mean/median/quantile/std/mad/corr`, UTC date helpers (`parseDate`, `fmtDate`, `dow` with Monday=0, day-of-year), `normCdf` (Abramowitz–Stegun 26.2.17), two-sided `pval(t)`, synchronous **SHA-256** (pure JS, verified against Node `crypto`), FNV-1a hash for PII tokens.

### 2.3 Demo dataset A — "Northwind Retail" (seed 7)

- 540 days from 2025-01-01; 8 stores: S1 North 1.25, S2 North 0.90, S3 South 1.10, S4 South 0.80, S5 East 1.00, S6 East 1.15, S7 West 0.95, S8 West 1.05 (size factor).
- 5 categories `[name, baseUnits, basePrice, margin, elasticity]`: Grocery 120/6.5/0.22/−0.6, Electronics 14/180/0.18/−1.6, Apparel 40/35/0.45/−1.4, Home 25/55/0.35/−1.1, Beauty 35/22/0.50/−1.2.
- Per store-category-day:
  - `trend = 1 + 0.00035·d`; weekly `[0.92,0.88,0.90,0.95,1.05,1.22,1.12]` (Mon..Sun); yearly `1 + 0.08·sin(2π(doy−80)/365)`; holiday (Nov 15–Dec 31) ×1.45 Electronics, ×1.18 others.
  - temperature `15 + 11·sin(2π(doy−110)/365) + 2.5·randn`; Apparel & Beauty ×`(1 + 0.004·(temp−15))`.
  - store marketing spend `900·size·(1 + 0.35·(r−0.5))`, ×1.8 on 10% of days (campaigns); effect `1 + 0.12·ln(1 + spend/600)`; row column = spend/5.
  - promo on 9% of rows: price ×0.85. `price = basePrice·(1 − 0.15·promo)·(1 + 0.03·randn)`; effect `(price/basePrice)^elasticity`.
  - noise `exp(0.07·randn)`; `units = round(product of all factors · baseUnits · size)`.
  - `revenue = units·price`, `cost = units·basePrice·(1−margin)`, `gross_profit = revenue − cost`.
- Columns: `date, store, region, category, units, price, revenue, cost, gross_profit, marketing_spend, promo, temperature, stockout, manager_email, manager_phone, _truth`.
- **Injected ground truth:**
  - A — stockout: S3 × Electronics, days 200–205, units ×0.12, `stockout=1`.
  - B — POS outage: S5 all categories, days 310–311, units ×0.04.
  - C — duplicated feed: day 365, S2's 5 rows appended twice more as exact duplicates (should be removed by Sentinel).
  - D — pricing error: S6 × Apparel, days 480–482, price = 0.5·basePrice (units rise, gross profit turns negative).
  - E — structural break: region West (S7, S8) from day 430, all units ×0.82 (competitor entry).
  - 0.6% of `temperature` values blank (to be imputed).
- Config: target `revenue`; metrics `['revenue','units','gross_profit']`; dims `['store','region','category']`; pairs `['store','category']`; drivers `['price','marketing_spend','promo','temperature']`; entity `['store','category']`; group `region`; contamination 0.003; streamDays 140.
- Assumptions: safety-stock days 10, carrying cost 22%/yr, analyst hours per manual cycle 40, analyst cost $85/h.

### 2.4 Demo dataset B — "Meridian Bank transactions" (seed 11)

- 120 days from 2026-03-01; 1,500 accounts (`AC10000`…), home country US 85% / GB, CA, MX, DE; per-account log-normal spend level.
- ~200–260 transactions/day (weekend +15%). Merchant categories: Grocery, Fuel, Restaurants, Travel, Electronics, Online Retail, Utilities, Cash. Channel by category (POS / Online / ATM / Wire). Hour bimodal (peaks 12 and 18). Amount log-normal by category. 2% of transactions abroad.
- Columns: `date, hour, account_id, merchant_category, channel, country, amount, card_number, customer_email, _truth`.
- **Injected fraud:**
  - F1 card testing: days 70–72, 60 tx/day, Online Retail, country `ZZ`, $1–5, hours 1–4.
  - F2 account takeover: 30 Wire tx scattered days 40–110, $3k–9k, hours 0–5, foreign country.
  - F3 merchant compromise: days 95–96, 80 tx/day Electronics Online, $800–2,500.
  - Background: 0.2% subtle fraud (slightly unusual hour + amount).
- Config: target `amount`; metrics `['amount','__count']`; dims `['merchant_category','channel','country']`; pairs `['merchant_category','channel']`; drivers `[]`; entity `['account_id']`; contamination 0.015; streamDays 50.
- Assumptions: minutes per alert review 8, analyst cost $60/h, average recovery rate on caught fraud 70%.

### 2.5 CSV upload

RFC-4180-ish parser (quotes, escaped quotes, CRLF). Then `inferSchema` (§3.3) proposes config; the Data view lets the user edit every role before running.

`scripts/export-data.js` writes both demo datasets to `data/*.csv` for the Python/SQL layer.

---

## 3. Agents

Every agent: `{id, name, role, trust:{a,b}, run(ctx, bus)}`. Agents communicate only through the bus: `bus.post({from, to:'*'|id, topic, text, data})`. Messages are logged with a step index. **Text must contain the real computed numbers** (e.g. "Hawk → Lens: explain incident #3, store=S6 · category=Apparel, 2026-04-26…28, gross_profit −312% vs expected").

| # | Agent | Responsibility |
|---|---|---|
| 1 | **Conductor** | Orchestrates: emits `data.loaded`, sequences agents by dependency, routes dialogues, triggers retraining on `drift.detected`, runs the self-correction loop. |
| 2 | **Guardian** | Detects PII (column-name regex `email|phone|ssn|card|name|address|dob|passport` + value regex for email, phone, 13–19 digit card numbers), replaces values with `pii_<fnv8>` tokens, writes every pipeline action to the hash-chained audit log. |
| 3 | **Sentinel** | Data quality: exact-duplicate removal, missing-value report and median imputation for numerics, negative/invalid targets, quality score `100 − penalties`. Publishes `quality.report` with counts of what it fixed. |
| 4 | **Profiler** | Schema inference and role proposal; aggregates daily series overall, per dim value, per pair; aggregates drivers daily (mean for 0/1 columns and names matching `price|temp|rate|pct|hour|ratio`, else sum). |
| 5 | **Oracle** | Forecasting ensemble (§4.1). |
| 6 | **Hawk** | Time-series anomalies + row-level isolation forest (§4.2). |
| 7 | **Lens** | Driver modelling, change attribution, what-if, ROI (§4.3); answers Hawk's "explain" requests. |
| 8 | **Cartographer** | Segmentation (§4.4). |
| 9 | **Tectonic** | Structural-break detection on segment shares (§4.5); tells Oracle to add an intervention variable. |
| 10 | **Critic** | Verifies every finding (§5); updates agent trust; issues challenges. |
| 11 | **Strategist** | Ranks actions with $ impact (§6). |
| 12 | **Narrator** | Writes the headline, executive brief and every chart explanation (§8.3). |

Wording everywhere: "11 specialist agents plus a Conductor".

### 3.1 Required dialogues (self-communication)

1. Hawk → Lens: "explain incident #k" → Lens replies with child-segment breakdown (is the drop broad-based or concentrated?) and driver deviations (drivers whose mean in the incident window differs > 20% from the prior 28 days in the same scope).
2. Lens → Critic: if a driver change plus the fitted elasticity predicts ≥ 50% of the observed deviation, Lens labels it "explained"; Critic rejects explained-and-expected anomalies (e.g. a promo spike) and keeps unexplained or harmful ones.
3. Tectonic → Oracle: "structural break in region=West at 2026-03-07 (−18% share)". Oracle adds a step dummy and reports error before/after.
4. Critic → Oracle: "challenge: does the ensemble beat naive on the honest fold?" Oracle replies with both WAPEs.
5. Critic → Hawk: rejection rate; Hawk adapts its z-threshold (raise 0.25 if rejection > 50%, lower 0.1 if < 20%, bounds 3–6) and re-scans once (self-correction loop). Log both passes.
6. Critic → Lens: leakage warning for any driver with |corr| > 0.95 with the target (e.g. `units`, `cost` vs `revenue` on uploaded data); Lens drops it and refits.

### 3.2 Trust

Beta(a=2, b=1) prior per agent. Critic increments `a` on verified, `b` on rejected. In streaming, Oracle's trust is updated each day (`a += 1` if the 1-step APE < rolling median APE, else `b += 1`). Trust = a/(a+b), shown with a 90% Beta interval.

### 3.3 Schema inference

Per column (skip `_*`): date if ≥ 95% match `^\d{4}-\d{2}-\d{2}`; numeric if ≥ 95% parse finite; else categorical. Roles: time = first date column; target = first numeric matching `revenue|sales|amount|value|total|gmv`, else highest-variance numeric; dims = categoricals with 2–50 unique values and not PII; drivers = remaining numerics minus leakage (§3.1.6); entity = highest-cardinality categorical ≤ 5,000 unique.

---

## 4. Models

### 4.1 Oracle — forecasting

Daily series y (length n), horizon h = min(28, ⌊n/5⌋).

Models:
1. **Seasonal naive** — repeat last week.
2. **DOW moving average** — mean of last 4 same-weekday values.
3. **Holt-Winters additive, damped trend (φ = 0.98), season 7** — grid α∈{.1,.3,.5}, β∈{.01,.05,.15}, γ∈{.05,.15,.3} by one-step SSE on training data.
4. **Regression** on log y (if all y > 0): intercept, t/n, 6 DOW dummies, Fourier yearly terms k = 1..4 (only if n ≥ 400), standardized drivers (log for strictly positive drivers), intervention step dummies from Tectonic. Holdout drivers use actual values (planned inputs: price, promo calendar, marketing plan are known in advance — state this in the UI). Future drivers default to the last-28-day mean and are adjustable in What-if.

Honest evaluation with two folds:
- Fold A: train `[0, n−2h)`, test `[n−2h, n−h)` → per-model WAPE → ensemble weights `w ∝ exp(−4 · WAPE_m / min WAPE)`; residual ratios `|y−ŷ|/ŷ` → 90% conformal quantile q.
- Fold B: train `[0, n−h)`, test last h with fold-A weights → **reported** ensemble WAPE vs. seasonal-naive WAPE; empirical coverage of `ŷ·(1 ± q)` reported.
- Final: refit on all data, weights from fold B, forecast next h days with the conformal band.

WAPE = Σ|e| / Σ|y|.

### 4.2 Hawk — anomalies

**Time series.** For each metric × series (overall, each dim value, each pair combination ≤ 60): expected `e_t = median(y_{t−7}, y_{t−14}, y_{t−21}, y_{t−28})`, `rel_t = (y_t − e_t)/e_t`, robust z = `(rel − median)/(1.4826·MAD)`. Flag |z| ≥ threshold (start 4.0). Group consecutive flagged days (gap ≤ 1) into a flag with start, end, peak z, impact Σ(y−e). Merge flags into **incidents** when date ranges overlap and keys don't conflict (same dim, different value); primary key = most specific key among flags with impact ≥ 50% of the incident's max (tie → higher-cardinality dim).

**Row level — isolation forest** (Liu et al. 2008): 100 trees, subsample 256, height limit ⌈log₂256⌉, features = numeric columns (log1p if positive-skewed, excluding PII and `_*`) + frequency encoding `−ln(freq)` for each dim. Score `2^(−E[h]/c(256))`; flag the top `contamination` share. If `_truth` exists, evaluate precision/recall/F1 and compare with a rule baseline (amount > p99, or foreign + night 0–5 h when those columns exist).

**Ground-truth evaluation (demo).** An injected incident counts as detected if a verified incident overlaps its dates with non-conflicting keys, or (for C) Sentinel removed its duplicates. Report recall and precision of verified incidents.

### 4.3 Lens — drivers

- **Row-level fixed-effects regression** on log(target) for rows with target > 0: intercept, dummies for every dim value (drop first, dims ≤ 50 values), DOW dummies, Fourier yearly (n ≥ 400), trend, drivers (log if strictly positive → coefficient is an elasticity; else raw → % effect per unit = e^β − 1). Normal-equations OLS with Gauss-Jordan inverse, tiny ridge (1e-8·trace/k) for stability; report β, SE, t, p, 95% CI, R², adj. R², n. Note that log revenue on log price gives `1 + ε_units`.
- **Change attribution:** last 28 days vs previous 28 days; Δtarget split by values of each dim; top movers; mix vs. rate effect for the primary dim.
- **What-if:** sliders ±30% per driver → predicted target change `exp(β·ln(1+p)) − 1` (log drivers) or `e^{β·Δ} − 1`, applied to the 28-day forecast, with an uncertainty range from β ± 1.96·SE.
- **Marketing ROI by group** (when a spend-like driver exists): fit the model per value of `config.group`; incremental revenue for +10% spend ≈ `β·ln(1.1)·revenue`; ROI = incremental revenue / incremental spend − 1; response curve with diminishing returns; recommend moving 10% of budget from lowest to highest ROI group with projected gain.

### 4.4 Cartographer — segments

Entities = values of `config.entity` (combined key if several dims). Features: total target (log), growth (last third vs first third of the period, %), volatility (CV of weekly totals), margin % if `gross_profit` exists else average value per row, row count (log). Standardize; k-means++ (seeded) for k = 2..5, pick max mean silhouette (sample ≤ 1,000 entities for silhouette). Name clusters from the centroid's most extreme z-feature: "Core value drivers", "Rising", "Declining", "Volatile", "Long tail", "High margin", "Low margin" (unique names). 2-D view: PCA (power iteration) of standardized features.

### 4.5 Tectonic — structural breaks

For each dim value: share_t = seg_t/total_t, 7-day smoothed. Best single mean-shift split τ ∈ [30, n−14] by Welch t (prefix sums). Flag if |t| > 8, |Δ|/mean_before > 5%, post-length ≥ 14, and **persistence**: the last 28 days still deviate in the same direction by > 50% of the shift (filters seasonal mix such as holiday Electronics). Annualized revenue at risk = |Δshare|·annualized total.

### 4.6 Streaming self-improvement (`stream(state)`)

Replays the last `streamDays` days of the overall daily series one day at a time.

- 1-step forecasts from all four models (HW state updates recursively; regression refits every 7 steps).
- **Static** pipeline: weights fixed at stream start, regression coefficients frozen.
- **Adaptive** pipeline: fixed-share Hedge (η = 10, α = 0.03) on APE losses; Page-Hinkley drift detector on the signed relative error (δ = 0.005, λ = 0.2, reset after alarm); on drift: Conductor posts `drift.detected` → regression refits with exponential recency weights (half-life 60 days) and HW re-grids.
- Output per step: date, actual, each model's forecast, adaptive and static ensemble, weights, rolling-14 APE for both, events. Summary: WAPE adaptive vs static overall and after the first drift alarm.

---

## 5. Critic — verification rules

| Finding type | Verified when | Otherwise |
|---|---|---|
| Driver effect | p < 0.05, n ≥ 30, not leakage | rejected ("not significant" / "leakage") |
| Anomaly | relative deviation ≥ 15%, |impact| ≥ 0.02% of metric total, not "explained & expected" | rejected with reason |
| Structural break | §4.5 thresholds incl. persistence | rejected |
| Forecast | ensemble WAPE < seasonal-naive WAPE on fold B | Oracle falls back to best single model and says so |
| ROI | 95% CI of β excludes 0 | "needs review" |
| Segment | silhouette ≥ 0.25 | "weak structure" note |

Every verdict carries a one-sentence reason shown in the UI.

---

## 6. Strategist — actions

Each action: `{priority, title, owner, impact$, confidence, evidence:[findingIds], formula}`; sorted by impact × confidence. Generated from:

- Verified incidents → "Investigate / fix" with lost or at-risk value (owner: Store Ops, Pricing, IT, Fraud Ops by type).
- Structural break → competitive response, annualized revenue at risk (owner: Regional GM).
- ROI → budget reallocation gain (owner: Marketing).
- Price elasticity → if revenue elasticity to price > 0 (inelastic), test +3% price; else promotion strategy; projected revenue change (owner: Pricing).
- Forecast → working capital freed = avg daily COGS × safety-stock days × (1 − WAPE_ensemble / WAPE_naive); annual carrying saving = freed × carrying cost (owner: Supply Chain / Finance).
- Segments → targeted programme for the weakest cluster (owner: Commercial).
- Bank: fraud value caught by model vs rules × recovery rate; review hours saved from fewer false positives (owner: Fraud Ops).
- Automation: analyses run × analyst hours per manual cycle × cost (assumption, labelled).

Formula strings are shown on hover / expand so every $ is traceable.

---

## 7. State object (returned by `run`)

```
{ dataset:{name, nRows, nCols}, config, schema, pii, quality, daily, forecast, anomalies:{flags,
  incidents, threshold, passes, iforest, evaluation}, breaks, drivers:{model, attribution, whatif,
  roi}, segments, findings, verdicts, actions, impact, narrative:{headline, brief, explain:{chartId:
  {what, read, sowhat}}}, messages, agents:[{id,name,role,trust,sent,received,status}], audit:
  [{i, ts, actor, action, detail, prev, hash}], timings }
```

---

## 8. User interface

### 8.1 Design

- Look: "Ice and ink" — Space Grotesk 500 (display) + Inter (text); ground ice `#dff1f7`, ink `#06222e`, accent hot pink `#ff2e7e` for the one series/point that matters; white panels; dark theme ground `#06222e`, panels `#0b2f3d`, ink `#dff1f7`. Support `data-theme="dark|light"` on `<html>` and `prefers-color-scheme`.
- Financial-newspaper chart standard: finding as the chart title, direct labels, few gridlines, one accent series. Body 16px, nothing below 13px, 44px touch targets, visible focus.
- Works at 400 px, 720 px, 1280 px with no horizontal page scroll. Navigation becomes a horizontal scroller below 720 px.
- Charts are SVG drawn at real pixel size with a `ResizeObserver`; hover tooltip with crosshair; bars and meters are HTML rows with % widths.

### 8.2 Views (hash-routed: `#overview`, `#mesh`, `#forecast`, `#anomalies`, `#drivers`, `#segments`, `#learning`, `#data`, `#security`, `#skills`)

Top bar: AXIOM wordmark · dataset picker (Retail / Bank / Upload CSV) · role (Analyst / Executive / Auditor) · **Ask AXIOM** box · Run button.

1. **Overview** — generated headline finding; KPI row (target last 28 d + Δ, forecast next 28 d with 90% range, forecast error vs baseline, verified incidents, value identified $); main chart: actuals + forecast band + incident markers + break line; mini agent-mesh graph; ranked actions table; executive brief.
2. **Agent mesh** — network graph (Conductor centre, agents on a ring, edge width = messages), animated replay of the conversation (pulse along the edge, message appended to the log), filter by agent/topic, agent cards with role, status, trust (with interval), messages sent/received.
3. **Forecast** — fold-B backtest chart (actual vs each model vs ensemble), model error bars with ensemble weights, conformal coverage meter (target 90% vs measured), next-14-days table, assumptions note on planned drivers.
4. **Anomalies** — incident cards (sparkline with window highlighted, z, impact, Lens explanation, Critic verdict and reason), threshold self-correction log, isolation-forest evaluation (precision/recall/F1 vs rule baseline as HTML bars), top flagged rows (masked), ground-truth scorecard.
5. **Drivers** — coefficient dot-and-CI chart with p-values, what-if sliders with live result, ROI by group bars + response curve, change attribution waterfall.
6. **Segments** — PCA scatter coloured by cluster with direct labels, cluster profile table, silhouette.
7. **Learning** — rolling error adaptive vs static with drift markers, ensemble weights over time, trust over time, events timeline, summary of improvement.
8. **Data & config** — dataset cards, CSV upload (drag-drop + file input), role mapping form, schema table (type, role, PII, missing %), quality report (what was fixed), assumptions editor (re-runs Strategist).
9. **Security & audit** — audit chain table (index, time, actor, action, hash/prev prefix), **Verify chain** button, **Tamper demo** button (edits one entry → verification fails at that index), role explanations, privacy statement (processed locally; nothing uploaded).
10. **Skills & blueprint** — competency matrix (Technical tools, Programming & statistics, Advanced statistical modeling, Analytical thinking, Business acumen, Communication) → feature → link to the view where it is demonstrated; production architecture diagram (streaming ingest → feature store → agent runtime → LLM narrator → BI/alerts) and stack notes.

Roles: Executive hides `.tech` panels (coefficients, logs) and shows brief + actions; Auditor sees audit, verdicts and masked data; Analyst sees everything. PII is always masked.

### 8.3 Self-explaining charts

Every chart card renders, under the chart, three generated lines from `narrative.explain[chartId]`:
- **What this shows** — the data and method in plain words.
- **How to read it** — encodings (line, band, markers, colours).
- **So what** — the business implication with real numbers.

### 8.4 Ask AXIOM (natural-language query, offline rule parser)

- `forecast|predict|next` → forecast total and range.
- `anomal|incident|unusual|wrong` → top verified incidents.
- `why|driver|cause|change` → attribution narrative.
- `what if <driver> <+/-N%>` → what-if result.
- `<metric> by <dim>` → last-28-day breakdown (top 5).
- `segment|cluster` → segments summary. `roi|marketing` → ROI.
- otherwise → help text with examples.
Answer appears in a panel with a link to the relevant view. (Extension point: swap the parser for an LLM call.)

---

## 9. Validation layer (Python + SQL)

`python/axiom_validate/` reads `data/*.csv` and a `data/engine_results.json` written by `scripts/export-data.js`, then asserts:

- OLS driver model: statsmodels coefficients match JS within 1e-4 (relative) and p-values within 1e-3.
- Holt-Winters: statsmodels `ExponentialSmoothing` fold-B WAPE within 1.5 percentage points of JS.
- Isolation forest: sklearn `IsolationForest` recall on bank fraud within 10 points of JS.
- k-means: sklearn silhouette for the chosen k within 0.05.
- SHA-256 chain recomputed with `hashlib` matches.
- `sql/analysis.sql` (DuckDB): daily totals, top movers, duplicate detection, segment shares — results match the engine's daily aggregates exactly.

Prints a pass/fail table; exit code 1 on failure. `requirements.txt`: pandas, numpy, statsmodels, scikit-learn, duckdb.

---

## 10. Acceptance criteria

1. `npm test` passes; `node tests/smoke.js` runs both datasets in < 3 s each and prints the summary.
2. Retail: Sentinel removes exactly the 10 duplicate rows of incident C and imputes the blank temperatures; incidents A, B, D verified; break E detected within ±7 days of day 430 for region West and stores S7/S8; ensemble WAPE < seasonal-naive WAPE on fold B; conformal coverage between 75% and 100%; price elasticity of units for the fitted model is negative and significant; marketing spend effect positive and significant.
3. Bank: isolation forest recall ≥ 60% on labelled fraud with precision above the rule baseline; F1 and F3 appear as verified incidents (count or amount spikes).
4. Streaming: adaptive WAPE < static WAPE over the stream on retail; at least one drift alarm within 21 days after day 430.
5. Message log contains all six dialogue types of §3.1 with real numbers.
6. Audit chain verifies; the tamper demo fails at the edited index.
7. Uploading `data/retail.csv` via the UI reproduces the demo results (same headline).
8. Every chart has the three explanation lines; no console errors at 400/720/1280 px, light and dark.
9. Python validator passes all checks.

## 11. Out of scope (v1) / extension points

Server-side connectors (Snowflake, BigQuery), multi-user collaboration, LLM narrator (interface stubbed in `agents.narrator.llm`), scheduled runs and alerting.

---

## 12. v1.1 — from insights to decisions

Source: `docs/V1.1_IMPROVEMENTS.md` (Dec 7, 2026). v1.1 builds its five recommended priorities as milestones M11–M15. Every v1.0 rule still holds: static app, no network calls, seeded randomness, every number computed from the data, assumptions editable and visible. New engine functions are pure and exported on `AXIOM`. New views are hash-routed like the others.

### 12.1 M11 — Scenario builder, Monte Carlo, tornado, optimiser, goal-seek (`#decide`)

**Economic model** (horizon h = Oracle's horizon, normally 28 days):
- F = Oracle's forecast total for the next h days (the base revenue or target).
- For each Lens driver d with a change c_d: multiplier M = Π exp(β_d·ln(1 + c_d)) for log drivers and Π exp(β_d·Δ_d) for raw drivers. Market shock s, cost inflation k.
- Revenue R = F · M · (1 + s).
- If a gross-profit metric exists: base margin m₀ = GP / revenue over the last 28 days; units factor u = M(1 + s)/(1 + c_price) when a price driver exists, else M(1 + s); COGS = F(1 − m₀)·u·(1 + k); GP = R − COGS.
- If a spend driver exists: S₀ = its total over the last h days, S = S₀(1 + c_spend). Contribution = GP − S (or R − S without GP).
- Datasets without drivers (bank) offer the shock only, and the KPI is the target.

**Scenarios.** Base (all inputs 0), downside (s = the base forecast's Monte Carlo P5 ÷ P50 − 1, k = +3%) and upside (s = P95 ÷ P50 − 1); all inputs editable, compared side by side on revenue, gross profit, spend, contribution and risk.

**Monte Carlo** (N = 10,000, seeded): each simulation draws (a) β_d ~ N(β_d, SE_d) for changed drivers and (b) an h-day path of relative forecast errors by stationary block bootstrap (mean block 7) from the ensemble's backtest residuals on folds A and B. Reports per scenario: mean, P5/P25/P50/P75/P95 of revenue, gross profit and contribution; P(revenue ≥ target), where the target defaults to the last h days' actual and is editable; downside risk = P5 − P50; a daily fan of cumulative revenue percentiles.

**Tornado.** For the selected scenario's KPI (contribution, else revenue), vary one input at a time between low and high (each log driver ±10 pts and each raw driver ±1 SD, shock over the downside–upside range, cost ±3 pts, each changed driver's β at its 95% CI ends, forecast at the Monte Carlo P5/P95); bars sorted by swing.

**Optimiser.** Allocate a marketing budget B (default: current total) across ROI groups g to maximise Σ m_g R_g((S_g/S₀_g)^β_g − 1) − (S_g − S₀_g), subject to Σ S_g = B and S_g ∈ [0.5, 1.5]·S₀_g (the range the response curves are drawn over). Solved by the Lagrange condition m_g R_g β_g S_g^(β_g−1) / S₀_g^β_g = 1 + λ with bisection on λ. Also reports the unconstrained-budget optimum (λ = 0).

**Goal-seek.** Bisection on one lever in [−30%, +30%] until the KPI reaches a target; reports "not reachable within ±30%" otherwise.

### 12.2 M12 — KPI driver tree with root-cause tracing (`#tree`)

- **Tree.** Built from the config: Target = Volume × Average value, where Volume is a units metric when one exists (Average = target / units, e.g. average price), else the row count (Average = target per row). Volume = Rows × Volume per row when Volume is units. Rows = Active entities × Rows per entity when the entity is a single column (bank: accounts).
- **Windows.** Current = last 28 days; comparison = prior 28 days (default), the same 28 days a year earlier (when n ≥ 393), or any two date ranges.
- **Decomposition.** LMDI-I (Ang 2004): for V = Π x_k, ΔV = Σ_k L(V₁, V₀)·ln(x_k1 / x_k0) with the logarithmic mean L(a, b) = (a − b)/(ln a − ln b). Exact and additive. A segment present in only one window contributes its whole change to Volume.
- **Root cause.** For each dimension, ΔV = Σ_v ΔV_v and each ΔV_v is split by LMDI into factor effects. Cells (value × factor) are ranked by |effect|, with shares of ΔV. The dimension whose top cell explains the most leads; the top cell is drilled one level further through the dimension pairs. Output sentences use the real numbers, e.g. "Revenue −4.2% (−$92k): 80% from region=West volume, 20% from category=Apparel average price".

### 12.3 M13 — Profit surface and 3D column map, each with a 2D version and a guided tour

- **Rendering.** A small canvas 3D projector (perspective, painter's algorithm, Lambert shading), no library (see DECISIONS). Pure projection maths lives in the engine (`AXIOM.geo3d`) so Node can test it.
- **Readability rules.** Each 3D card opens at a fixed best angle; a **Tour** button steps through three stops with one generated sentence each; free rotation is off until the user turns it on; no camera animation under `prefers-reduced-motion`; a one-click **2D** toggle; the canvas has a text summary (`role="img"`, `aria-label`).
- **Profit surface.** 25 × 25 grid over price −20…+20% and spend −50…+50%; height = contribution over h days from the M11 model; the current position (0, 0) and the best point are marked; the region outside the observed range of price and spend variation is labelled as extrapolation. 2D version: heatmap with the same markers.
- **3D column map.** One column per entity of the group hierarchy (retail: stores in their regions), height = last 28 days' target, colour = growth vs the same 28 days a year earlier when the data covers it (else the prior 28 days) on a diverging scale that saturates at the 90th percentile of |growth|. Compass layout when the group values are compass points; a grid otherwise, labelled "schematic layout, not geography". 2D version: tile grid with values.

### 12.4 M14 — Insight scoring, "Now what" cards, closed-loop tracking

- **Score** = impact $ × confidence × urgency × controllability. Urgency = 1 when the evidence is still active at the end of the data (recurring value, persistent break, incident ending in the last 7 days), else 0.5^(days since it ended / 30). Controllability comes from an editable table by action kind. Actions are ranked by score; the Executive role sees the top 5.
- **Now-what card**: finding, why it matters, recommended action, owner, deadline (data end + 7, 14 or 30 days for urgency ≥ 0.8, ≥ 0.4, else), expected value, and cost of delay (recurring value ÷ 52 per week; an incident still running: its recent daily loss × 7; a finished one-off: none quantified).
- **Flag reasons.** Every isolation-forest flag lists, in plain words, the features that made it unusual (feature value percentiles and category frequencies).
- **Closed loop** (`AXIOM.measure`): for an action or event on segment keys at a date, estimate its effect on the target with (a) difference-in-differences on the daily log ratio of treated to control segments (Newey–West SE, lag 7) and (b) synthetic control (Abadie, Diamond & Hainmueller 2010): simplex-constrained weights on control segments fitted on the pre-period, effect = post-period gap ÷ counterfactual, with an in-space placebo p-value. A **decision log** records what was decided, on what evidence, by whom, and the measured outcome; a measured outcome on a logged action updates the recommending agent's trust (success when both methods give the intended sign, difference-in-differences has p < 0.05 and the synthetic-control placebo p ≤ 0.1). Control units are the cells of the dataset's pair dimensions (retail store × category) untouched by the treated segment, so the placebo test has enough units to reach p ≤ 0.1. The log is kept in memory and exported or imported as JSON.

### 12.5 M15 — Lineage, data contracts, reconciliation, run IDs

- **Metric definitions.** One definition per metric (e.g. "revenue: Σ revenue over rows after Sentinel deduplication and imputation, USD"), used by every chart label and tooltip.
- **Data contract** per column: type, required, valid range, maximum null share; templates define them for the demos, uploads infer one that can be exported and reused. Checks: required columns, null share, out-of-range share, duplicate share, freshness when a maximum age is set. Status green / amber / red; every chart shows the badge for the columns it uses.
- **Reconciliation** before publishing: rows in = rows out + duplicates removed; Σ target raw − Σ target of removed duplicates = Σ target clean; Σ daily = Σ clean; every dimension sums to the total; an optional user-entered control total within 0.5%. A failure shows a red "not reconciled" banner on the overview.
- **Lineage.** `state.lineage[figureId]` = chain of source (dataset, rows, input hash) → cleaning steps → model (agent, method, parameters) → assumptions → formula and value, for every KPI tile, action value, scenario output and tree root. Clicking a figure opens its chain.
- **Run ID** = SHA-256 of the engine version, input hash, config and assumptions; identical inputs give identical IDs. **Assumptions register**: every assumption with value, default, unit, whether edited, and the figures that use it.

### 12.6 v1.1 acceptance criteria

1. **Scenarios.** With all inputs 0, scenario revenue equals Oracle's forecast total (1e-9). With uncertainty switched off, every Monte Carlo draw equals the deterministic result. The same seed gives identical simulations. The base Monte Carlo mean equals the deterministic value × (1 + mean backtest residual) within 0.5% (the residual mean is the forecaster's backtest bias, kept rather than hidden). Tornado bars are sorted by swing. The optimiser equalises marginal returns across interior groups (1e-6), keeps the budget, and beats both the current allocation and the 10% heuristic. Goal-seek reaches its target within 0.1%.
2. **Driver tree.** Factor effects sum exactly to each node's change (1e-9) and segment effects to the total. On a constructed dataset with one store's price cut, that store's average price is the top root cause. DuckDB reproduces the window totals.
3. **3D.** Both 3D cards render without console errors at 400/720/1280 px, light and dark; the 2D toggle and the tour work; the surface's (0, 0) equals the M11 base contribution and its best point is no worse than any grid point.
4. **Actionability.** Scores follow the formula; the Executive role shows the top 5; every card has all seven fields. Synthetic control recovers the injected West competitor effect within 5 percentage points, with placebo p ≤ 0.1. A measured success raises the recommending agent's trust.
5. **Trust.** Reconciliation passes on both demos and fails visibly when a control total is wrong; every KPI tile and action value has a lineage chain; identical inputs give identical run IDs and any assumption edit changes it.
6. v1.0 criteria still pass; full mesh run still < 3 s per dataset; `npm test` < 30 s.

### 12.7 v1.1 backlog (not in M11–M15)

Problem framing screen and playbook templates; uplift models; Bayesian marketing mix model; hierarchical forecast reconciliation; churn and time-to-event models; decision tree with expected value; globe, 3D segment space, 3D Monte Carlo fan and 3D agent network; story mode and "Explain like I'm the CFO"; one-pager and slide exports; comments, @mentions and approvals; separate CEO / CFO / operations / risk views.
