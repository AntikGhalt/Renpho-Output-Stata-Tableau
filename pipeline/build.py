"""Write site/data.json, the only file the website reads."""
import json
from itertools import product
from pathlib import Path

import numpy as np

from . import measures as m

# Three ways of measuring the shoulders are in the data, in cm:
#   47-49  straight across, until December 2022
#   57-59  across, with the tape rounded behind the shoulders, 2023
#   127    all the way around, from December 2026
# Older values are turned into the last way. On 28 Dec 2026 the second way gave
# about 59 where the third gave 127.3. The first way was never taken together
# with another, so it is joined to the second through the chest: shoulders are
# assumed to have changed like the chest from 18 Dec 2022 (49 cm, chest 108.5)
# to 9 Mar 2023 (58 cm, chest 110).
ROUNDED = 127.3 / 59
STRAIGHT = 58 * ROUNDED * (108.5 / 110) / 49
OUT = Path(__file__).resolve().parent.parent / "site" / "data.json"


def _points(frame, date="date", value="weight_kg"):
    return [[d.strftime("%Y-%m-%d"), round(float(v), 2)]
            for d, v in zip(frame[date], frame[value]) if v == v]


def tape(girths):
    """Each site as [date, cm] pairs, leaving out sites not measured that day.

    Several sessions on one day count as one: the last value of each site wins,
    because later sessions add the missing sites or correct the earlier ones.
    """
    days = girths.assign(date=girths["datetime"].dt.normalize()).drop(columns="datetime") \
        .groupby("date").last().reset_index()
    if "shoulders" in days:
        old = days["shoulders"] < 80
        days["shoulders_old"] = days["shoulders"].where(old)
        factor = days["shoulders"].lt(53).map({True: STRAIGHT, False: ROUNDED})
        days["shoulders"] = days["shoulders"].where(~old, (days["shoulders"] * factor).round())
    # Paolo's "Custom" site lies under the abdomen and over the buttocks.
    days = days.rename(columns={"custom": "high_hip"})
    days = days.drop(columns=[c for c in days if c in FOLDS])
    out = {site: _points(days, "date", site) for site in days.columns[1:]}
    return {site: points for site, points in out.items() if points}


FOLDS = {"custom_1": "abdomen", "custom_2": "arm", "custom_3": "thigh"}


def folds(girths, typed):
    """Skinfold thickness by site: {site: [[session, cm, source, day taken]]}.

    Values come from data/thickness.csv, and from the app when they are saved
    there as Custom 1, 2 and 3. Each belongs to the closest tape session within
    a month, because the thickness and the tape are read together.
    """
    rows = [(r.date, site, getattr(r, site), r.source) for r in typed.itertuples() for site in FOLDS.values()]
    for column, site in FOLDS.items():
        if column in girths:
            rows += [(d.normalize(), site, v, "measured") for d, v in zip(girths["datetime"], girths[column]) if 0 < v < 12]
    tape_days = girths.loc[girths[[c for c in girths if c != "datetime" and c not in FOLDS]].notna().any(axis=1), "datetime"]
    sessions = sorted(set(tape_days.dt.normalize()))
    out = {}
    for day, site, value, source in sorted(rows, key=lambda r: r[0]):
        near = min(sessions, key=lambda s: abs(s - day), default=None)
        if value == value and near is not None and abs((near - day).days) <= 31:
            out.setdefault(site, {})[near.strftime("%Y-%m-%d")] = [round(float(value), 2), source, day.strftime("%Y-%m-%d")]
    return {site: [[d, *v] for d, v in days.items()] for site, days in out.items()}


