"""Read and write the measurement files kept in data/.

data/renpho.csv      one row per weigh-in on the Renpho scale
data/girths.csv     one row per tape session, in cm (optional)
data/girth_corrections.csv  values that were typed wrongly in the app, with the right one
data/thickness.csv  skinfolds in cm, typed in by hand; source is measured or imputed
data/google_fit.csv  lowest weight per day before the Renpho scale (2014-2021)
data/profile.json    sex and height of the owner, for the 3D body
data/reading.json    bulk, cut and stable periods as read by Claude
"""
import json
from pathlib import Path

import pandas as pd

DATA = Path(__file__).resolve().parent.parent / "data"
RENPHO_CSV = DATA / "renpho.csv"
GIRTHS_CSV = DATA / "girths.csv"
CORRECTIONS_CSV = DATA / "girth_corrections.csv"
THICKNESS_CSV = DATA / "thickness.csv"
FIT_CSV = DATA / "google_fit.csv"
READING_JSON = DATA / "reading.json"
PROFILE_JSON = DATA / "profile.json"

# First day measured on the Renpho scale. Google Fit is used only before it.
RENPHO_START = pd.Timestamp("2021-03-17")

COLUMNS = [
    "datetime", "weight_kg", "bmi", "body_fat_pct", "muscle_kg",
    "skeletal_muscle_pct", "bone_kg", "protein_pct", "water_pct",
    "fat_free_kg", "subcutaneous_fat_pct", "visceral_fat", "bmr_kcal",
    "metabolic_age",
]

# Column names in the CSV exported by each version of the Renpho app.
NEW_APP = {
    "Weight(kg)": "weight_kg", "BMI": "bmi",
    "Body Fat Percentage(%)": "body_fat_pct", "Muscle Mass(kg)": "muscle_kg",
    "Skeletal Muscle Percentage(%)": "skeletal_muscle_pct",
    "Bone Mass(kg)": "bone_kg", "Protein Percentage(%)": "protein_pct",
    "Body Water Percentage(%)": "water_pct", "Fat-Free Mass(kg)": "fat_free_kg",
    "Subcutaneous Fat(%)": "subcutaneous_fat_pct", "Visceral Fat": "visceral_fat",
    "BMR(kcal)": "bmr_kcal", "Metabolic Age": "metabolic_age",
}
OLD_APP = {
    "Weight(kg)": "weight_kg", "BMI": "bmi", "Body Fat(%)": "body_fat_pct",
    "Muscle Mass(kg)": "muscle_kg", "Skeletal Muscle(%)": "skeletal_muscle_pct",
    "Bone Mass(kg)": "bone_kg", "Protein(%)": "protein_pct",
    "Body Water(%)": "water_pct", "Fat-free Body Weight(kg)": "fat_free_kg",
    "Subcutaneous Fat(%)": "subcutaneous_fat_pct", "Visceral Fat": "visceral_fat",
    "BMR(kcal)": "bmr_kcal", "Metabolic Age": "metabolic_age",
}


def read_app_export(path):
    """Read a CSV exported from the old or the new Renpho app."""
    raw = pd.read_csv(path, na_values="--", encoding="utf-8-sig", index_col=False)
    if "Time of Measurement" in raw:
        when = pd.to_datetime(raw["Time of Measurement"], format="%d %B %Y %H:%M:%S")
        names = OLD_APP
    elif {"Date", "Time"} <= set(raw):
        when = pd.to_datetime(raw["Date"] + " " + raw["Time"], format="%Y.%m.%d %H:%M:%S")
        names = NEW_APP
    else:
        raise ValueError("This is not a Renpho export: no date column found")
    missing = set(names) - set(raw)
    if missing:
        raise ValueError(f"Renpho export has no column {sorted(missing)}")
    out = raw[list(names)].rename(columns=names)
    out.insert(0, "datetime", when)
    return out[COLUMNS].sort_values("datetime").reset_index(drop=True)


def read_fit_export(path):
    """Keep only date and lowest weight from Google Fit (never the location)."""
    raw = pd.read_csv(path, encoding="utf-8-sig", usecols=["Data", "Peso min (kg)"])
    raw.columns = ["date", "weight_kg"]
    raw["date"] = pd.to_datetime(raw["date"])
    raw = raw.dropna().query("date < @RENPHO_START")
    raw["weight_kg"] = raw["weight_kg"].round(2)
    return raw.sort_values("date").reset_index(drop=True)


def read_renpho():
    return pd.read_csv(RENPHO_CSV, parse_dates=["datetime"])


def write_renpho(frame):
    frame[COLUMNS].sort_values("datetime").to_csv(RENPHO_CSV, index=False)


def read_fit():
    return pd.read_csv(FIT_CSV, parse_dates=["date"])


def read_girths():
    if not GIRTHS_CSV.exists():
        return pd.DataFrame({"datetime": pd.to_datetime([])})
    return correct(pd.read_csv(GIRTHS_CSV, parse_dates=["datetime"]), pd.read_csv(CORRECTIONS_CSV, parse_dates=["datetime"]))


def correct(girths, corrections):
    """Put the right value where the wrong one still is.

    The download replaces data/girths.csv every week, so a correction is kept
    in its own file. It stops working by itself once the app is corrected.
    """
    girths = girths.copy()
    for c in corrections.itertuples():
        # The server may move a session by whole hours (time zone); its minutes and seconds stay.
        gap = (girths["datetime"] - c.datetime).dt.total_seconds().abs()
        if c.column in girths:
            girths.loc[(gap <= 14 * 3600) & (gap % 3600 == 0) & (girths[c.column] == c.wrong), c.column] = c.right
    return girths


def read_thickness():
    return pd.read_csv(THICKNESS_CSV, parse_dates=["date"])


def read_reading():
    return json.loads(READING_JSON.read_text())


def read_profile():
    """Sex ("male" or "female") and height in cm: from Renpho, or written by hand with "locked": true."""
    return json.loads(PROFILE_JSON.read_text()) if PROFILE_JSON.exists() else {}


def write_profile(new):
    """Keep what Renpho says, unless the file was locked by hand. A missing value changes nothing."""
    old = read_profile()
    if not old.get("locked"):
        PROFILE_JSON.write_text(json.dumps({**old, **{k: v for k, v in new.items() if v}}) + "\n")


def write_girths(frame):
    # The server always sends every session, so the file is replaced. This way
    # a session corrected or deleted in the app is corrected here too.
    frame.to_csv(GIRTHS_CSV, index=False)


def merge_new(old, new):
    """Add the rows of `new` that are not in `old` yet.

    The same weigh-in can carry a different clock in the app export and in the
    Renpho server (time zone, daylight saving). A row is therefore a duplicate
    when the weight is the same and the times differ by whole hours, up to 14.
    """
    fresh = []
    for row in new.sort_values("datetime").itertuples(index=False):
        gap = (old["datetime"] - row.datetime).dt.total_seconds().abs()
        off_hour = (gap % 3600).where(gap % 3600 <= 1800, 3600 - gap % 3600)
        same = (gap <= 14 * 3600 + 5) & (off_hour <= 5) \
            & ((old["weight_kg"] - row.weight_kg).abs() < 0.03)
        if not same.any():
            fresh.append(row)
    if not fresh:
        return old, 0
    added = pd.DataFrame(fresh, columns=new.columns).drop_duplicates("datetime")
    both = pd.concat([old, added[COLUMNS].astype(old.dtypes.to_dict())])
    return both.sort_values("datetime").reset_index(drop=True), len(added)
