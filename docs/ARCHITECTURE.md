# AXIOM architecture

AXIOM is a static web app. `app/engine.js` holds every agent and model and runs unchanged in Node and the browser (UMD). `app/ui.js` renders the views. Nothing runs on a server and nothing leaves the page: the Content-Security-Policy sets `connect-src 'none'`.

```
                         ┌──────────────────────── app/ui.js ─────────────────────────┐
  CSV upload / demo ───▶ │ 13 hash-routed views · SVG + canvas 3D · Ask · lineage     │
                         └──────────────▲─────────────────────────────┬───────────────┘
                                        │ state (SPEC §7)             │ AXIOM.run / reprice / whatif / ask
                         ┌──────────────┴──────────── app/engine.js ──▼───────────────┐
                         │                         Conductor                          │
                         │      schedules agents · routes dialogues · runs stream     │
                         │                              │                             │
                         │   ┌──────────── message bus (pub/sub, trust) ───────────┐  │
                         │   │                                                     │  │
                         │ Guardian → Sentinel → Profiler ─▶ Oracle  Tectonic  Lens  Hawk  Cartographer
                         │  (PII,      (dedup,     (schema,     │        │        │     │       │
                         │   audit)     impute)     daily agg)  └───── findings ──┴─────┴───────┘
                         │                                              │                      │
                         │                                   Critic (verdicts, trust) ◀─ dialogues 1–6
                         │                                              │                      │
                         │                                  Strategist ($ actions) → Narrator  │
                         │                                                                     │
                         │   Guardian's SHA-256 hash-chained audit log records every stage    │
                         └─────────────────────────────────────────────────────────────────────┘
        scripts/export-data.js ─▶ data/*.csv + engine_results.json ─▶ python/axiom_validate (+ sql/analysis.sql)
```

## Run order

`AXIOM.run(dataset, opts)` is synchronous and deterministic: every random process uses `U.rng(seed)`, and only the audit timestamps use the clock unless `opts.now` is given.

1. **Guardian** masks PII columns with FNV-1a tokens and starts the audit chain. No other agent sees raw PII.
2. **Sentinel** removes exact duplicates (ignoring hidden `_` columns), drops rows with invalid time or target, median-imputes blanks, counts outliers and scores quality.
3. **Profiler** types the columns, assigns roles and builds the daily aggregates (overall, per dimension value, per pair, driver means).
4. **Oracle** fits the baseline forecast. **Tectonic** scans segment shares for breaks and sends the persistent ones to Oracle as interventions (dialogue 3).
5. **Critic** screens drivers for leakage before **Lens** fits the fixed-effects driver model (dialogue 6).
6. **Hawk** scans every series for incidents. Critic screens them for materiality, Lens explains the material ones (dialogue 1) and labels them explained or not (dialogue 2), and Critic feeds the rejection rate back so Hawk can re-scan with an adapted threshold (dialogue 5). Hawk then runs the row-level isolation forest.
7. **Cartographer** segments entities. Critic challenges Oracle on the honest fold (dialogue 4). Lens computes ROI by group.
8. The **Conductor** replays the last `streamDays` days one at a time (`AXIOM.stream`): online re-weighting plus Page-Hinkley drift alarms trigger retraining.
9. **Lens** builds the KPI driver tree on a compact facts table (`state.facts`, non-enumerable): LMDI-I decomposition for the prior-28, year-on-year and before-the-break windows.
10. **Strategist** prepares decision support: three scenarios with 10,000 Monte Carlo draws each, the tornado, the budget optimiser and goal-seek (`state.decide`).
11. **Critic** measures the strongest verified finding with synthetic control and difference-in-differences (`state.loop`).
12. **Strategist** turns verified findings into dollar actions and scores them (impact × confidence × urgency × controllability), each with a Now-what card.
13. **Conductor** refreshes the trust layer: assumptions register, metric definitions, lineage chains and the run ID. **Narrator** writes the headline, the brief and three explanation lines for every chart.

Contract checks and reconciliation run with Sentinel and Profiler (steps 2–3). A full run takes about 1.1–1.5 s per demo dataset in Node (`node tests/smoke.js`).

## v1.1 modules (SPEC §12)

| Module | API | What it does |
|---|---|---|
| Decide | `AXIOM.decide` | Scenario model R = F·Π(1+c)^β·(1+shock), contribution after cost of goods and spend; Monte Carlo with β ~ N(β, SE) and residuals block-bootstrapped (Politis & Romano); tornado; Lagrange budget optimiser; goal-seek; profit surface. |
| Driver tree | `AXIOM.tree` | Facts table, window presets, LMDI-I (Ang 2004) factor effects that sum exactly, root causes by segment × factor, one level of drill-down. |
| 3D | `AXIOM.geo3d` + canvas in `ui.js` | Perspective camera, painter's algorithm with layers, Lambert shading and point-in-polygon hover; column map and profit surface, each with a guided tour and a 2D version. |
| Insight | `AXIOM.insight` | Urgency, controllability and score per action; seven-field Now-what cards; deadlines and cost of delay. |
| Closed loop | `AXIOM.measure`, `AXIOM.decisions` | DiD on the daily log ratio with Newey–West SE; synthetic control on pair cells (FISTA on the simplex) with in-space placebos; decision log with JSON export/import and trust updates. |
| Trust layer | `AXIOM.health` | Data contracts and per-chart badges, reconciliation with an optional control total, metric definitions, assumptions register, lineage chains, run ID. |

