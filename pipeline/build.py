"""Write site/data.json, the only file the website reads."""
import json
from pathlib import Path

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
    out = {site: _points(days, "date", site) for site in days.columns[1:]}
    return {site: points for site, points in out.items() if points}


def scale_check(scale):
    """How far body fat and muscle say anything that weight does not."""
    full = scale.dropna(subset=["body_fat_pct", "muscle_kg"])
    same = full.groupby("weight_kg")["body_fat_pct"].agg(["min", "max", "size"]).query("size > 1")
    return {"n": len(full),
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


def summary(renpho, fit, girths):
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

    return {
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
        },
        "counts": [[d.strftime("%Y-%m-%d"), int(n)] for d, n in zip(months["month"], months["n"])],
        "scale_start": m.RENPHO_START.strftime("%Y-%m-%d"),
        "scale_check": scale_check(scale),
        "periods": _periods(df, months),
        "body": {c: _points(body, "month", c) for c in ("body_fat_pct", "fat_kg", "muscle_kg")},
        "girths": tape(girths),
    }


def build(renpho, fit, girths):
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(summary(renpho, fit, girths), separators=(",", ":")) + "\n")
