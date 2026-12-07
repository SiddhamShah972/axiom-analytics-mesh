# AXIOM — Autonomous Analytics Mesh

> A self-improving network of AI agents that turns any business dataset into verified, dollar-valued decisions.

AXIOM is a business and data analysis platform built the way a senior analyst at Google or JPMorgan would want one: it cleans and secures data, forecasts, detects anomalies, explains drivers, segments customers, **cross-examines its own findings**, and converts what survives into a ranked action plan with financial impact. It keeps learning as new data streams in.

**Status:** specification complete — build with Claude Code (see [Getting started](#getting-started)).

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
| **Verified accuracy** | A Python layer re-runs the core models with statsmodels / scikit-learn / DuckDB and asserts the JS engine matches. |

## Demo outcomes (on built-in synthetic data with known ground truth)

Because the demo datasets are generated with injected incidents and fraud, AXIOM can **prove** its value against ground truth:

- **Retail chain** (8 stores, 5 categories, 540 days, ~21.6k rows): detects a stockout, a POS outage, a pricing error that made sales unprofitable, a duplicated data feed (caught in cleaning), and a competitor-driven 18% structural drop in the West region. Forecast error vs. naive baseline, working capital freed, and marketing ROI by region are quantified.
- **Bank transactions** (1,500 accounts, 120 days, ~26k transactions): isolation-forest fraud detection vs. a rule baseline, with precision/recall against labelled card-testing, account-takeover and merchant-compromise patterns, plus analyst review hours saved.

All impact figures use editable, visible assumptions and are labelled as demo data.

## Skills demonstrated

| Competency | Where it shows up |
|---|---|
| Technical tools | JavaScript engine, Python (pandas, statsmodels, scikit-learn), SQL (DuckDB), Git, CI tests |
| Programming & statistics | Hand-built OLS with standard errors and p-values, Holt-Winters, isolation forest, k-means + silhouette, SHA-256 |
| Advanced statistical modeling | Fixed-effects log-log regression (elasticities), conformal prediction, structural-break detection, Page-Hinkley drift, online ensemble learning |
| Analytical thinking | Data quality agent (duplicates, missing values, outliers), leakage detection, Critic verification, ground-truth evaluation |
| Business acumen | Price elasticity → pricing action, marketing ROI and budget reallocation, working-capital impact, fraud loss and review cost |
| Communication | Executive brief, finding-as-headline charts, per-chart explanations, natural-language "Ask AXIOM" |

## Getting started

1. Open this repository in **Claude Code**.
2. Paste the kickoff prompt from [`docs/KICKOFF_PROMPT.md`](docs/KICKOFF_PROMPT.md).
3. Claude Code follows [`CLAUDE.md`](CLAUDE.md) and builds milestone by milestone from [`docs/SPEC.md`](docs/SPEC.md) and [`docs/BUILD_PLAN.md`](docs/BUILD_PLAN.md).

Once built:

```bash
npm test                      # engine unit tests
npx serve app                 # open http://localhost:3000
cd python && pip install -r requirements.txt && python -m axiom_validate   # cross-validation
```

## Repository layout (target)

```
app/            index.html, engine.js (agents + models), ui.js (views + charts)
tests/          node:test unit tests for the engine
python/         axiom_validate — cross-checks against statsmodels / sklearn
sql/            DuckDB analysis queries mirroring the engine
data/           exported demo CSVs
docs/           SPEC.md, BUILD_PLAN.md, KICKOFF_PROMPT.md, ARCHITECTURE.md
```
