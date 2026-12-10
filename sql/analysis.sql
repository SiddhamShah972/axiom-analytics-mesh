-- AXIOM SQL cross-checks (DuckDB). Run by python -m axiom_validate, which fills the {placeholders}
-- per dataset and compares every result with data/engine_results.json.
--   {csv}    path to data/<dataset>.csv        {cols}   the non-ground-truth columns (quoted, comma-separated)
--   {time}   time column                         {target} target column
--   {dim}    a dimension column                  {prior_start} {current_start} {end}  attribution windows

-- name: duplicates
-- Exact duplicate rows across every column except hidden ground-truth columns (prefix "_").
SELECT (SELECT COUNT(*) FROM read_csv_auto('{csv}', all_varchar = true))
     - (SELECT COUNT(*) FROM (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true))) AS duplicates;

-- name: daily_totals
-- Daily target totals after removing exact duplicates (what Sentinel hands to every agent).
WITH clean AS (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true))
SELECT CAST({time} AS DATE) AS day, SUM(CAST({target} AS DOUBLE)) AS total, COUNT(*) AS n_rows
FROM clean
WHERE {target} IS NOT NULL
GROUP BY 1
ORDER BY 1;

-- name: top_movers
-- Target by value of one dimension: the 28 days before the last 28, and the last 28.
WITH clean AS (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true))
SELECT {dim} AS value,
       SUM(CASE WHEN CAST({time} AS DATE) >= DATE '{prior_start}' AND CAST({time} AS DATE) < DATE '{current_start}' THEN CAST({target} AS DOUBLE) ELSE 0 END) AS prior,
       SUM(CASE WHEN CAST({time} AS DATE) >= DATE '{current_start}' AND CAST({time} AS DATE) <= DATE '{end}' THEN CAST({target} AS DOUBLE) ELSE 0 END) AS current,
       current - prior AS delta
FROM clean
GROUP BY 1
ORDER BY ABS(delta) DESC;

-- name: segment_shares
-- Share of the full-period target held by each value of a dimension.
WITH clean AS (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true))
SELECT {dim} AS value, SUM(CAST({target} AS DOUBLE)) AS total,
       SUM(CAST({target} AS DOUBLE)) / SUM(SUM(CAST({target} AS DOUBLE))) OVER () AS share
FROM clean
GROUP BY 1
ORDER BY total DESC;

-- name: tree_windows
-- KPI driver tree (SPEC §12.2): target, units, rows and distinct entities per window, by one dimension
-- ({dim} = 'all' for the totals). {units} and {entity} are 0 / NULL when the dataset has none.
WITH clean AS (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true)),
w AS (
  SELECT *, CASE WHEN CAST({time} AS DATE) BETWEEN DATE '{cmp_start}' AND DATE '{cmp_end}' THEN 'cmp'
                 WHEN CAST({time} AS DATE) BETWEEN DATE '{cur_start}' AND DATE '{cur_end}' THEN 'cur' END AS win
  FROM clean WHERE {target} IS NOT NULL
)
SELECT win, CAST({dim} AS VARCHAR) AS value, SUM(CAST({target} AS DOUBLE)) AS t, SUM(CAST({units} AS DOUBLE)) AS u,
       COUNT(*) AS r, COUNT(DISTINCT {entity}) AS e
FROM w WHERE win IS NOT NULL
GROUP BY 1, 2;

-- name: loop_daily
-- Closed loop (SPEC §12.4): daily target per control cell ({unit}) and whether the row belongs to the treated segment ({treated}).
WITH clean AS (SELECT DISTINCT {cols} FROM read_csv_auto('{csv}', all_varchar = true))
SELECT CAST({time} AS DATE) AS d, {unit} AS unit, ({treated}) AS treated, SUM(CAST({target} AS DOUBLE)) AS y
FROM clean
WHERE {target} IS NOT NULL AND CAST({time} AS DATE) BETWEEN DATE '{start}' AND DATE '{end}'
GROUP BY 1, 2, 3;

-- name: reconcile_totals
-- Reconciliation (SPEC §12.5): raw and de-duplicated row counts and target sums.
WITH raw AS (SELECT {cols} FROM read_csv_auto('{csv}', all_varchar = true)),
clean AS (SELECT DISTINCT * FROM raw)
SELECT (SELECT COUNT(*) FROM raw) AS rows_in, (SELECT SUM(TRY_CAST({target} AS DOUBLE)) FROM raw) AS sum_in,
       (SELECT COUNT(*) FROM clean) AS rows_out, (SELECT SUM(TRY_CAST({target} AS DOUBLE)) FROM clean) AS sum_out;
