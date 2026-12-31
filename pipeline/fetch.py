"""Download weigh-ins from the Renpho server.

Renpho has no official API. This uses renpho-api, an unofficial client, with the
RENPHO_EMAIL and RENPHO_PASSWORD secrets. The repository and its job logs are
public, so nothing personal may be printed here.

Renpho allows one session per account: every login here signs the phone app out.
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
        row = {ours: rec.get(theirs) for theirs, ours in API.items()}
        row["datetime"] = local_time(stamp)
        rows.append(row)
    out = pd.DataFrame(rows, columns=COLUMNS)
    out["datetime"] = pd.to_datetime(out["datetime"])
    for col in COLUMNS[1:]:
        out[col] = pd.to_numeric(out[col], errors="coerce")
    # The server sends 0 when the scale could not measure body composition.
    out[COLUMNS[2:]] = out[COLUMNS[2:]].mask(out[COLUMNS[2:]] == 0)
    return out.sort_values("datetime").reset_index(drop=True)


# Tape measure sites: the server's field, our column. A site that was not
# measured comes back as 0.
SITES = {
    "neckValue": "neck", "shoulderValue": "shoulders", "chestValue": "chest",
    "waistValue": "waist", "abdomenValue": "abdomen", "hipValue": "hips",
    "armValue": "arm", "leftArmValue": "arm_left", "rightArmValue": "arm_right",
    "thighValue": "thigh", "leftThighValue": "thigh_left", "rightThighValue": "thigh_right",
    "calfValue": "calf", "leftCalfValue": "calf_left", "rightCalfValue": "calf_right",
    "customValue": "custom", "customValue1": "custom_1", "customValue2": "custom_2",
    "customValue3": "custom_3", "customValue4": "custom_4", "customValue5": "custom_5",
}


def local_time(stamp):
    stamp = float(stamp)
    if stamp > 1e11:                                    # milliseconds
        stamp /= 1000
    return pd.Timestamp(int(stamp), unit="s", tz="UTC").tz_convert(TIMEZONE).tz_localize(None)


def girths_to_frame(records):
    """One row per tape session, in cm, with only the sites that were measured."""
    rows = [{"datetime": local_time(r["timeStamp"]), **{ours: r.get(theirs) for theirs, ours in SITES.items()}}
            for r in records if r.get("timeStamp")]
    out = pd.DataFrame(rows, columns=["datetime", *SITES.values()])
    out["datetime"] = pd.to_datetime(out["datetime"])
    for col in SITES.values():
        value = pd.to_numeric(out[col], errors="coerce")
        # Custom fields can hold skinfolds, where half a millimetre counts.
        out[col] = value.where(value > 0).round(2 if col.startswith("custom") else 1)
    out = out.dropna(subset=list(SITES.values()), how="all")
    out = out.drop(columns=[c for c in SITES.values() if out[c].isna().all()])
    return out.sort_values("datetime").reset_index(drop=True)


# Sex in the Renpho profile. Not documented by Renpho: the code is the one that the scale itself uses
# (github.com/oliexdev/openScale/issues/900).
SEX = {"0": "female", "1": "male"}


def owner(info, records):
    """Sex and height in cm of the account owner, or None where they are not clear.

    Both come from the profile, or from the newest weigh-in that has them. The
    height must agree with the one the scale used for BMI, else that one is used.
    """
    rows = [info or {}, *sorted(records, key=lambda r: float(r.get("timeStamp") or 0), reverse=True)]
    sex = next((SEX[str(r["gender"])] for r in rows if str(r.get("gender")) in SEX), None)
    from_bmi = [100 * (float(r["weight"]) / float(r["bmi"])) ** .5 for r in rows[1:31] if float(r.get("weight") or 0) and float(r.get("bmi") or 0)]
    from_bmi = float(pd.Series(from_bmi).median()) if from_bmi else None
    height = None
    for r in rows:
        value = pd.to_numeric(r.get("height"), errors="coerce")
        # The unit is not documented either: cm, or inches.
        fits = [h for h in (value, value * 2.54) if 120 <= h <= 220 and (from_bmi is None or abs(h - from_bmi) < 2)]
        if fits:
            height = fits[0]
            break
    height = height or from_bmi
    return {"sex": sex, "height_cm": round(float(height), 1) if height else None}


def fetch():
    """Return the weigh-ins, the tape measurements and the profile of the account owner."""
    from renpho import RenphoClient

    client = RenphoClient(os.environ["RENPHO_EMAIL"], os.environ["RENPHO_PASSWORD"])
    client.login()
    # The server returns only the rows of the person asked for, so other people
    # who use the same scale are left out.
    records = client.get_all_measurements(profile_user_id=client.user_id)
    if not records:
        raise ValueError("no weigh-ins returned")
    raw = client.get_girth_measurements()
    own = [r for r in raw if str(r.get("userId", client.user_id)) == str(client.user_id)]
    print(f"Tape sessions: {len(own)}")
    profile = owner(client.user_info, records)
    for name, value in profile.items():             # the values themselves are not printed
        print(f"Profile {name}: {'read' if value else 'not found, the saved one stays'}")
    return to_frame(records), girths_to_frame(own), profile
