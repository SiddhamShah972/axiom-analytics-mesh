"""Cross-validate the AXIOM JavaScript engine (SPEC section 9).

Reads data/<dataset>.csv and data/engine_results.json (written by scripts/export-data.js), rebuilds
each statistic independently with statsmodels / scikit-learn / hashlib / DuckDB, prints a pass/fail
table and exits 1 if any check fails.
"""
from __future__ import annotations

import hashlib
import json
import math
import re
import sys
from pathlib import Path

import duckdb
import numpy as np
import pandas as pd
import statsmodels.api as sm
from sklearn.cluster import KMeans
from sklearn.ensemble import IsolationForest
from sklearn.metrics import silhouette_score
from statsmodels.tsa.holtwinters import ExponentialSmoothing

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "data"
SQL = ROOT / "sql" / "analysis.sql"

# Tolerances from SPEC section 9
TOL_BETA_REL = 1e-4
TOL_P_ABS = 1e-3
TOL_HW_PP = 0.015
TOL_IF_RECALL = 0.10
TOL_SIL = 0.05
TOL_MONEY = 0.005  # SQL vs engine sums: equal to the cent

rows_out: list[tuple] = []


def check(name: str, dataset: str, js, ref, diff, tol, ok, note: str = "") -> None:
    """ok=None records an informational row that does not count towards pass/fail."""
    rows_out.append((name, dataset, js, ref, diff, tol, "INFO" if ok is None else "PASS" if ok else "FAIL", note))


def fmt(x) -> str:
    if isinstance(x, (bool, np.bool_)):
        return str(bool(x))
    if isinstance(x, (int, np.integer)):
        return f"{int(x):,}"
    if isinstance(x, (float, np.floating)):
        x = float(x)
        if x == 0:
            return "0"
        if abs(x) < 1e-3 or abs(x) >= 1e6:
            return f"{x:.3e}"
        return f"{x:.6g}"
    return str(x)


# ---------------------------------------------------------------- data loading
def load_csv(name: str) -> pd.DataFrame:
    return pd.read_csv(DATA / f"{name}.csv", keep_default_na=True, dtype=str)


def cleaned(raw: pd.DataFrame, cfg: dict) -> pd.DataFrame:
    """Sentinel's view: exact duplicates removed (ignoring hidden '_' columns), typed values."""
    vis = [c for c in raw.columns if not c.startswith("_")]
    df = raw.drop_duplicates(subset=vis, keep="first").reset_index(drop=True)
    for c in vis:
        if c == cfg["time"]:
            continue
        num = pd.to_numeric(df[c], errors="coerce")
        if num.notna().sum() == df[c].notna().sum():  # every non-blank value is numeric
            df[c] = num
    df[cfg["time"]] = pd.to_datetime(df[cfg["time"]].str.slice(0, 10))
    return df


