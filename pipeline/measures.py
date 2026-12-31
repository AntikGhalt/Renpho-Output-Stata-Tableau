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


def _weeks(df):
    """[weeknumber] Weeks from Monday to Sunday, counted without gaps.

    Stata's weeks began on the weekday of 1 January, so a Sunday could join
    days long before it. The day 5 January 1970 was a Monday.
    """
    df["weeknumber"] = (df["date"] - pd.Timestamp("1970-01-05")).dt.days // 7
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
    out["mean"] = lowest(df, "weeknumber").groupby("month")["weight_kg"].mean()
    return out.reset_index()


def _middle(dates):
    """The day halfway between the first and the last date."""
    return dates.min() + (dates.max() - dates.min()) // pd.Timedelta(days=2) * pd.Timedelta(days=1)


def seasonal(months):
    """[kg_S] Average of the monthly means in each quarter, dated in the middle of its months."""
    quarter = months["month"].dt.to_period("Q")
    out = months.groupby(quarter).agg(date=("month", _middle), weight_kg=("mean", "mean")).reset_index(drop=True)
    out["date"] += pd.Timedelta(days=14)
    return out


def eight_weeks(df):
    """[kg_8week] Average of the weekly lows in blocks of 8 weeks, dated in the middle of the block's weigh-ins."""
    low = lowest(df, "weeknumber")
    block = (low["weeknumber"] - low["weeknumber"].min()) // 8
    return low.groupby(block).agg(date=("date", _middle), weight_kg=("weight_kg", "mean")).reset_index(drop=True)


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
    """[range3_3, diff2, diff3] Periods in which weight rises or falls.

    A period runs from the turning month before it to its own last month. Both
    its direction and its size are the difference between these two. Stata took
    the direction from the months inside the period only.
    """
    kg = months["mean"].to_numpy()
    # A turning month closes its period; the next month opens a new one.
    ends = sorted({*np.flatnonzero(_turning_points(kg)), len(kg) - 1})
    periods = []                                        # [first month, last month, change]
    for end in ends:
        first = periods[-1][1] + 1 if periods else 0
        change = kg[end] - kg[max(first - 1, 0)]
        # Join neighbours that go in the same direction.
        if periods and (change >= 0) == (periods[-1][2] >= 0):
            periods[-1][1:] = [end, periods[-1][2] + change]
        else:
            periods.append([first, end, change])
    return pd.DataFrame([{
        "start": months["month"].iloc[a], "end": months["month"].iloc[b],
        "months": b - a + 1, "change": change, "per_month": change / (b - a + 1),
    } for a, b, change in periods])


def year_windows(months):
    """[thisyear, pastyear] The last 12 calendar months, with the running one, and the 12 before them."""
    ago = (months["month"].iloc[-1].to_period("M") - months["month"].dt.to_period("M")).map(lambda gap: gap.n)
    return months[ago < 12], months[(ago >= 12) & (ago < 24)]
