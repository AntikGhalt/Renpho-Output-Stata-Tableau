"""The measures of the old Stata do-file, one function for each block.

Names follow the Stata variables where one exists (given in brackets).
"""
import numpy as np
import pandas as pd

from .load import RENPHO_START


def combine(renpho, fit):
    """One row per weigh-in: Google Fit before the scale, Renpho after.

    The first Renpho row (13 Feb 2021) was typed in by hand, and Stata dropped
    it (`drop in 1`). Here every row before the scale's first day is dropped.
    """
    r = renpho[renpho["datetime"] >= RENPHO_START].copy()
    r["date"] = r["datetime"].dt.normalize()
    clock = r["datetime"].dt.hour + r["datetime"].dt.minute / 100
    r["morning"] = (clock > 6) & (clock < 14)          # 06:01 to 13:59
    f = fit.assign(morning=False)                       # Fit has no time of day
    df = pd.concat([f, r], ignore_index=True)
    df = df.sort_values(["date", "datetime"], kind="stable", na_position="first")
    df["month"] = df["date"].dt.to_period("M").dt.to_timestamp()
    return _weeks(df.reset_index(drop=True))


def stata_week(date):
    """Stata's week(): week 1 starts on 1 January, week 52 has 8 or 9 days."""
    return ((date.dt.dayofyear - 1) // 7 + 1).clip(upper=52)


def _weeks(df):
    week = stata_week(df["date"])
    year = df["date"].dt.year
    sunday = df["date"].dt.dayofweek == 6
    # [weeknumber] counts weeks that have data; Sundays join the week before.
    number = (year * 100 + week).rank(method="dense").astype(int)
    df["weeknumber"] = number - sunday.astype(int)
    # [week1] runs on across years, 52 for each year that has data.
    df["week1"] = week - sunday.astype(int) + 52 * (year.rank(method="dense").astype(int) - 1)
    return df


def lowest(df, by):
    """Lowest morning weight in each group; any hour if it has no morning one.

    When two days tie, the later one is used. Stata broke ties at random.
    """
    order = df.assign(evening=~df["morning"]).sort_values(
        [by, "evening", "weight_kg", "date"],
        ascending=[True, True, True, False], kind="stable")
    return order.groupby(by, as_index=False).first().sort_values("date")


def monthly(df):
    """[kg_mean, Minmonth, Maxmonth] plus the plain average of all weigh-ins."""
    out = df.groupby("month")["weight_kg"].agg(
        min="min", max="max", plain_mean="mean", n="size")
    # The month's own lowest row sets the 52-week window, as in Stata.
    out["mean"] = lowest(df, "weeknumber").groupby("month")["weight_kg"].mean()
    low = df.sort_values(["month", "weight_kg", "date"], kind="stable")
    out["week1"] = low.groupby("month")["week1"].first()
    return out.reset_index()


def seasonal(months):
    """[kg_S] Average of the monthly means in each quarter."""
    quarter = months["month"].dt.to_period("Q").dt.to_timestamp()
    return months.groupby(quarter)["mean"].mean().rename_axis("date").reset_index(name="weight_kg")


def eight_weeks(df):
    """[kg_8week] Average of the weekly lows in blocks of 8 weeks."""
    low = lowest(df, "weeknumber")
    block = np.ceil(low["week1"] / 8).astype(int)
    return low.groupby(block).agg(date=("date", "min"), weight_kg=("weight_kg", "mean")) \
        .reset_index(drop=True)


def _turning_points(kg):
    """[range1_1] Months where the trend turns, small wiggles removed."""
    # Stata treats a missing neighbour as larger than any number.
    def at(i):
        return kg[i] if 0 <= i < len(kg) else np.inf

    n = len(kg)
    turn = np.zeros(n, dtype=int)
    for i, x in enumerate(kg):
        low1 = x < at(i - 1) and x < at(i + 1)
        high1 = x > at(i - 1) and x > at(i + 1)
        if i == n - 1 and at(i - 1) < at(i - 2):
            low1 = False
        if i == n - 1 and at(i - 1) > at(i - 2):
            high1 = False
        around = [at(i + k) for k in (-3, -2, -1, 1, 2, 3)]
        strong = all(x < v for v in around) or all(x > v for v in around)
        turn[i] = int(low1 or high1) + int(strong) >= 2
    return turn


def bulk_cut(months):
    """[range3_3, diff2, diff3] Periods in which weight rises or falls."""
    kg = months["mean"].to_numpy()
    turn = _turning_points(kg)
    # A turning month closes its period; the next month opens a new one.
    first = np.cumsum(turn) - turn
    change = pd.Series(kg).groupby(first).transform(lambda s: s.iloc[-1] - s.iloc[0]).to_numpy()
    # Join neighbours that go in the same direction.
    up = change >= 0
    period = np.concatenate([[0], np.cumsum(up[1:] != up[:-1])])
    rows = []
    for p in np.unique(period):
        i = np.flatnonzero(period == p)
        start = kg[i[0] - 1] if i[0] > 0 else kg[i[0]]
        total = kg[i[-1]] - start
        rows.append({
            "start": months["month"].iloc[i[0]], "end": months["month"].iloc[i[-1]],
            "months": len(i), "change": total, "per_month": total / len(i),
        })
    return pd.DataFrame(rows)


def year_windows(months, df):
    """[thisyear, pastyear] The last 52 weeks and the 52 before them."""
    last = df["week1"].iloc[-1]
    now = months[months["week1"] >= last - 52]
    before = months[(months["week1"] < last - 52) & (months["week1"] >= last - 104)]
    return now, before
