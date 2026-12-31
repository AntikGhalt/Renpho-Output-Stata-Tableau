"""Write site/data.json, the only file the website reads."""
import json
from itertools import product
from pathlib import Path

import numpy as np
import pandas as pd

from . import load, measures as m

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
    days = days.drop(columns=list(fold_columns(girths)), errors="ignore")
    # Custom 1 in the app is the high hip: under the abdomen, over the buttocks.
    if "custom_1" in days:
        first = days.pop("custom_1")
        days["custom"] = days["custom"].fillna(first) if "custom" in days else first
    days = days.rename(columns={"custom": "high_hip"})
    out = {site: _points(days, "date", site) for site in days.columns[1:]}
    return {site: points for site, points in out.items() if points}


FOLDS = ["thigh", "abdomen", "arm"]                     # Custom 2, 3 and 4 in the app
THICKEST = 12                                           # cm; a larger custom value is a tape measurement


def fold_columns(girths):
    """Our column of each skinfold: {column: site}.

    The server has the fields "custom" and "custom 1" to "custom 5", and the app
    may count its Custom 1 from either. So when "custom 1" holds a skinfold, the
    server is one behind the app.
    """
    first = 1 if "custom_1" in girths and girths["custom_1"].between(0, THICKEST, inclusive="neither").any() else 2
    return {f"custom_{first + i}": site for i, site in enumerate(FOLDS)}