`AXIOM.reprice(state, assumptions)` re-runs the Strategist, the scores and the trust layer without re-running the agents, so assumption and controllability edits are instant and change the run ID.

## Agent contracts

Each agent reads the shared context (`ctx`: rows, config, daily aggregates), returns a plain object and posts what it found on the bus. Each finding carries an id. The Critic issues one verdict per finding (`verified`, `rejected` or `note`) with a reason built from the numbers.

| Agent | Reads | Produces | Posts |
|---|---|---|---|
| Conductor | dataset, options | the run order and dialogue routing; the stream replay | `data.loaded`, `drift.detected` |
| Guardian | raw rows | masked rows, PII report, audit log | `pii.masked` |
| Sentinel | masked rows | clean rows, quality report (duplicates, imputations, invalid rows, outliers, score) | `quality.report` |
| Profiler | clean rows | schema with roles, daily aggregates, nesting map | `data.profiled` |
| Oracle | daily target, drivers, break steps | four models, weights, ensemble, conformal band, fold-B backtest, 28-day forecast | `forecast.baseline`, `break.ack`, `forecast.answer`, `stream.summary` |
| Tectonic | daily segment shares | breaks (Welch t on raw shares, persistence, size, mirror filter), step dummies | `breaks.found`, `break.intervention` / `break.none` |
| Lens | clean rows | FE regression (elasticities, CIs, p), incident explanations, 28-day attribution, ROI by group, response curves | `leakage.ack`, `drivers.fitted`, `anomaly.explanation`, `anomaly.label`, `roi.ready` |
| Hawk | daily series, rows | incidents (robust z vs same-weekday median, merged), threshold passes, isolation-forest scores | `anomaly.scan`, `anomaly.explain`, `threshold.adapt`, `threshold.result`, `iforest.done` |
| Cartographer | entity aggregates | k-means segments (k by silhouette), PCA projection, profiles | `segments.found` |
| Critic | every finding | verdicts, trust updates, leakage list, threshold feedback | `leakage.check`, `anomaly.screen`, `threshold.feedback`, `anomaly.verdicts`, `forecast.challenge` |
| Strategist | verified findings, assumptions | ranked actions with impact, confidence and the formula behind each $ | `actions.ranked` |
| Narrator | full state | headline, executive brief, `explain[chartId]` | `brief.ready` |

**Trust.** Each agent starts at Beta(2, 1). A verified material finding adds 1 to `a` and a rejected one adds 1 to `b`. Oracle's trust is also updated daily during streaming. The UI shows the mean a/(a+b) with a 90% credible interval.

## Message topics

Every message is `{step, from, to, topic, text, data, dialogue?}`, where `to` is an agent id or `*` for broadcast. Its text carries the real numbers. To keep the log readable, dialogue messages are capped at 12 incidents per Hawk pass, and the rest are summarised.

| Topic | From → to | Dialogue |
|---|---|---|
| `data.loaded` | Conductor → all | |
| `pii.masked` | Guardian → all | |
| `quality.report` | Sentinel → all | |
| `data.reconciled` | Sentinel → Conductor | |
| `data.profiled` | Profiler → all | |
| `forecast.baseline` | Oracle → all | |
| `breaks.found` | Tectonic → Critic | |
| `break.intervention` / `break.none` | Tectonic → Oracle | 3 |
| `break.ack` | Oracle → Tectonic | 3 |
| `leakage.check` | Critic → Lens | 6 |
| `leakage.ack` | Lens → Critic | 6 |
| `drivers.fitted` | Lens → Critic | |
| `anomaly.scan` | Hawk → all | |
| `anomaly.screen` | Critic → Hawk | |
| `anomaly.explain` | Hawk → Lens | 1 |
| `anomaly.explanation` | Lens → Hawk | 1 |
| `anomaly.label` | Lens → Critic | 2 |
| `threshold.feedback` | Critic → Hawk | 5 |
| `threshold.adapt`, `threshold.result` | Hawk → Critic | 5 |
| `anomaly.verdicts` | Critic → all | |
| `iforest.done` | Hawk → Critic | |
| `segments.found` | Cartographer → Critic | |
| `forecast.challenge` | Critic → Oracle | 4 |
| `forecast.answer` | Oracle → Critic | 4 |
| `roi.ready` | Lens → Strategist | |
| `drift.detected` | Conductor → Oracle | |
| `stream.summary` | Oracle → Conductor | |
| `actions.ranked` | Strategist → Narrator | |
| `brief.ready` | Narrator → all | |

