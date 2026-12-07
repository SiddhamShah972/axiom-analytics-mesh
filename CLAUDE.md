# CLAUDE.md — instructions for building AXIOM

You are building **AXIOM — Autonomous Analytics Mesh**. The full product spec is `docs/SPEC.md`; the ordered milestones are `docs/BUILD_PLAN.md`. Read both before writing code. The README describes the pitch; do not change its claims unless the built product no longer supports them.

## Ground rules

- **Work milestone by milestone** from `docs/BUILD_PLAN.md`. At the end of each milestone: run tests, make sure they pass, commit with a clear message, and tick the milestone's checkbox in BUILD_PLAN.md.
- **No backend, no build step.** The app is static: `app/index.html` + `app/engine.js` + `app/ui.js`. No framework, no bundler. Plain ES2020. External libraries are not needed; if you truly need one, load a pinned UMD build from cdnjs.
- `engine.js` must run **both in the browser and in Node** (UMD wrapper: `module.exports` in Node, `window.AXIOM` in the browser). It must never touch the DOM. All UI lives in `ui.js`.
- **Determinism:** every random process uses the seeded RNG (`U.rng(seed)`). The same seed must give identical datasets and results — tests depend on it.
- **Honesty of numbers:** every figure shown in the UI must be computed from the data. Business impact formulas use editable assumptions that are visible in the UI. Never hard-code an outcome. Demo data is labelled as synthetic once per view.
- **Accuracy:** statistical functions get unit tests with known answers (e.g. OLS on a constructed dataset recovers its coefficients to 1e-6; SHA-256 matches Node's `crypto`). The Python validator must agree with the JS engine within the tolerances in SPEC §9.
- **Security:** treat all uploaded CSV values as text — use `textContent` or escape `& < > " '` before inserting into HTML/SVG. PII columns are masked before any agent other than Guardian sees them. No network calls from the app.
- **Performance:** a full mesh run on either demo dataset must finish in under 3 s in Node on a laptop. Run heavy work after first paint (`setTimeout`) and show a progress state.
- **Tests:** `npm test` runs `node --test tests/`. Keep the suite under 30 s.
- **Code style:** small pure functions, short names, comments only where the maths is non-obvious (cite the method, e.g. "fixed-share Hedge, Herbster & Warmuth 1998").

## Commands

```bash
npm test                         # node:test suite
node tests/smoke.js              # full mesh run on both datasets, prints summary + timing
npx serve app                    # local preview
python -m axiom_validate         # from python/ — cross-validation vs statsmodels/sklearn
node scripts/export-data.js      # writes data/retail.csv, data/bank.csv
```

## Definition of done (whole project)

Every acceptance criterion in SPEC §10 passes, README commands work from a clean clone, and the UI renders without console errors at 400 px, 720 px and 1280 px widths in light and dark mode.
