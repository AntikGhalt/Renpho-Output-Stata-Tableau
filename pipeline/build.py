"""Write site/data.json, the only file the website reads."""
import json
from pathlib import Path

from . import measures as m

OUT = Path(__file__).resolve().parent.parent / "site" / "data.json"


def _points(frame, date="date", value="weight_kg"):
    return [[d.strftime("%Y-%m-%d"), round(float(v), 2)]
            for d, v in zip(frame[date], frame[value]) if v == v]


def tape(girths):
    """Each site as [date, cm] pairs, leaving out sites not measured that day."""
    return {site: _points(girths, "datetime", site) for site in girths.columns[1:]}


def summary(renpho, fit, girths):
    df = m.combine(renpho, fit)
    months = m.monthly(df)
    this_year, past_year = m.year_windows(months, df)
    last = df.iloc[-1]
    periods = m.bulk_cut(months)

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
        "periods": [{"start": p.start.strftime("%Y-%m-%d"), "end": p.end.strftime("%Y-%m-%d"),
                     "months": int(p.months), "change": round(float(p.change), 2),
                     "per_month": round(float(p.per_month), 2)}
                    for p in periods.itertuples()],
        "body": {c: _points(body, "month", c) for c in ("body_fat_pct", "fat_kg", "muscle_kg")},
        "girths": tape(girths),
    }


def build(renpho, fit, girths):
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(summary(renpho, fit, girths), separators=(",", ":")) + "\n")
