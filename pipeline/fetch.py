"""Download weigh-ins from the Renpho server.

Renpho has no official API. This uses renpho-py, an unofficial client, with the
RENPHO_EMAIL and RENPHO_PASSWORD secrets. The repository and its job logs are
public, so nothing personal may be printed here.
"""
import os

import pandas as pd

from .load import COLUMNS

TIMEZONE = "Europe/Rome"

# Names in the Renpho server's answer. `muscle` is skeletal muscle in percent,
# `sinew` is muscle mass in kg.
API = {
    "weight": "weight_kg", "bmi": "bmi", "bodyfat": "body_fat_pct",
    "sinew": "muscle_kg", "muscle": "skeletal_muscle_pct", "bone": "bone_kg",
    "protein": "protein_pct", "water": "water_pct",
    "fatFreeWeight": "fat_free_kg", "subfat": "subcutaneous_fat_pct",
    "visfat": "visceral_fat", "bmr": "bmr_kcal", "bodyage": "metabolic_age",
}


def to_frame(records):
    """Turn the server's records into the columns of data/renpho.csv."""
    rows = []
    for rec in records:
        stamp, weight = rec.get("timeStamp"), rec.get("weight")
        if not stamp or not weight:
            continue
        stamp = float(stamp)
        if stamp > 1e11:                                # milliseconds
            stamp /= 1000
        row = {ours: rec.get(theirs) for theirs, ours in API.items()}
        row["datetime"] = pd.Timestamp(int(stamp), unit="s", tz="UTC") \
            .tz_convert(TIMEZONE).tz_localize(None)
        rows.append(row)
    out = pd.DataFrame(rows, columns=COLUMNS)
    out["datetime"] = pd.to_datetime(out["datetime"])
    for col in COLUMNS[1:]:
        out[col] = pd.to_numeric(out[col], errors="coerce")
    # The server sends 0 when the scale could not measure body composition.
    out[COLUMNS[2:]] = out[COLUMNS[2:]].mask(out[COLUMNS[2:]] == 0)
    return out.sort_values("datetime").reset_index(drop=True)


def fetch():
    from renpho import RenphoClient

    client = RenphoClient(os.environ["RENPHO_EMAIL"], os.environ["RENPHO_PASSWORD"])
    client.login()
    # Only the account owner, never other people who use the same scale.
    records = client.get_all_measurements(profile_user_id=client.user_id, strict=True)
    return to_frame(records)
