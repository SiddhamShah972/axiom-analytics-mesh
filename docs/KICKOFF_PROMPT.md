# Kickoff prompt for Claude Code

Open this repo in Claude Code and paste:

---

Read CLAUDE.md, README.md, docs/SPEC.md and docs/BUILD_PLAN.md. Then build AXIOM end to end, following BUILD_PLAN.md milestone by milestone (M0 → M10).

For every milestone: implement it, write the tests it lists, run `npm test` until green, commit with a message like `M3: statistics core (OLS, Holt-Winters, isolation forest)`, tick its checkboxes, and push. Don't stop between milestones unless something in the spec is contradictory or impossible; if so, make the most reasonable choice, note it in docs/DECISIONS.md, and keep going.

When M10 is done, run `node tests/smoke.js` and the Python validator, put the real outcome numbers into the README, and give me a short summary of results against SPEC §10.

---

## Useful follow-ups

- "Run the app locally and check every view at 400, 720 and 1280 px in light and dark mode; fix anything broken."
- "Load data/bank.csv through the upload flow and confirm the results match the built-in bank demo."
- "Add a new industry template for SaaS subscriptions (MRR, churn, plan, region) with its own synthetic data and injected incidents."
- "Replace the rule-based Ask parser with an LLM call behind a feature flag; keep the offline parser as the fallback."