## Model choices and why

| Job | Method | Why this one |
|---|---|---|
| Regression | OLS from normal equations, equilibrated before Gauss–Jordan inversion; Student-t p-values via the incomplete beta function | Exact, transparent and cheap at k ≈ 30. Equilibration keeps the system well conditioned without the bias of a ridge (DECISIONS 20). Matches statsmodels to ~1e-8. |
| Drivers | Fixed-effects log-log regression (entity and category dummies, weekday, Fourier season, trend) | Coefficients read directly as elasticities. The fixed effects absorb level differences, so price is not confounded with category. |
| Forecast | Seasonal naive, weekday moving average, damped Holt-Winters in error-correction form (Gardner & McKenzie 1985) with Huber-robust updates (Gelper, Fried & Croux 2010), regression with interventions; weights ∝ exp(−4·WAPE/best) learned on fold A | Diverse, fast models. A two-fold honest backtest, where weights are learned on A and scored on B, prevents the ensemble from grading itself. Robust updates stop one spike on the last training day from moving the level, trend and season (DECISIONS 23). |
| Uncertainty | Split conformal: the 90% quantile of fold-A relative residuals | Distribution-free, with coverage measured on fold B rather than assumed. |
| Breaks | Welch t on raw daily segment shares, with size and persistence screens and a mirror filter | Shares cancel market-wide moves. Raw shares avoid the inflated t of smoothed series (DECISIONS 8). |
| Incidents | Robust z: actual vs the median of the same weekday 1–4 weeks earlier, scaled by MAD; adjacent flags merged | Robust to the incidents themselves and to weekly seasonality, with no model fit per series. |
| Row anomalies | Isolation forest (Liu, Ting & Zhou 2008), 100 trees, ψ = 256 | Unsupervised, fast and scale-free. Scored against a rule baseline when labels exist. |
| Segments | k-means++ with k ∈ 2…5 chosen by silhouette; PCA by power iteration for the plot | Simple and explainable. The silhouette guards against inventing structure (Critic rejects < 0.25). |
| Online learning | Fixed-share Hedge (Herbster & Warmuth 1998), η = 10, α = 0.03 | Tracks the best model when it changes over time. Plain Hedge locks onto yesterday's winner. |
| Drift | Two-sided Page-Hinkley on the regression model's signed relative error | Cheap, sequential and interpretable. It watches the component retraining actually changes (DECISIONS 15). |
| Integrity | SHA-256 (FIPS 180-4) in pure JS, hash-chained audit log | Tamper-evident with no dependencies. Verified against Node's `crypto` and Python's `hashlib`. |
| Scenario risk | Monte Carlo, 10,000 draws; stationary block bootstrap of honest backtest residuals (mean block 7) | Keeps weekly autocorrelation and the forecaster's real bias rather than assuming normal errors (DECISIONS 26–27). |
| KPI decomposition | LMDI-I (Ang 2004) on a multiplicative chain | Effects add up exactly to the change, with no residual term to explain away. |
| Effect measurement | Synthetic control (Abadie, Diamond & Hainmueller 2010) with placebo p; DiD with Newey–West SE | Two methods with different assumptions; a success needs both (DECISIONS 37–38). |
| 3D | Small canvas projector, no library | A CDN library would be the app's only network call; the scenes are small (DECISIONS 33). |

## Validation

`scripts/export-data.js` writes the demo CSVs and `data/engine_results.json`. `python -m axiom_validate` (run from `python/`) rebuilds the following from the CSVs and compares them with the engine:
- the Lens design matrix, refitted with statsmodels;
- Holt-Winters: the recursion against statsmodels with fixed parameters, the robust update against an independent numpy version, and held-out error against statsmodels' optimised fit;
- the isolation-forest features, scored with scikit-learn;
- silhouettes and an independent k-means (scikit-learn);
- the audit chain (`hashlib`);
- daily totals, duplicates, top movers and segment shares (`sql/analysis.sql` in DuckDB);
- driver-tree window totals and LMDI effects (DuckDB + numpy);
- synthetic control (scipy SLSQP) and Newey–West DiD (statsmodels HAC) from the CSV;
- reconciliation: raw and de-duplicated row counts and target sums (DuckDB).

CI (`.github/workflows/ci.yml`) runs `npm test`, the smoke run, a determinism check on `data/` and the validator.

## Extension points

- `AXIOM.agents.narrator.llm` (null by default): swap the rule-based Narrator for an LLM, and keep the Critic checking every number it writes.
- `AXIOM.ask(state, q)` is an offline rule parser with the same answer contract an LLM parser would use.
- `AXIOM.data.templates` adds industry templates: required columns, roles and assumptions.
- The bus contract (`from, to, topic, text, data`) maps one-to-one onto a production queue (Kafka, Pub/Sub), with agents as workers.
