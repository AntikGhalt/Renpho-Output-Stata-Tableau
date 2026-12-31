"""Print what Claude needs for a new reading of bulk, cut and stable periods.

    python -m pipeline.reading
"""
from . import build, load, measures as m


def main():
    df = m.combine(load.read_renpho(), load.read_fit())
    low = m.lowest(df, "weeknumber")
    print("Weekly minimums, kg")
    for month, week in low.groupby(low["date"].dt.to_period("M")):
        print(month, " ".join(f"{d.day}:{kg:g}" for d, kg in zip(week["date"], week["weight_kg"])))
    out = build.reading(df, load.read_reading())
    print(f"\nPresent reading, up to {out['through']}")
    for p in out["periods"]:
        print(f"{p['start']} {p['end']} {p['type']:6} {p['certainty']:6} {p['days']:3} days {p['change']:+.2f} kg "
              f"({p['from_kg']} to {p['to_kg']}), {p['per_month']:+.2f} a month, weeks {p['low']} to {p['high']}: {p['note']}")
    print(f"\nLast weigh-in {df['date'].max():%Y-%m-%d}. Not read yet: {out['waiting']}")


if __name__ == "__main__":
    main()