# ---------------------------------------------------------------- 1. OLS vs statsmodels
def check_ols(key: str, R: dict, df: pd.DataFrame) -> None:
    o = R["ols"]
    if not o:
        return
    rc, cfg = o["recipe"], R["config"]
    d = df.copy()
    # Sentinel median imputation, recomputed here and compared with the engine's value
    for col, imp in R["quality"]["imputed"].items():
        med = float(d[col].median())
        check(f"Sentinel median imputation ({col})", key, imp["value"], med, abs(med - imp["value"]), 0.051,
              abs(med - imp["value"]) <= 0.051, "engine rounds to 0.1")
        d[col] = d[col].fillna(imp["value"])
    d = d[d[cfg["target"]] > 0].reset_index(drop=True)
    t0 = pd.Timestamp(rc["t0"])
    cols: dict[str, np.ndarray] = {"intercept": np.ones(len(d))}
    for dim in rc["dims"]:
        levels = sorted(d[dim].astype(str).unique())
        for v in levels[1:]:
            cols[f"{dim}={v}"] = (d[dim].astype(str) == v).astype(float).to_numpy()
    dow = d[cfg["time"]].dt.dayofweek.to_numpy()  # Monday = 0, as U.dow
    for j, nm in enumerate(["Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], start=1):
        cols[f"dow={nm}"] = (dow == j).astype(float)
    if rc["fourier"]:
        doy = d[cfg["time"]].dt.dayofyear.to_numpy()
        for k in range(1, 5):
            a = 2 * math.pi * k * doy / 365.25
            cols[f"sin{k}"], cols[f"cos{k}"] = np.sin(a), np.cos(a)
    cols["trend"] = ((d[cfg["time"]] - t0).dt.days / rc["nDays"]).to_numpy()
    for drv in rc["drivers"]:
        x = d[drv["name"]].astype(float).to_numpy()
        cols[("log " if drv["log"] else "") + drv["name"]] = np.log(x) if drv["log"] else x
    missing = [n for n in o["names"] if n not in cols]
    check("OLS design columns rebuilt", key, len(o["names"]), len(o["names"]) - len(missing), len(missing), 0, not missing,
          ", ".join(missing[:3]))
    if missing:
        return
    X = np.column_stack([cols[n] for n in o["names"]])
    y = np.log(d[cfg["target"]].astype(float).to_numpy()) if rc["logTarget"] else d[cfg["target"]].to_numpy()
    fit = sm.OLS(y, X).fit()
    check("OLS n", key, o["n"], int(fit.nobs), abs(o["n"] - int(fit.nobs)), 0, o["n"] == int(fit.nobs))
    js_b, js_p = np.array(o["beta"]), np.array(o["p"])
    rel = np.abs(js_b - fit.params) / np.maximum(np.abs(fit.params), 1e-12)
    worst = int(np.argmax(rel))
    check("OLS coefficients (max relative diff)", key, js_b[worst], fit.params[worst], rel[worst], TOL_BETA_REL,
          bool(rel[worst] <= TOL_BETA_REL), f"worst: {o['names'][worst]}; {len(js_b)} terms")
    for drv in rc["drivers"]:
        nm = ("log " if drv["log"] else "") + drv["name"]
        j = o["names"].index(nm)
        check(f"OLS β {nm}", key, js_b[j], fit.params[j], rel[j], TOL_BETA_REL, bool(rel[j] <= TOL_BETA_REL))
    dp = np.abs(js_p - fit.pvalues)
    wp = int(np.argmax(dp))
    check("OLS p-values (max abs diff)", key, js_p[wp], fit.pvalues[wp], dp[wp], TOL_P_ABS, bool(dp[wp] <= TOL_P_ABS),
          f"worst: {o['names'][wp]}")
    check("OLS R²", key, o["r2"], fit.rsquared, abs(o["r2"] - fit.rsquared), 1e-6, abs(o["r2"] - fit.rsquared) <= 1e-6)


# ---------------------------------------------------------------- 2. Holt-Winters vs statsmodels
def wape(a: np.ndarray, f: np.ndarray) -> float:
    return float(np.sum(np.abs(a - f)) / max(1e-12, np.sum(np.abs(a))))


def hw_forecast(l: float, b: float, season: np.ndarray, phi: float, h: int, m: int) -> np.ndarray:
    """ETS forecast from final states: l + (phi + ... + phi^k) b + the latest seasonal state for that weekday.
    season[j] is the state for observation n + j (mod m)."""
    damp = np.cumsum(phi ** np.arange(1, h + 1))
    return l + damp * b + np.array([season[k % m] for k in range(h)])


def robust_hw(y: np.ndarray, hw: dict, p: dict) -> np.ndarray:
    """Huber-robust Holt-Winters (Gelper, Fried & Croux 2010), written from the paper: the one-step error is
    clipped at k robust scales; the scale follows sigma^2 <- 0.1 rho(e) + 0.9 sigma^2 and starts from the MAD
    of the first two seasons' residuals around the initial level + season."""
    m, phi, k = hw["m"], hw["phi"], p["k"]
    l, b, s = hw["init"]["level"], hw["init"]["trend"], np.array(hw["init"]["seasonal"], dtype=float)
    r0 = y[:2 * m] - (l + s[np.arange(2 * m) % m])
    sig = 1.4826 * np.median(np.abs(r0 - np.median(r0)))
    for t, yt in enumerate(y):
        i = t % m
        e = yt - (l + phi * b + s[i])
        e = float(np.clip(e / sig, -k, k)) * sig
        sig = np.sqrt(0.1 * e * e + 0.9 * sig * sig)
        l1 = l + phi * b + p["alpha"] * e
        b = phi * b + p["beta"] * (l1 - l - phi * b)
        s[i] += p["gamma"] * e
        l = l1
    n = len(y)
    return hw_forecast(l, b, np.array([s[(n + j) % m] for j in range(m)]), phi, hw["h"], m)


def check_hw(key: str, R: dict) -> None:
    hw = R["holtWinters"]
    if not hw:
        return
    y = np.array(R["daily"]["target"], dtype=float)
    end, h, m, phi = hw["end"], hw["h"], hw["m"], hw["phi"]
    yt, ya = y[:end], y[end:end + h]
    # (a) exact: the classic recursion with the engine's parameters and starting values, run by statsmodels
    c = hw["classic"]
    sm = ExponentialSmoothing(yt, trend="add", damped_trend=True, seasonal="add", seasonal_periods=m,
                              initialization_method="known", initial_level=hw["init"]["level"],
                              initial_trend=hw["init"]["trend"], initial_seasonal=np.array(hw["init"]["seasonal"]))
    r = sm.fit(smoothing_level=c["alpha"], smoothing_trend=c["beta"], smoothing_seasonal=c["gamma"],
               damping_trend=phi, optimized=False)
    # statsmodels' own forecast() reuses the pre-update seasonal state at horizons m, 2m, ...; build the ETS
    # forecast from its final level, trend and seasonal states instead (docs/DECISIONS.md).
    ref = hw_forecast(r.level[-1], r.trend[-1], np.asarray(r.season[-m:]), phi, h, m)
    rel = float(np.max(np.abs(ref - np.array(c["forecast"])) / np.abs(ref)))
    check("Holt-Winters = statsmodels, fixed params", key, "", "", rel, 1e-9, rel <= 1e-9,
          f"max rel. forecast diff; α={c['alpha']} β={c['beta']} γ={c['gamma']} φ={phi}")
    # (b) the robust update Oracle uses, re-implemented independently
    rb = hw["robust"]
    rel = float(np.max(np.abs(robust_hw(yt, hw, rb) - np.array(rb["forecast"])) / np.abs(np.array(rb["forecast"]))))
    check("Robust Holt-Winters (Huber k=2) reproduces", key, "", "", rel, 1e-9, rel <= 1e-9, "independent numpy implementation")
    # (c) accuracy vs statsmodels' optimised fit: the engine may not be more than 1.5 pp worse (SPEC §9)
    opt = ExponentialSmoothing(yt, trend="add", damped_trend=True, seasonal="add", seasonal_periods=m,
                               initialization_method="estimated").fit(optimized=True)
    ref_w = wape(ya, opt.forecast(h))
    p = opt.params
    diff = hw["wapeB"] - ref_w
    note = (f"engine {'better' if diff < 0 else 'worse'} by {abs(diff) * 100:.2f} pp; statsmodels α={p['smoothing_level']:.2f} "
            f"β={p['smoothing_trend']:.2f} γ={p['smoothing_seasonal']:.2f} φ={p['damping_trend']:.3f}")
    check("Holt-Winters fold-B WAPE vs statsmodels", key, hw["wapeB"], ref_w, diff, TOL_HW_PP, diff <= TOL_HW_PP, note)
    # (d) the robust forecast is the one Oracle scored
    own = wape(ya, np.array(rb["forecast"]))
    check("Holt-Winters reported WAPE reproduces", key, hw["wapeB"], own, abs(own - hw["wapeB"]), 1e-9, abs(own - hw["wapeB"]) <= 1e-9)


# ---------------------------------------------------------------- 3. Isolation forest vs scikit-learn
def check_iforest(key: str, R: dict, df: pd.DataFrame) -> None:
    f = R["iforest"]
    if not f or f["kind"] != "fraud":
        return
    cfg = R["config"]
    feats, names = [], []
    for c in df.columns:
        if c.startswith("_") or c == cfg["time"] or c in R["piiColumns"] or not pd.api.types.is_numeric_dtype(df[c]):
            continue
        x = df[c].fillna(0).astype(float).to_numpy()
        if np.all(x == x[0]):
            continue
        m = x.mean()
        m2, m3 = np.mean((x - m) ** 2), np.mean((x - m) ** 3)
        skew = m3 / m2 ** 1.5 if m2 > 0 else 0.0  # population skewness, as U.skew
        lg = bool(np.all(x >= 0) and skew > 1)
        feats.append(np.log1p(x) if lg else x)
        names.append(("log1p " if lg else "") + c)
    for dim in cfg["dims"]:
        freq = df[dim].map(df[dim].value_counts()) / len(df)
        feats.append(-np.log(freq.to_numpy(dtype=float)))
        names.append("freq " + dim)
    check("Isolation-forest features rebuilt", key, ", ".join(f["features"]), ", ".join(names), "", "equal",
          names == f["features"])
    X = np.column_stack(feats)
    lab = df["_truth"].fillna("").map(lambda t: 1 if t and t not in f["segmentTruthIds"] else 0).to_numpy()
    k = f["nFlagged"]
    recalls = []
    for seed in range(5):
        forest = IsolationForest(n_estimators=f["trees"], max_samples=f["sample"], random_state=seed).fit(X)
        flagged = np.zeros(len(X), dtype=int)
        flagged[np.argsort(forest.score_samples(X))[:k]] = 1  # lowest score = most anomalous
        recalls.append(float((flagged & lab).sum() / lab.sum()))
    ref = float(np.mean(recalls))
    check("Isolation-forest positives", key, f["positives"], int(lab.sum()), abs(f["positives"] - int(lab.sum())), 0,
          f["positives"] == int(lab.sum()))
    diff = abs(ref - f["recall"])
    check("Isolation-forest recall", key, f["recall"], ref, diff, TOL_IF_RECALL, diff <= TOL_IF_RECALL,
          f"sklearn mean of 5 seeds (min {min(recalls):.3f}, max {max(recalls):.3f}); top {k} rows")


# ---------------------------------------------------------------- 4. k-means silhouette vs scikit-learn
def check_segments(key: str, R: dict) -> None:
    s = R["segments"]
    if not s:
        return
    Z, lab = np.array(s["Z"]), np.array(s["labels"])
    idx = np.array(s["sampleIdx"]) if s["sampleIdx"] else np.arange(len(Z))
    same = float(silhouette_score(Z[idx], lab[idx]))
    check("Silhouette of the engine's clusters", key, s["silhouette"], same, abs(same - s["silhouette"]), 1e-9,
          abs(same - s["silhouette"]) <= 1e-9, "sklearn silhouette_score, same labels")
    km = KMeans(n_clusters=s["k"], n_init=10, random_state=0).fit(Z)
    ref = float(silhouette_score(Z[idx], km.labels_[idx]))
    diff = abs(ref - s["silhouette"])
    check(f"k-means silhouette at k={s['k']}", key, s["silhouette"], ref, diff, TOL_SIL, diff <= TOL_SIL,
          f"sklearn KMeans(n_init=10); n={len(Z)}" + (f", sample {len(idx)}" if len(idx) < len(Z) else ""))


# ---------------------------------------------------------------- 5. audit chain vs hashlib
def check_audit(key: str, R: dict) -> None:
    prev, bad = "0" * 64, None
    for e in R["audit"]:
        payload = "|".join([e["prev"], str(e["i"]), e["ts"], e["actor"], e["action"], e["detail"]])
        h = hashlib.sha256(payload.encode("utf-8")).hexdigest()
        if e["prev"] != prev or h != e["hash"]:
            bad = e["i"]
            break
        prev = e["hash"]
    n = len(R["audit"])
    check("SHA-256 audit chain", key, f"{n} entries", "intact" if bad is None else f"broken at #{bad}", "", "all", bad is None,
          "hashlib.sha256 over prev|i|ts|actor|action|detail")


# ---------------------------------------------------------------- 6. DuckDB SQL vs engine aggregates
def sql_queries() -> dict[str, str]:
    text = SQL.read_text(encoding="utf-8")
    out, name, buf = {}, None, []
    for line in text.splitlines():
        m = re.match(r"--\s*name:\s*(\w+)", line)
        if m:
            if name:
                out[name] = "\n".join(buf)
            name, buf = m.group(1), []
        elif name and not line.strip().startswith("--"):
            buf.append(line)
    if name:
        out[name] = "\n".join(buf)
    return out


def q_ident(c: str) -> str:
    return '"' + c.replace('"', '""') + '"'


def check_sql(key: str, R: dict, raw: pd.DataFrame) -> None:
    Q, cfg = sql_queries(), R["config"]
    con = duckdb.connect()
    base = {
        "csv": str(DATA / f"{key}.csv").replace("'", "''"),
        "cols": ", ".join(q_ident(c) for c in raw.columns if not c.startswith("_")),
        "time": q_ident(cfg["time"]),
        "target": q_ident(cfg["target"]),
    }
    run = lambda name, **kw: con.execute(Q[name].format(**{**base, **kw})).df()

    dups = int(run("duplicates")["duplicates"][0])
    js = R["quality"]["duplicates"]
    check("SQL duplicate rows", key, js, dups, abs(js - dups), 0, js == dups)

    rc = run("reconcile_totals").iloc[0]
    q = R["quality"]
    if "sumOut" in q:
        d_sum = max(abs(float(rc["sum_in"]) - q["sumIn"]), abs(float(rc["sum_out"]) - q["sumOut"]), abs(float(rc["sum_in"]) - float(rc["sum_out"]) - q["sumDuplicates"] - q["sumDropped"]))
        ok = int(rc["rows_in"]) == q["rowsIn"] and int(rc["rows_out"]) == q["rowsOut"] + 0 and d_sum <= TOL_MONEY and R["reconciliation"]["ok"]
        check("SQL reconciliation (rows and target sums)", key, f"{q['rowsIn']} → {q['rowsOut']} rows", f"{int(rc['rows_in'])} → {int(rc['rows_out'])} rows", d_sum, TOL_MONEY, ok,
              "Σ raw − Σ duplicates − Σ dropped = Σ clean")

    daily = run("daily_totals")
    eng = pd.DataFrame({"day": pd.to_datetime(R["daily"]["dates"]), "total": R["daily"]["target"], "n_rows": R["daily"]["rows"]})
    m = eng.merge(daily.assign(day=pd.to_datetime(daily["day"])), on="day", how="left", suffixes=("_js", "_sql")).fillna(0)
    d_tot = float(np.max(np.abs(m["total_js"] - m["total_sql"])))
    d_n = int(np.max(np.abs(m["n_rows_js"] - m["n_rows_sql"])))
    check("SQL daily totals", key, f"{len(eng)} days", f"{len(daily)} days with rows", d_tot, TOL_MONEY,
          d_tot <= TOL_MONEY and len(daily) <= len(eng), f"max |Δ| over days; row counts max |Δ| {d_n}")
    check("SQL daily row counts", key, int(eng["n_rows"].sum()), int(daily["n_rows"].sum()), d_n, 0, d_n == 0)

    at = R["attribution"]
    if at:
        worst = 0.0
        for dim, vals in at["byDim"].items():
            mv = run("top_movers", dim=q_ident(dim), prior_start=at["priorStart"], current_start=at["currentStart"], end=at["end"])
            mv = mv.set_index(mv["value"].astype(str))
            for v in vals:
                r = mv.loc[str(v["value"])]
                worst = max(worst, abs(r["prior"] - v["prior"]), abs(r["current"] - v["current"]))
        check("SQL top movers (last 28 vs prior 28)", key, f"{len(at['byDim'])} dims", "DuckDB", worst, TOL_MONEY,
              worst <= TOL_MONEY, f"windows {at['priorStart']} / {at['currentStart']} → {at['end']}")

    worst, n = 0.0, 0
    for dim, totals in R["daily"]["dimTotals"].items():
        sh = run("segment_shares", dim=q_ident(dim)).set_index("value")
        grand = sum(totals.values())
        for v, t in totals.items():
            r = sh.loc[str(v)]
            worst = max(worst, abs(r["total"] - t), abs(r["share"] - t / grand) * grand)
            n += 1
    check("SQL segment shares", key, f"{n} segments", "DuckDB", worst, TOL_MONEY, worst <= TOL_MONEY,
          "totals and shares by every dimension")


# ---------------------------------------------------------------- KPI driver tree (SPEC §12.2)
def lmdi(chain: list, a0: dict, a1: dict) -> dict:
    """LMDI-I leaf effects (Ang 2004) written from the paper; missing or non-positive cells go to the first leaf."""
    def fx(a):
        return {"E": a["e"], "RE": a["r"] / a["e"] if a["e"] else 0, "R": a["r"], "UR": a["u"] / a["r"] if a["r"] else 0,
                "P": a["t"] / a["u"] if a["u"] else 0, "TR": a["t"] / a["r"] if a["r"] else 0}
    x0, x1 = fx(a0), fx(a1)
    if not (a0["t"] > 0 and a1["t"] > 0 and all(x0[k] > 0 and x1[k] > 0 for k in chain)):
        return {k: (a1["t"] - a0["t"] if i == 0 else 0.0) for i, k in enumerate(chain)}
    L = a0["t"] if abs(a1["t"] - a0["t"]) < 1e-12 * max(abs(a0["t"]), 1) else (a1["t"] - a0["t"]) / (np.log(a1["t"]) - np.log(a0["t"]))
    return {k: L * np.log(x1[k] / x0[k]) for k in chain}


def check_tree(key: str, R: dict, raw: pd.DataFrame) -> None:
    tr = R.get("tree")
    if not tr:
        return
    Q, cfg = sql_queries(), R["config"]
    con = duckdb.connect()
    kw = {"csv": str(DATA / f"{key}.csv").replace("'", "''"), "cols": ", ".join(q_ident(c) for c in raw.columns if not c.startswith("_")),
          "time": q_ident(cfg["time"]), "target": q_ident(cfg["target"]), "units": q_ident(tr["units"]) if tr["units"] else "0",
          "entity": q_ident(tr["entity"]) if tr["entity"] else "NULL", "cmp_start": tr["cmp"][0], "cmp_end": tr["cmp"][1], "cur_start": tr["cur"][0], "cur_end": tr["cur"][1]}
    run = lambda dim: con.execute(Q["tree_windows"].format(**kw, dim=dim)).df()
    row = lambda df, win, v: df[(df["win"] == win) & (df["value"] == v)].iloc[0]
    as_tot = lambda r: {"t": float(r["t"]), "u": float(r["u"]), "r": int(r["r"]), "e": int(r["e"])}
    allw = run("'all'")
    s0, s1 = as_tot(row(allw, "cmp", "all")), as_tot(row(allw, "cur", "all"))
    worst = max(abs(s0["t"] - tr["totals"]["cmp"]["t"]), abs(s1["t"] - tr["totals"]["cur"]["t"]), abs(s0["u"] - tr["totals"]["cmp"]["u"]), abs(s1["u"] - tr["totals"]["cur"]["u"]),
                abs(s0["r"] - tr["totals"]["cmp"]["r"]), abs(s1["r"] - tr["totals"]["cur"]["r"]), abs(s0["e"] - tr["totals"]["cmp"]["e"]), abs(s1["e"] - tr["totals"]["cur"]["e"]))
    seg_worst, n = 0.0, 0
    eff_worst = 0.0
    for d, b in tr["byDim"].items():
        df = run(q_ident(d))
        for g, v in enumerate(b["levels"]):
            for win, eng in (("cmp", b["cmp"][g]), ("cur", b["cur"][g])):
                m = df[(df["win"] == win) & (df["value"] == str(v))]
                t = as_tot(m.iloc[0]) if len(m) else {"t": 0.0, "u": 0.0, "r": 0, "e": 0}
                seg_worst = max(seg_worst, abs(t["t"] - eng["t"]), abs(t["u"] - eng["u"]), abs(t["r"] - eng["r"]), abs(t["e"] - eng["e"]))
                n += 1
        # LMDI from the SQL totals, grouped into volume and average-value cells as the engine reports them
        for c in b["cells"]:
            g = b["levels"].index(c["value"])
            m0, m1 = df[(df["win"] == "cmp") & (df["value"] == str(c["value"]))], df[(df["win"] == "cur") & (df["value"] == str(c["value"]))]
            z = {"t": 0.0, "u": 0.0, "r": 0, "e": 0}
            eff = lmdi(tr["chain"], as_tot(m0.iloc[0]) if len(m0) else z, as_tot(m1.iloc[0]) if len(m1) else z)
            avg = "P" if "P" in tr["chain"] else "TR"
            mine = eff[avg] if c["factor"] == avg else sum(v for k, v in eff.items() if k != avg)
            eff_worst = max(eff_worst, abs(mine - c["effect"]))
    check("SQL driver-tree window totals", key, f"{tr['cmp'][0]}…{tr['cur'][1]}", "DuckDB", worst, TOL_MONEY, worst <= TOL_MONEY, "target, units, rows, distinct entities")
    check("SQL driver-tree segment totals", key, f"{n} segment-windows", "DuckDB", seg_worst, TOL_MONEY, seg_worst <= TOL_MONEY, "every dimension, both windows")
    leaf = lmdi(tr["chain"], s0, s1)
    lw = max(abs(leaf[k] - tr["leafEffects"][k]) for k in tr["chain"])
    check("LMDI leaf effects (numpy, from SQL totals)", key, f"Δ {tr['delta']:,.0f}", f"Σ {sum(leaf.values()):,.0f}", lw, TOL_MONEY, lw <= TOL_MONEY and abs(sum(leaf.values()) - tr["delta"]) <= TOL_MONEY, " · ".join(tr["chain"]))
    check("LMDI segment effects (numpy, from SQL totals)", key, "", "", eff_worst, TOL_MONEY, eff_worst <= TOL_MONEY, "volume and average-value cells, every dimension")


def check_loop(key: str, R: dict, raw: pd.DataFrame) -> None:
    """Closed loop (SPEC §12.4): synthetic control with scipy SLSQP and DiD with statsmodels HAC, rebuilt from the CSV."""
    L = R.get("loop")
    if not L:
        return
    from scipy.optimize import minimize
    Q, cfg = sql_queries(), R["config"]
    lit = lambda v: "'" + str(v).replace("'", "''") + "'"
    kw = {"csv": str(DATA / f"{key}.csv").replace("'", "''"), "cols": ", ".join(q_ident(c) for c in raw.columns if not c.startswith("_")),
          "time": q_ident(cfg["time"]), "target": q_ident(cfg["target"]), "start": L["preStart"], "end": L["postEnd"],
          "unit": "concat_ws('|', " + ", ".join("CAST(" + q_ident(d) + " AS VARCHAR)" for d in L["unitDims"]) + ")",
          "treated": " AND ".join(q_ident(d) + " = " + lit(v) for d, v in L["keys"].items())}
    df = duckdb.connect().execute(Q["loop_daily"].format(**kw)).df()
    d0 = pd.Timestamp(L["preStart"]); nPre, nW = L["nPre"], L["nPre"] + L["nPost"]
    df["day"] = (pd.to_datetime(df["d"]) - d0).dt.days
    df["w"] = df["day"] // 7
    tre = df[df["treated"]].groupby("w")["y"].sum().reindex(range(nW), fill_value=0.0).to_numpy()
    touched = set(df[df["treated"]]["unit"])
    cells = df[~df["treated"] & ~df["unit"].isin(touched)].pivot_table(index="w", columns="unit", values="y", aggfunc="sum").reindex(range(nW)).fillna(0.0)
    keep = [c for c in cells.columns if (cells[c].iloc[:nPre] > 0).all()]
    keep = sorted(keep, key=lambda c: -cells[c].sum())[: L["maxUnits"]]
    idx = lambda a: a / a[:nPre].mean()
    x1, X = idx(tre), np.column_stack([idx(cells[c].to_numpy()) for c in keep])

    def fit(y, Xs):
        J = Xs.shape[1]
        res = minimize(lambda w: np.sum((y[:nPre] - Xs[:nPre] @ w) ** 2), np.full(J, 1 / J), jac=lambda w: -2 * Xs[:nPre].T @ (y[:nPre] - Xs[:nPre] @ w),
                       bounds=[(0, 1)] * J, constraints=[{"type": "eq", "fun": lambda w: w.sum() - 1}], method="SLSQP", options={"ftol": 1e-12, "maxiter": 500})
        syn = Xs @ res.x
        pre, post = np.sqrt(np.mean((y[:nPre] - syn[:nPre]) ** 2)), np.sqrt(np.mean((y[nPre:] - syn[nPre:]) ** 2))
        return res.x, y[nPre:].sum() / syn[nPre:].sum() - 1, post / max(pre, 1e-9)

    w, eff, ratio = fit(x1, X)
    ratios = [fit(X[:, j], np.delete(X, j, axis=1))[2] for j in range(X.shape[1])]
    p = (1 + sum(r >= ratio for r in ratios)) / (1 + len(ratios))
    check("Synthetic control effect (scipy SLSQP)", key, f"{L['sc']['effect']:+.4f}", f"{eff:+.4f}", abs(eff - L["sc"]["effect"]), 0.005,
          abs(eff - L["sc"]["effect"]) <= 0.005 and len(keep) == L["sc"]["placebos"], f"{' · '.join(f'{k}={v}' for k, v in L['keys'].items())} from {L['date']}; {len(keep)} donor cells")
    check("Synthetic control placebo p", key, f"{L['sc']['p']:.3f}", f"{p:.3f}", abs(p - L["sc"]["p"]), 1 / (1 + len(ratios)) + 1e-9,
          abs(p - L["sc"]["p"]) <= 1 / (1 + len(ratios)) + 1e-9, "within one placebo rank")
    # DiD: daily log ratio treated / control on a post dummy, Newey-West (Bartlett, lag 7, no small-sample correction)
    day = df.groupby(["day", "treated"])["y"].sum().unstack(fill_value=0.0)
    day = day[(day[True] > 0) & (day[False] > 0)]
    t0 = (pd.Timestamp(L["date"]) - d0).days
    y = np.log(day[True] / day[False]).to_numpy(); Xd = sm.add_constant((day.index.to_numpy() >= t0).astype(float))
    hac = sm.OLS(y, Xd).fit(cov_type="HAC", cov_kwds={"maxlags": 7, "use_correction": False})
    db, dse = abs(hac.params[1] - L["did"]["beta"]), abs(hac.bse[1] - L["did"]["se"]) / hac.bse[1]
    check("DiD with Newey-West SE (statsmodels HAC)", key, f"β {L['did']['beta']:+.6f} se {L['did']['se']:.6f}", f"β {hac.params[1]:+.6f} se {hac.bse[1]:.6f}",
          max(db, dse), 1e-5, db <= 1e-5 and dse <= 1e-4 and len(y) == L["did"]["n"], f"{len(y)} days, lag 7")


# ---------------------------------------------------------------- main
def main() -> int:
    res_path = DATA / "engine_results.json"
    if not res_path.exists():
        print("data/engine_results.json not found: run `node scripts/export-data.js` from the repo root first.")
        return 1
    res = json.loads(res_path.read_text(encoding="utf-8"))
    for key, R in res["datasets"].items():
        raw = load_csv(key)
        df = cleaned(raw, R["config"])
        check("Rows after Sentinel dedup", key, R["quality"]["rowsOut"], len(df), abs(R["quality"]["rowsOut"] - len(df)), 0,
              R["quality"]["rowsOut"] == len(df))
        for fn in (lambda: check_ols(key, R, df), lambda: check_hw(key, R), lambda: check_iforest(key, R, df),
                   lambda: check_segments(key, R), lambda: check_audit(key, R), lambda: check_sql(key, R, raw),
                   lambda: check_tree(key, R, raw), lambda: check_loop(key, R, raw)):
            try:
                fn()
            except Exception as e:  # a crash is a failed check, not a silent pass
                check("check crashed", key, "", "", "", "", False, f"{type(e).__name__}: {e}")

    head = ("Check", "Dataset", "JS engine", "Reference", "|Δ|", "Tolerance", "Result", "Note")
    table = [head] + [tuple(fmt(c) if i in (2, 3, 4, 5) else str(c) for i, c in enumerate(r)) for r in rows_out]
    w = [min(46, max(len(r[i]) for r in table)) for i in range(7)]
    line = lambda r: "  ".join(r[i][:w[i]].ljust(w[i]) for i in range(7)) + "  " + r[7]
    print("AXIOM cross-validation (engine " + res.get("version", "?") + ")\n")
    print(line(table[0]))
    print("  ".join("-" * x for x in w))
    for r in table[1:]:
        print(line(r))
    fails = sum(1 for r in rows_out if r[6] == "FAIL")
    infos = sum(1 for r in rows_out if r[6] == "INFO")
    print(f"\n{len(rows_out) - fails - infos} passed, {fails} failed, {infos} informational")
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(main())