def folds(girths, typed):
    """Skinfold thickness by site: {site: [[session, cm, source, day taken]]}.

    Values come from data/thickness.csv, and from the app when they are saved
    there as Custom 2, 3 and 4. Each belongs to the closest tape session within
    a month, because the thickness and the tape are read together.
    """
    rows = [(r.date, site, getattr(r, site), r.source) for r in typed.itertuples() for site in FOLDS]
    columns = fold_columns(girths)
    for column, site in columns.items():
        if column in girths:
            rows += [(d.normalize(), site, v, "measured") for d, v in zip(girths["datetime"], girths[column]) if 0 < v < THICKEST]
    tape_days = girths.loc[girths[[c for c in girths if c != "datetime" and c not in columns]].notna().any(axis=1), "datetime"]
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
    later = (days[-1].astype("datetime64[M]") + np.arange(0, ahead + 1).astype("timedelta64[M]")).astype("datetime64[D]")
    fx = terms(later)
    wide = 1.96 * np.sqrt(np.einsum("ij,jk,ik->i", fx, cov, fx) + (rest ** 2).sum() / (len(y) - x.shape[1]))
    return {
        "points": [[d, round(float(f), 2), round(float(h), 2)] for (d, _), f, h in zip(points, x @ b, half)],
        "forecast": [[str(d), round(float(f), 2), round(float(h), 2)] for d, f, h in zip(later, fx @ b, wide)],
        "per_year": round(float(b[1]), 2), "per_year_ci": round(float(1.96 * cov[1, 1] ** .5), 2),
        "swing": round(float(2 * np.hypot(b[2], b[3])), 1),
        "r2": round(float(1 - rest.var() / y.var()), 2), "r2_trend": round(float(np.corrcoef(x[:, 1], y)[0, 1] ** 2), 2), "typical_error": round(float((rest ** 2).mean() ** .5), 1),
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
    the same further on: the trend, without the short deviation of the latest
    weeks, and the interval in which the model believes that the trend lies.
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
        v = np.linalg.solve(root, line)
        spread = own + cycle ** 2 - (v ** 2).sum(axis=0)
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


LEVELS = (.95, .8, .5)                              # the three bands of a forecast
NORMAL = np.array([1.96, 1.282, .674])


def past_forecasts(weeks, months, ahead=AHEAD):
    """What both models would have said on the first day of every past month.

    Each forecast sees only the weights before its date, and estimates the model
    again from them. Rows are [the line further on, half widths of the 95%, 80% and
    50% band], one for each half month (adaptive) or month (simple). "line" is
    the model's line as it was on that date with its 95% interval, the adaptive
    one thinned from the end so that its last point stays.

    The seasonal bands are for a month mean and come from the past errors: see
    `_bands`. The adaptive ones are the model's own (Bayesian), for the trend.
    """
    truth = dict(months)
    after = _next_month(months[-1][0])

    missed, rows = [], []                            # missed: [day when known, months ahead, error / standard error, error in kg]
    for d in [d for d, _ in months]:
        simple = simple_model([p for p in months if p[0] < d], ahead=ahead)
        adaptive = adaptive_model([p for p in weeks if p[0] < d], ahead=ahead) if simple else None
        if not adaptive:
            continue
        said = simple["forecast"][1:]
        wide = _bands(said, [e for e in missed if e[0] < d])
        for i, (when, v, h) in enumerate(said):
            if when in truth:                        # a month is known when it is over
                missed.append((_next_month(when), i + 1, abs(truth[when] - v) / (h / 1.96), abs(truth[when] - v)))
        rows.append({"date": d, "adaptive": {"start": adaptive["forecast"][0][0], "rows": _own_bands(adaptive["forecast"]), "line": adaptive["points"][::-4][::-1]},
                     "simple": {"rows": wide, "line": simple["points"]}})
    now = lambda forecast: _bands(forecast, [e for e in missed if e[0] <= after])
    return {"now": now, "errors": _errors(rows, weeks, truth), "week_held": _week_held(rows, weeks), "dates": rows}


def _week_held(rows, weeks):
    """How often the adaptive bands of 50%, 80% and 95% held the lowest weight of a week: the smallest and largest share (%)
    over all horizons from half a month to a year."""
    days, low = np.array([np.datetime64(d) for d, _ in weeks]), np.array([v for _, v in weeks])
    shares = []
    for i in range(1, 25):
        inside = []
        for r in rows:
            gap = np.abs((days - np.datetime64(r["adaptive"]["start"])).astype(int) - round(i * 365.25 / 24))
            if gap.min() <= 7 and len(r["adaptive"]["rows"]) > i:
                v, *half = r["adaptive"]["rows"][i]
                inside.append([abs(low[gap.argmin()] - v) <= h for h in half[::-1]])
        if len(inside) >= 12:
            shares.append(np.mean(inside, axis=0) * 100)
    return [[round(float(min(s))), round(float(max(s)))] for s in zip(*shares)]


def _own_bands(forecast):
    """Expected value and half widths of the 95%, 80% and 50% band, as the model itself gives them."""
    return [[v, *(round(float(h * n), 2) for n in NORMAL / NORMAL[0])] for _, v, h in forecast]


def _bands(forecast, missed):
    """Expected weight and half widths of the 95%, 80% and 50% band.

    A model gives its own standard error. Here it is multiplied by how many of
    them the past forecasts really missed by: the 95th, 80th and 50th percentile
    over similar horizons (from 1/1.6 to 1.6 times as far ahead). With fewer than
    60 such errors, the band is the model's own (normal). No band is wider than
    the largest of these errors in kg, unless the model's own is. Bands never
    get narrower further ahead.
    """
    ahead, ratio, kg = (np.array([e[j] for e in missed]) for j in (1, 2, 3))
    k, most = [], []
    for i in range(len(forecast)):
        at = i + 1
        near = (ahead >= at / 1.6) & (ahead <= at * 1.6)
        enough = near.sum() >= 60
        k.append(np.quantile(ratio[near], LEVELS) if enough else NORMAL)
        most.append(kg[near].max() if enough else 0)
    k = np.array(k)
    k = np.array([k[max(0, i - 2):i + 3].mean(axis=0) for i in range(len(k))])       # no jumps between horizons
    error = np.array([[f[2] / 1.96] for f in forecast])
    half = np.maximum.accumulate(np.minimum(k * error, np.maximum(np.array(most)[:, None], NORMAL * error)), axis=0)
    return [[f[1], *(round(float(x), 2) for x in h)] for f, h in zip(forecast, half)]


def _errors(rows, weeks, truth):
    """Typical error (root mean square, kg) of the past forecasts, and how often each band held the outcome.

    All errors are against measured weights. The adaptive bands are for the
    trend, which is never measured: they are compared with the line as it is
    estimated today, without its last four months, which can still change.
    """
    line = adaptive_model(weeks, ahead=1)["points"] if rows else []
    line = [p for p in line if np.datetime64(p[0]) <= np.datetime64(weeks[-1][0]) - np.timedelta64(120, "D")]
    line_days, trend = np.array([np.datetime64(p[0]) for p in line]), np.array([p[1] for p in line])
    days, low = np.array([np.datetime64(d) for d, _ in weeks]), np.array([v for _, v in weeks])
    out = []
    for ahead in (1, 3, 6, 12, 24):
        adaptive, simple, inside = [], [], []
        for r in rows:
            month = str(np.datetime64(r["date"], "M") + np.timedelta64(ahead - 1, "M")) + "-01"
            if month in truth and len(r["simple"]["rows"]) >= ahead:
                v, *half = r["simple"]["rows"][ahead - 1]
                simple.append((truth[month] - v, *(abs(truth[month] - v) <= h for h in half)))
            day = np.datetime64(r["adaptive"]["start"]) + np.timedelta64(round(ahead * 365.25 / 12), "D")
            gap = np.abs((days - day).astype(int))
            if gap.min() <= 7 and len(r["adaptive"]["rows"]) > ahead * 2:
                real, (v, *half) = low[gap.argmin()], r["adaptive"]["rows"][ahead * 2]
                if len(line) and day <= line_days[-1]:
                    inside.append([abs(trend[np.abs((line_days - day).astype(int)).argmin()] - v) <= h for h in half[::-1]])
                adaptive.append((real - v, real - low[days < np.datetime64(r["date"])][-4:].mean()))
        if len(adaptive) >= 12 and len(simple) >= 12:
            a, s = np.array(adaptive, float), np.array(simple, float)
            rms = lambda e: round(float(np.sqrt(np.mean(e ** 2))), 1)
            held = lambda e: [round(float(x) * 100) for x in e[:, 3:0:-1].mean(axis=0)]      # 50%, 80%, 95%
            out.append({"months": ahead, "dates": len(a), "adaptive": rms(a[:, 0]), "simple": rms(s[:, 0]), "same": rms(a[:, 1]),
                        "adaptive_held": [round(float(x) * 100) for x in np.mean(inside, axis=0)] if len(inside) >= 12 else [], "simple_held": held(s)})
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


def reading(df, read):
    """The periods Claude read, with their figures.

    The dates and the notes are written by hand in data/reading.json. Only
    weigh-ins up to `through` count, so a download never changes a period that
    was already read, and later weigh-ins belong to no period until the next
    reading. The level at a date is the mean of the weekly minimums within two
    weeks of it.
    """
    through = pd.Timestamp(read["through"])
    known = df[df["date"] <= through]
    low = m.lowest(known, "weeknumber")

    def level(day):
        return float(low.loc[(low["date"] - day).abs() <= pd.Timedelta(days=14), "weight_kg"].mean())

    rows = []
    for p in read["periods"]:
        start, end = pd.Timestamp(p["start"]), pd.Timestamp(p["end"])
        weeks = low.loc[low["date"].between(start, end), "weight_kg"]
        before, after, days = level(start), level(end), (end - start).days
        rows.append({**p, "days": days, "change": round(after - before, 2),
                     "per_month": round((after - before) / days * 365.25 / 12, 2),
                     "from_kg": round(before, 2), "to_kg": round(after, 2),
                     "mean": round(float(weeks.mean()), 2), "low": float(weeks.min()), "high": float(weeks.max()),
                     # A boundary day counts with the period that starts there.
                     "weighins": int(((known["date"] >= start) & ((known["date"] < end) | (end == through))).sum())})
    return {"read_on": read["read_on"], "through": read["through"], "periods": rows,
            "waiting": int((df["date"] > through).sum())}


def summary(renpho, fit, girths, thickness, past=None):
    df = m.combine(renpho, fit)
    months = m.monthly(df)
    this_year, past_year = m.year_windows(months)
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
        # The running month is already in the line, so the forecast starts with the next one.
        model["forecast"] = [[f[0], *w] for f, w in zip(model["forecast"][1:], past["now"](model["forecast"][1:]))]
    adaptive = adaptive_model(_points(m.lowest(df, "weeknumber")))
    if adaptive:
        adaptive["forecast"] = [[f[0], *w] for f, w in zip(adaptive["forecast"], _own_bands(adaptive["forecast"]))]
    return {
        "errors": (past or {}).get("errors", []),
        "week_held": (past or {}).get("week_held", []),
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
        "adaptive": adaptive,
        "counts": [[d.strftime("%Y-%m-%d"), int(n)] for d, n in zip(months["month"], months["n"])],
        "scale_start": m.RENPHO_START.strftime("%Y-%m-%d"),
        "scale_check": scale_check(scale),
        "periods": _periods(df, months),
        "reading": reading(df, load.read_reading()),
        "body": {c: _points(body, "month", c) for c in ("body_fat_pct", "fat_kg", "muscle_kg")},
        "girths": tape(girths),
        "thickness": folds(girths, thickness),
        "profile": {k: v for k, v in load.read_profile().items() if k in ("sex", "height_cm")},
    }


def build(renpho, fit, girths, thickness):
    OUT.parent.mkdir(exist_ok=True)
    df = m.combine(renpho, fit)
    past = past_forecasts(_points(m.lowest(df, "weeknumber")), _points(m.monthly(df), "month", "mean"))
    text = lambda x: json.dumps(x, separators=(",", ":")) + "\n"
    OUT.write_text(text(summary(renpho, fit, girths, thickness, past)))
    (OUT.parent / "past.json").write_text(text({"dates": past["dates"]}))