def smooth(points, start="2018-10-01"):
    """A smoothing spline through the weekly lows, one value for each week.

    The curve is the one that balances closeness to the data and bending
    (a discrete cubic smoothing spline). How much it may bend is chosen by
    predicting blocks of eight weeks that are left out in turn, so that it
    follows the bulks and cuts but not the noise of single weeks.
    """
    data = [(np.datetime64(d), v) for d, v in points if d >= start]
    if len(data) < 60:
        return []
    first = data[0][0]
    week = np.array([(d - first).astype(int) // 7 for d, _ in data])
    kg = np.array([v for _, v in data])
    n = week.max() + 1
    bend = np.diff(np.eye(n), 2, axis=0)
    bend = bend.T @ bend

    def curve(use, stiff):
        w = np.bincount(week[use], minlength=n).astype(float)
        return np.linalg.solve(np.diag(w) + stiff * bend, np.bincount(week[use], kg[use], n))

    block = (week // 8) % 6
    def error(stiff):
        return sum(((curve(block != b, stiff)[week[block == b]] - kg[block == b]) ** 2).sum() for b in range(6))

    best = min([10., 30, 100, 300, 1000, 3000, 10000], key=error)
    fit = curve(np.ones(len(week), bool), best)
    return [[str(first + np.timedelta64(7 * i, "D")), round(float(fit[i]), 2)] for i in range(n)]


AHEAD = 24                                          # months of forecast


def simple_model(points, start="2018-10-01", ahead=AHEAD):
    """A straight trend plus one yearly wave, fitted to the month means.

    Four numbers describe all the months. The standard errors allow for the
    fact that neighbouring months resemble each other (Newey-West, 12 lags).
    Each point is [month, fitted, half width of the 95% interval]. The forecast
    has the half width for the mean of a single month, so it is wider.
    """
    points = [p for p in points if p[0] >= start]
    if len(points) < 24:
        return {}
    days = np.array([np.datetime64(d) for d, _ in points])
    y = np.array([v for _, v in points])

    def terms(days):
        angle = 2 * np.pi * (days.astype("datetime64[M]").astype(int) % 12) / 12
        return np.stack([np.ones(len(days)), (days - first).astype(int) / 365.25, np.cos(angle), np.sin(angle)], axis=1)

    first = days[0]
    x = terms(days)
    inverse = np.linalg.inv(x.T @ x)
    b = inverse @ x.T @ y
    rest = y - x @ b
    score = x * rest[:, None]
    meat = score.T @ score
    for lag in range(1, 13):
        cross = score[lag:].T @ score[:-lag]
        meat += (1 - lag / 13) * (cross + cross.T)
    cov = inverse @ meat @ inverse * len(y) / (len(y) - x.shape[1])
    half = 1.96 * np.sqrt(np.einsum("ij,jk,ik->i", x, cov, x))
    later = (days[-1].astype("datetime64[M]") + np.arange(0, ahead + 1)).astype("datetime64[D]")
    fx = terms(later)
    wide = 1.96 * np.sqrt(np.einsum("ij,jk,ik->i", fx, cov, fx) + (rest ** 2).sum() / (len(y) - x.shape[1]))
    return {
        "points": [[d, round(float(f), 2), round(float(h), 2)] for (d, _), f, h in zip(points, x @ b, half)],
        "forecast": [[str(d), round(float(f), 2), round(float(h), 2)] for d, f, h in zip(later, fx @ b, wide)],
        "per_year": round(float(b[1]), 2), "per_year_ci": round(float(1.96 * cov[1, 1] ** .5), 2),
        "swing": round(float(2 * np.hypot(b[2], b[3])), 1),
        "r2": round(float(1 - rest.var() / y.var()), 2), "typical_error": round(float((rest ** 2).mean() ** .5), 1),
    }


def adaptive_model(points, start="2018-10-01", ahead=AHEAD):
    """A Bayesian model that lets recent weights count most.

    Weight is the sum of a trend whose slope changes slowly, a yearly wave, a
    cycle of bulks and cuts that lasts for months and fades, and a short
    deviation of some weeks (a Gaussian process on the weekly minimums). Only
    the first three are the line, so what is short stays outside it. How strong
    and how long the parts are is not fixed: every combination in the grid is
    tried, and the results are averaged by how well each explains the data.

    "points" is [week, line, half width of its 95% interval]. "forecast" is
    [day, expected weight, half width for the weight of a single week].
    """
    points = [p for p in points if p[0] >= start]
    if len(points) < 60:
        return {}
    first = np.datetime64(points[0][0])
    t = np.array([(np.datetime64(d) - first).astype(int) for d, _ in points]) / 365.25
    y = np.array([v for _, v in points])
    mean, past = y.mean(), len(np.arange(0, t[-1] - .001, 7 / 365.25)) + 1
    grid = np.concatenate([np.arange(0, t[-1] - .001, 7 / 365.25), [t[-1]], t[-1] + np.arange(0, ahead * 2 + 1) / 24])

    def cov(a, b):
        gap, low = np.abs(np.subtract.outer(a, b)), np.minimum.outer(a, b)
        ea, eb = np.exp(-a)[:, None], np.exp(-b)[None, :]
        fixed = 100 + 4 * np.multiply.outer(a, b) + np.cos(2 * np.pi * gap)
        return fixed + (2 * low - 2 + 2 * ea + 2 * eb - np.exp(-gap) - ea * eb) / 2, gap

    def fade(gap, length):
        r = np.sqrt(3) * gap / length
        return (1 + r) * np.exp(-r)

    (seen, near), (cross, far) = cov(t, t), cov(t, grid)
    own = np.diag(cov(grid, grid)[0])
    fits = []
    for cycle, length, short, weeks, noise in product([1.5, 2.2], [.6, .9], [.8, 1.2], [.08, .12], [.4, .5]):
        root = np.linalg.cholesky(seen + cycle ** 2 * fade(near, length) + short ** 2 * fade(near, weeks) + noise ** 2 * np.eye(len(t)))
        z = np.linalg.solve(root, y - mean)
        line = cross + cycle ** 2 * fade(far, length)
        line[:, past:] += short ** 2 * fade(far[:, past:], weeks)      # the forecast starts from the latest weight
        v = np.linalg.solve(root, line)
        spread = own + cycle ** 2 - (v ** 2).sum(axis=0)
        spread[past:] += short ** 2 + noise ** 2
        fits.append((-z @ z / 2 - np.log(np.diag(root)).sum(), mean + v.T @ z, spread))
    score = np.array([f[0] for f in fits])
    weight = np.exp(score - score.max())
    weight /= weight.sum()
    each = np.array([f[1] for f in fits])
    middle = weight @ each
    half = 1.96 * np.sqrt(weight @ (np.array([f[2] for f in fits]) + (each - middle) ** 2))
    day = lambda x: str(first + np.timedelta64(round(x * 365.25), "D"))
    rows = [[day(g), round(float(m), 2), round(float(h), 2)] for g, m, h in zip(grid, middle, half)]
    return {"points": rows[:past], "forecast": rows[past:]}


def past_forecasts(weeks, months, ahead=AHEAD):
    """What both models would have said on the first day of every past month.

    Each forecast sees only the weights before its date, and estimates the model
    again from them. Rows are [expected weight, half width], one for each half
    month (adaptive) or month (simple). "line" is the model's line as it was on
    that date with its 95% interval, the adaptive one thinned from the end so that its last point stays.

    The simple model takes its own errors for independent, so its band was too
    narrow. It is widened by how far earlier forecasts really missed: at each
    date only by those whose outcome was already known.
    """
    truth, missed, rows = dict(months), [], []       # missed: [month of the outcome, error / standard error]
    known = lambda d: [e for when, e in missed if when < d]
    # Forecasts of one date share their luck, so a few of them are not yet a pattern.
    widen = lambda e: max(1.0, float(np.sqrt(np.mean(np.square(e))))) if len(e) >= 60 else 1.0
    pair = lambda f: [[p[1], p[2]] for p in f]
    for d in [d for d, _ in months] + [_next_month(months[-1][0])]:
        simple = simple_model([p for p in months if p[0] < d], ahead=ahead)
        if not simple:
            continue
        k = widen(known(d))
        if d > months[-1][0]:                        # today: only the factor is needed
            break
        future = simple["forecast"][1:]
        missed += [(when, (truth[when] - v) / (h / 1.96)) for when, v, h in future if when in truth]
        adaptive = adaptive_model([p for p in weeks if p[0] < d], ahead=ahead)
        if adaptive:
            rows.append({"date": d, "adaptive": {"start": adaptive["forecast"][0][0], "rows": pair(adaptive["forecast"]), "line": adaptive["points"][::-4][::-1]},
                         "simple": {"rows": [[v, round(h * k, 2)] for v, h in pair(future)], "line": simple["points"]}})
    return {"widen": round(widen([e for _, e in missed]), 2), "errors": _errors(rows, weeks, truth), "dates": rows}


def _errors(rows, weeks, truth):
    """Typical error (root mean square, kg) of the past forecasts, and how often the band held the outcome."""
    days, low = np.array([np.datetime64(d) for d, _ in weeks]), np.array([v for _, v in weeks])
    out = []
    for ahead in (1, 3, 6, 12, 24):
        adaptive, simple = [], []
        for r in rows:
            month = str(np.datetime64(r["date"], "M") + np.timedelta64(ahead - 1, "M")) + "-01"
            if month in truth and len(r["simple"]["rows"]) >= ahead:
                v, h = r["simple"]["rows"][ahead - 1]
                simple.append((truth[month] - v, abs(truth[month] - v) <= h))
            day = np.datetime64(r["adaptive"]["start"]) + np.timedelta64(round(ahead * 365.25 / 12), "D")
            gap = np.abs((days - day).astype(int))
            if gap.min() <= 7 and len(r["adaptive"]["rows"]) > ahead * 2:
                real, (v, h) = low[gap.argmin()], r["adaptive"]["rows"][ahead * 2]
                adaptive.append((real - v, abs(real - v) <= h, real - low[days < np.datetime64(r["date"])][-4:].mean()))
        if len(adaptive) >= 12 and len(simple) >= 12:
            a, s = np.array(adaptive, float), np.array(simple, float)
            rms = lambda e: round(float(np.sqrt(np.mean(e ** 2))), 1)
            out.append({"months": ahead, "dates": len(a), "adaptive": rms(a[:, 0]), "simple": rms(s[:, 0]), "same": rms(a[:, 2]),
                        "adaptive_held": round(float(a[:, 1].mean() * 100)), "simple_held": round(float(s[:, 1].mean() * 100))})
    return out


def _next_month(d):
    return str(np.datetime64(d, "M") + np.timedelta64(1, "M")) + "-01"


def scale_check(scale):
    """How far body fat and muscle say anything that weight does not."""
    full = scale.dropna(subset=["body_fat_pct", "muscle_kg"])
    same = full.groupby("weight_kg")["body_fat_pct"].agg(["min", "max", "size"]).query("size > 1")
    w = full["weight_kg"] - full["weight_kg"].mean()
    years = (full["datetime"] - full["datetime"].iloc[0]).dt.days / 365.25

    def left(column, *terms):                        # what a regression on these terms leaves unexplained (standard deviation)
        x, y = np.column_stack([np.ones(len(full)), *terms]), full[column].to_numpy()
        return round(float(np.std(y - x @ np.linalg.lstsq(x, y, rcond=None)[0])), 3)

    return {"n": len(full),
            "fat_error": [left("body_fat_pct", w, w ** 2), left("body_fat_pct", w, w ** 2, years)],
            "muscle_error": [left("muscle_kg", w, w ** 2), left("muscle_kg", w, w ** 2, years)],
            "fat_corr": round(float(full["weight_kg"].corr(full["body_fat_pct"])), 3),
            "muscle_corr": round(float(full["weight_kg"].corr(full["muscle_kg"])), 3),
            "repeated_weights": len(same),
            "fat_spread": round(float((same["max"] - same["min"]).max()), 1)}


def _periods(df, months):
    level = months.set_index("month")["mean"]
    rows = []
    for p in m.bulk_cut(months).itertuples():
        inside = (df["month"] >= p.start) & (df["month"] <= p.end)
        rows.append({"start": p.start.strftime("%Y-%m-%d"), "end": p.end.strftime("%Y-%m-%d"),
                     "months": int(p.months), "change": round(float(p.change), 2),
                     "per_month": round(float(p.per_month), 2),
                     "from_kg": round(float(level[p.end] - p.change), 2),
                     "to_kg": round(float(level[p.end]), 2), "weighins": int(inside.sum())})
    return rows


def summary(renpho, fit, girths, thickness, past=None):
    df = m.combine(renpho, fit)
    months = m.monthly(df)
    this_year, past_year = m.year_windows(months, df)
    last = df.iloc[-1]

    scale = renpho[renpho["datetime"] >= m.RENPHO_START].copy()
    scale["fat_kg"] = scale["weight_kg"] * scale["body_fat_pct"] / 100
    by_month = scale.groupby(scale["datetime"].dt.to_period("M").dt.to_timestamp())
    body = by_month[["body_fat_pct", "fat_kg", "muscle_kg"]].mean() \
        .rename_axis("month").reset_index()

    def window(w):
        return {"average": round(float(w["mean"].mean()), 2),
                "highest": float(w["max"].max()), "lowest": float(w["min"].min()),
                "months": _points(w, "month", "mean")}

    model = simple_model(_points(months, "month", "mean"))
    if model and past:
        model["forecast"] = [[d, v, round(h * past["widen"], 2)] for d, v, h in model["forecast"]]
        model["widen"] = past["widen"]
    return {
        "errors": (past or {}).get("errors", []),
        "last": {"date": last["datetime"].strftime("%Y-%m-%d %H:%M"),
                 "weight_kg": float(last["weight_kg"])},
        "weighins": len(df),
        "this_year": window(this_year),
        "past_year": window(past_year),
        "series": {
            "month_max": _points(months, "month", "max"),
            "month_min": _points(months, "month", "min"),
            "month_mean": _points(months, "month", "mean"),
            "month_plain": _points(months, "month", "plain_mean"),
            "week_min": _points(m.lowest(df, "weeknumber")),
            "day_min": _points(m.lowest(df, "date")),
            "eight_weeks": _points(m.eight_weeks(df)),
            "season_mean": _points(m.seasonal(months)),
            "smooth": smooth(_points(m.lowest(df, "weeknumber"))),
        },
        "model": model,
        "adaptive": adaptive_model(_points(m.lowest(df, "weeknumber"))),
        "counts": [[d.strftime("%Y-%m-%d"), int(n)] for d, n in zip(months["month"], months["n"])],
        "scale_start": m.RENPHO_START.strftime("%Y-%m-%d"),
        "scale_check": scale_check(scale),
        "periods": _periods(df, months),
        "body": {c: _points(body, "month", c) for c in ("body_fat_pct", "fat_kg", "muscle_kg")},
        "girths": tape(girths),
        "thickness": folds(girths, thickness),
    }


def build(renpho, fit, girths, thickness):
    OUT.parent.mkdir(exist_ok=True)
    df = m.combine(renpho, fit)
    past = past_forecasts(_points(m.lowest(df, "weeknumber")), _points(m.monthly(df), "month", "mean"))
    text = lambda x: json.dumps(x, separators=(",", ":")) + "\n"
    OUT.write_text(text(summary(renpho, fit, girths, thickness, past)))
    (OUT.parent / "past.json").write_text(text({"dates": past["dates"]}))
