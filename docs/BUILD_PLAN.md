# AXIOM build plan

Work top to bottom. Each milestone ends with: tests green → commit → tick the box. Section references (§) point to `docs/SPEC.md`.

## M0 — Scaffold
- [x] `package.json` (`"test": "node --test tests/"`, no dependencies), `.gitignore`, folders per README.
- [x] `app/engine.js` UMD skeleton exporting `AXIOM`; `app/index.html` shell loading `engine.js` then `ui.js`.
- [x] `tests/smoke.js` placeholder.

## M1 — Utilities & data (§2)
- [x] `U`: RNG, randn, stats helpers, UTC dates, normCdf/pval, SHA-256, FNV-1a.
- [x] Tests: SHA-256 vs Node `crypto` on 5 strings incl. empty and 1 MB; RNG determinism; median/quantile/MAD known values.
- [x] `data.retail(seed)` and `data.bank(seed)` exactly per §2.3–2.4 with `truth` lists.
- [x] `parseCSV`, `inferSchema` (§3.3) + tests (quoted fields, CRLF, type detection, PII detection).
- [x] `scripts/export-data.js` → `data/retail.csv`, `data/bank.csv`.

## M2 — Bus, Guardian, Sentinel, Profiler (§3)
- [x] `Bus` with logged messages; agent base with Beta trust.
- [x] Guardian masking + hash-chained audit (`verifyAudit(audit)` returns first bad index or -1).
- [x] Sentinel: duplicates, imputation, quality score. Test: retail removes exactly 10 duplicates.
- [x] Profiler: daily aggregates (overall, dims, pairs, `__count`), driver aggregation.

## M3 — Statistics core (§4)
- [x] OLS (normal equations, Gauss-Jordan inverse, SE/t/p/CI/R²). Test: recovers known coefficients to 1e-6; matches a hand-computed simple regression.
- [x] Holt-Winters damped additive + grid search. Test: perfect seasonal series → near-zero error.
- [x] Isolation forest. Test: obvious outliers score > 0.6, inliers < 0.55.
- [x] k-means++ + silhouette + PCA (power iteration). Test: 3 separated blobs → k = 3.
- [x] Mean-shift break detection, Page-Hinkley, fixed-share Hedge. Tests on synthetic step series.

## M4 — Analytical agents
- [x] Oracle with two-fold honest evaluation and conformal bands (§4.1).
- [x] Hawk time-series incidents + isolation forest + ground-truth evaluation (§4.2).
- [x] Lens: FE regression, attribution, what-if, ROI (§4.3).
- [x] Cartographer (§4.4), Tectonic (§4.5).
- [x] Tests for SPEC §10.2 and §10.3 criteria (detection level here; verification-level assertions added in M5).

## M5 — Critic, dialogues, Strategist, Narrator
- [x] Critic rules table (§5) with reasons; trust updates.
- [x] All six dialogues of §3.1, including Hawk's threshold self-correction pass and Oracle's intervention variable.
- [x] Strategist actions with formula strings (§6); Narrator headline, brief, `explain` for every chart id.
- [x] `run()` returns the full state (§7). `tests/smoke.js` prints summary + timings; < 3 s per dataset.

## M6 — Streaming self-improvement (§4.6)
- [ ] `stream(state)` static vs adaptive; drift alarms; retraining events.
- [ ] Test: SPEC §10.4.

## M7 — UI shell & overview (§8)
- [ ] Styles per §8.1 (light/dark, responsive), top bar, hash router, role switch, progress state, Ask box.
- [ ] Chart helpers: line chart with band/markers/vlines/tooltip, HTML bar rows, scatter, network graph; all `ResizeObserver`-driven; explanation strip component.
- [ ] Overview view.

## M8 — Remaining views
- [ ] Agent mesh (with replay animation, disabled under `prefers-reduced-motion`).
- [ ] Forecast, Anomalies, Drivers (live what-if), Segments, Learning.
- [ ] Data & config (upload, mapping, assumptions editor), Security & audit (verify + tamper demo), Skills & blueprint.
- [ ] Escape all data-derived text. No console errors at 400/720/1280 px, light/dark.

## M9 — Validation layer (§9)
- [ ] `scripts/export-data.js` also writes `data/engine_results.json`.
- [ ] `python/axiom_validate/__main__.py` checks + `requirements.txt`.
- [ ] `sql/analysis.sql` DuckDB queries; validator runs them.
- [ ] GitHub Actions workflow: `npm test` + Python validator.

## M10 — Polish & docs
- [ ] `docs/ARCHITECTURE.md` (diagram, agent contracts, message topics, model choices and why).
- [ ] README: replace "Demo outcomes" text with the real numbers from `tests/smoke.js`; add screenshots.
- [ ] Walk SPEC §10 end to end and fix gaps.
