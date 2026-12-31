import re
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from pipeline import build, fetch, load, measures as m, update

HERE = Path(__file__).parent


@pytest.fixture
def then():
    """The data Stata had on 28 May 2026."""
    renpho = load.read_renpho()
    return m.combine(renpho[renpho["datetime"] < "2026-05-29"], load.read_fit())


@pytest.fixture
def stata():
    return pd.read_csv(HERE / "stata_2026-05-28_months.csv", parse_dates=["month"])


def stata_weeks(df):
    """The weeks of the old Stata code: from the weekday of 1 January, with Sundays in the week before."""
    week = ((df["date"].dt.dayofyear - 1) // 7 + 1).clip(upper=52)
    number = (df["date"].dt.year * 100 + week).rank(method="dense").astype(int)
    return df.assign(weeknumber=number - (df["date"].dt.dayofweek == 6).astype(int))


def test_months_match_stata_with_its_weeks(then, stata):
    ours = m.monthly(stata_weeks(then))
    assert list(ours["month"]) == list(stata["month"])
    for col in ("mean", "min", "max"):
        assert np.allclose(ours[col], stata[col], atol=0.001), col


def test_weeks_run_from_monday_to_sunday(then):
    weeks = then.groupby("weeknumber")["date"].agg(["min", "max"])
    assert ((weeks["max"] - weeks["min"]).dt.days <= 6).all()
    assert (weeks["min"].dt.to_period("W-SUN") == weeks["max"].dt.to_period("W-SUN")).all()
    assert (weeks["min"].iloc[1:].to_numpy() > weeks["max"].iloc[:-1].to_numpy()).all()


def months_of(values, start="2020-01-01"):
    return pd.DataFrame({"month": pd.date_range(start, periods=len(values), freq="MS"), "mean": np.array(values, float)})


def test_bulk_and_cut_take_direction_and_size_from_the_same_month(then):
    out = m.bulk_cut(months_of([84, 86, 88, 90, 80, 81, 82, 83, 82, 81, 80.5, 79]))
    assert list(out["change"]) == [6, -10, 3, -4] and list(out["months"]) == [4, 1, 3, 4]
    # With Stata's weeks, June to September 2025 rises inside but ends lower than May: a fall, joined to the next one.
    out = m.bulk_cut(m.monthly(stata_weeks(then))).set_index("end")["change"]
    assert round(out[pd.Timestamp("2026-02-01")], 2) == -1.5 and pd.Timestamp("2025-05-01") in out
    months = m.monthly(then)
    out = m.bulk_cut(months)
    level = months.set_index("month")["mean"]
    assert np.allclose(out["change"].iloc[1:], np.diff(level[out["end"]]))
    assert (np.sign(out["change"]).diff().iloc[1:] != 0).all() and out["months"].sum() == len(months)


def test_last_year_is_twelve_months_against_twelve():
    now, before = m.year_windows(months_of(range(30)))
    assert list(now["mean"]) == list(range(18, 30)) and list(before["mean"]) == list(range(6, 18))
    now, before = m.year_windows(months_of(range(30)).drop(index=[10, 20]))      # months without data stay missing
    assert (len(now), len(before)) == (11, 11)


def test_block_means_are_dated_in_the_middle():
    assert list(m.seasonal(months_of([1, 2, 3, 4]))["date"].astype(str)) == ["2020-02-14", "2020-04-15"]
    days = pd.date_range("2024-01-01", periods=112)
    out = m.eight_weeks(m._weeks(pd.DataFrame({"date": days, "weight_kg": np.arange(112.), "morning": True})))
    assert list(out["date"].astype(str)) == ["2024-01-25", "2024-03-21"]


def test_reading_joins_up_and_follows_its_own_rules():
    df = m.combine(load.read_renpho(), load.read_fit())
    out = build.reading(df, load.read_reading())
    rows = out["periods"]
    assert all(a["end"] == b["start"] and a["type"] != b["type"] for a, b in zip(rows, rows[1:]))
    assert rows[-1]["end"] == out["through"] <= df["date"].max().strftime("%Y-%m-%d")
    for p in rows:
        assert p["type"] in ("bulk", "cut", "stable") and p["certainty"] in ("low", "medium", "high")
        # Paolo wants comments about weight only.
        assert p["note"] and not re.search(r"\b(tape|waist|arms?|thighs?|chest|hips?|girths?|cm)\b", p["note"], re.I)
        if p is rows[-1] and p["certainty"] == "low":
            continue                                    # still too early to follow the rules of size
        if p["type"] == "stable":
            assert p["days"] >= 60 and abs(p["change"]) < 2
        else:
            assert abs(p["change"]) >= 2 and (p["change"] > 0) == (p["type"] == "bulk")


def test_new_weighins_wait_and_do_not_change_the_reading():
    old, read = load.read_renpho(), load.read_reading()
    old = old[old["datetime"] < pd.Timestamp(read["through"]) + pd.Timedelta(days=1)]
    after = pd.Timestamp(read["through"]) + pd.Timedelta(days=1, hours=8)
    new = fetch.to_frame([record(after, 80.0), record(after + pd.Timedelta(days=7), 80.0)])
    both, _ = load.merge_new(old, new)
    a, b = (build.reading(m.combine(r, load.read_fit()), read) for r in (old, both))
    assert (a["waiting"], b["waiting"]) == (0, 2)
    assert a["periods"] == b["periods"]


def record(when, weight, tz="Europe/Rome"):
    return {"timeStamp": int(pd.Timestamp(when, tz=tz).timestamp()), "weight": weight, "bodyfat": 17.0, "sinew": 0}


def test_download_adds_only_new_weighins():
    old = load.read_renpho()
    last = old.iloc[-1]
    new = fetch.to_frame([
        record(last["datetime"], last["weight_kg"]),                            # known
        record(last["datetime"] + pd.Timedelta(hours=1), last["weight_kg"]),    # known, other time zone
        record(last["datetime"] + pd.Timedelta(minutes=5), 88.0),               # new
    ])
    both, added = load.merge_new(old, new)
    assert added == 1 and len(both) == len(old) + 1
    assert both.iloc[-1]["weight_kg"] == 88.0
    assert np.isnan(both.iloc[-1]["muscle_kg"])


def test_someone_elses_weight_stops_the_update():
    old = load.read_renpho()
    new = fetch.to_frame([record("2027-01-05 08:00", 55.0)])
    both, added = load.merge_new(old, new)
    with pytest.raises(SystemExit):
        update.check(old, both, added)


def test_tape_measurements_leave_out_sites_not_measured():
    frame = fetch.girths_to_frame([
        {"timeStamp": 1719500400, "waistValue": 90.0, "neckValue": 0.0, "leftArmValue": "33.04"},
        {"timeStamp": 1729500400, "waistValue": 88.0, "neckValue": 0.0, "leftArmValue": "0"},
    ])
    assert build.tape(frame) == {"waist": [["2024-06-27", 90.0], ["2024-10-21", 88.0]],
                                 "arm_left": [["2024-06-27", 33.0]]}


def test_old_ways_of_measuring_shoulders_are_converted():
    frame = pd.DataFrame({"datetime": pd.to_datetime(["2022-12-18", "2023-03-09", "2026-12-28"]), "shoulders": [49.0, 58.0, 127.3]})
    assert build.tape(frame) == {
        "shoulders": [["2022-12-18", 123.0], ["2023-03-09", 125.0], ["2026-12-28", 127.3]],
        "shoulders_old": [["2022-12-18", 49.0], ["2023-03-09", 58.0]]}


def test_skinfolds_join_the_closest_tape_session():
    girths = pd.DataFrame({"datetime": pd.to_datetime(["2026-12-28 00:35", "2027-02-01 08:00"]), "waist": [95.5, 94.0],
                           "custom": [95.9, 95.0], "custom_2": [np.nan, 2.4], "custom_3": [np.nan, 2.85], "custom_4": [np.nan, 1.6]})
    typed = pd.DataFrame({"date": pd.to_datetime(["2026-12-29"]), "abdomen": [3.0], "arm": [1.7], "thigh": [3.3], "source": ["measured"]})
    out = build.folds(girths, typed)
    assert out["abdomen"] == [["2026-12-28", 3.0, "measured", "2026-12-29"], ["2027-02-01", 2.85, "measured", "2027-02-01"]]
    assert out["thigh"] == [["2026-12-28", 3.3, "measured", "2026-12-29"], ["2027-02-01", 2.4, "measured", "2027-02-01"]]
    assert out["arm"][-1] == ["2027-02-01", 1.6, "measured", "2027-02-01"]
    assert set(build.tape(girths)) == {"waist", "high_hip"}
    # The same when the server's numbers are one behind the app's, or when it has the high hip as "custom 1".
    behind = girths.rename(columns={"custom_2": "custom_1", "custom_3": "custom_2", "custom_4": "custom_3"})
    for other in (behind, girths.rename(columns={"custom": "custom_1"})):
        assert build.folds(other, typed) == out
        assert build.tape(other) == build.tape(girths)


def test_smooth_line_follows_the_trend_and_not_the_noise():
    days = pd.date_range("2020-01-01", periods=200, freq="7D")
    true = 80 + 3 * np.sin(np.arange(200) / 25)
    noisy = true + np.random.default_rng(0).normal(0, .5, 200)
    fit = build.smooth([[d.strftime("%Y-%m-%d"), v] for d, v in zip(days, noisy)])
    assert np.sqrt(np.mean((np.array([p[1] for p in fit]) - true) ** 2)) < .25


def test_simple_model_recovers_trend_and_season():
    months = pd.date_range("2019-01-01", periods=96, freq="MS")
    y = 75 + 1.5 * np.arange(96) / 12 + np.cos(2 * np.pi * np.arange(96) / 12) + np.random.default_rng(1).normal(0, .3, 96)
    fit = build.simple_model([[d.strftime("%Y-%m-%d"), v] for d, v in zip(months, y)])
    assert abs(fit["per_year"] - 1.5) < .1 and abs(fit["swing"] - 2) < .3
    assert all(p[2] > 0 for p in fit["points"])


def test_adaptive_model_follows_a_turn_and_widens_over_gaps():
    days = pd.date_range("2020-01-01", periods=200, freq="7D")
    y = np.r_[70 + np.arange(174) * .06, 70 + 173 * .06 - np.arange(1, 27) * .25]     # six months of cutting at the end
    keep = np.r_[0:80, 100:200]
    points = [[days[i].strftime("%Y-%m-%d"), y[i]] for i in keep]
    fit = build.adaptive_model(points)
    at = {p[0]: p for p in fit["points"]}
    end = at[points[-1][0]]
    assert end[1] < y.max() - 1.5 and fit["forecast"][0] == end        # the forecast goes on from the line
    assert at[days[90].strftime("%Y-%m-%d")][2] > 1.2 * at[days[40].strftime("%Y-%m-%d")][2]
    wide = [p[2] for p in fit["forecast"]]
    assert wide[-1] > wide[6] > wide[0] and len(wide) == 49


def test_a_wrong_tape_value_is_corrected_until_the_app_is():
    fix = pd.DataFrame({"datetime": pd.to_datetime(["2021-03-18 14:25:09"]), "column": ["custom"], "wrong": [95.0], "right": [91.4]})
    days = pd.to_datetime(["2021-03-18 14:23:04", "2021-03-18 15:25:09", "2022-03-18 14:25:09"])
    assert list(load.correct(pd.DataFrame({"datetime": days, "custom": [95.0] * 3}), fix)["custom"]) == [95.0, 91.4, 95.0]
    assert list(load.correct(pd.DataFrame({"datetime": days, "custom": [90.0] * 3}), fix)["custom"]) == [90.0] * 3
    assert dict(build.tape(load.read_girths())["high_hip"])["2021-03-18"] == 91.4


def test_later_session_on_the_same_day_corrects_the_earlier_one():
    frame = pd.DataFrame({"datetime": pd.to_datetime(["2026-12-28 00:19", "2026-12-28 00:35"]),
                          "hips": [95.9, 99.5], "waist": [95.5, np.nan], "shoulders": [47.0, 127.3]})
    assert build.tape(frame) == {"hips": [["2026-12-28", 99.5]], "waist": [["2026-12-28", 95.5]],
                                 "shoulders": [["2026-12-28", 127.3]]}


def test_past_forecasts_use_only_earlier_weights():
    days = pd.date_range("2018-10-01", "2022-12-31", freq="7D")
    rng = np.random.default_rng(3)
    weeks = [[str(d.date()), round(80 + 3 * np.sin(i / 9) + rng.normal(0, .4), 2)] for i, d in enumerate(days)]
    def monthly(rows):
        return [[k, float(np.mean([v for d, v in rows if d[:7] == k[:7]]))] for k in sorted({d[:7] + "-01" for d, _ in rows})]
    late = "2021-06-01"
    changed = [[d, v + 9 if d >= late else v] for d, v in weeks]
    a, b = (build.past_forecasts(w, monthly(w), ahead=6)["dates"] for w in (weeks, changed))
    before = [r for r in a if r["date"] <= late]
    assert before and before == [r for r in b if r["date"] <= late]
    assert a[-1] != b[-1]


def test_forecast_bands_follow_the_past_errors():
    forecast = [["2027-01-01", 80.0, 1.96], ["2027-02-01", 80.0, 1.96]]      # standard error 1
    few = build._bands(forecast, [("2026-01-01", 1, 9.0, 9.0)] * 10)
    assert few[0] == [80.0, 1.96, 1.28, .67]         # too few errors: the model's own band
    errors = [("2026-01-01", a, r, r) for a in (1, 2) for r in np.linspace(0, 4, 101)]
    v, w95, w80, w50 = build._bands(forecast, errors)[1]
    assert (w95, w80, w50) == (3.8, 3.2, 2.0)        # the percentiles of the errors
    small = [(d, a, r, r / 2) for d, a, r, _ in errors]                     # the same misses, but of at most 2 kg
    assert build._bands(forecast, small)[1] == [80.0, 2.0, 2.0, 2.0]
    tiny = [(d, a, r, r / 10) for d, a, r, _ in errors]                     # never narrower than the model's own band by this limit
    assert build._bands(forecast, tiny)[1] == [80.0, 1.96, 1.28, .67]
    assert build._own_bands(forecast)[0] == [80.0, 1.96, 1.28, .67]


def test_sex_and_height_come_from_the_profile_or_the_scale():
    rows = [{"timeStamp": 2, "weight": 60.0, "bmi": 22.04, "gender": 0, "height": 165}]
    assert fetch.owner({"gender": 0, "height": 165.0}, rows) == {"sex": "female", "height_cm": 165}
    assert fetch.owner({"gender": 1, "height": 65}, rows) == {"sex": "male", "height_cm": 165.1}     # inches
    assert fetch.owner({}, rows) == {"sex": "female", "height_cm": 165}
    assert fetch.owner({"gender": 7, "height": 0}, [{"timeStamp": 1, "weight": 60.0, "bmi": 22.04}]) == {"sex": None, "height_cm": 165.0}
    assert fetch.owner(None, [{"timeStamp": 1, "weight": 60.0}]) == {"sex": None, "height_cm": None}


def test_profile_keeps_what_is_missing_or_locked(tmp_path, monkeypatch):
    monkeypatch.setattr(load, "PROFILE_JSON", tmp_path / "profile.json")
    assert load.read_profile() == {}
    load.write_profile({"sex": "female", "height_cm": 165})
    load.write_profile({"sex": None, "height_cm": 166})
    assert load.read_profile() == {"sex": "female", "height_cm": 166}
    load.PROFILE_JSON.write_text('{"sex": "male", "height_cm": 180, "locked": true}')
    load.write_profile({"sex": "female", "height_cm": 165})
    assert load.read_profile()["sex"] == "male"
