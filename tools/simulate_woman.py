"""Only for the branch claude/simulated-woman: replace the tape, the skinfolds and the profile with invented ones.

The weights are the real ones of the repository. BMI, fat and muscle are recalculated for a woman 172 cm tall.
Nothing here is a real person's measurement.
"""
import json
import numpy as np
import pandas as pd

HEIGHT = 172
HEAVY = dict(neck=35.5, shoulders=111, chest=106, waist=87.5, abdomen=98, high_hip=106.5, hips=112, arm=33, thigh=65, calf=40.5)   # at 87.5 kg
POWER = dict(neck=.4, shoulders=.35, chest=.62, waist=.95, abdomen=.95, high_hip=.75, hips=.65, arm=.75, thigh=.7, calf=.4)
FOLDS = dict(abdomen=3.6, arm=2.7, thigh=4.0)
SESSIONS = {"2021-03-18": 77.1, "2022-11-19": 78.7, "2022-12-18": 81.0, "2023-03-09": 85.7, "2023-10-01": 75.75, "2026-12-28": 87.5}

rng = np.random.default_rng(4)
tape, folds = [], []
for day, kg in SESSIONS.items():
    row = {"datetime": f"{day} 09:00:00"}
    for site, cm in HEAVY.items():
        value = cm * (kg / 87.5) ** POWER[site]
        for name in ([site + "_left", site + "_right"] if site in ("arm", "thigh", "calf") else ["custom" if site == "high_hip" else site]):
            row[name] = round(value + rng.normal(0, .2), 1)
    tape.append(row)
    folds.append({"date": day, **{k: round(v * (kg / 87.5) ** 2.6 * 20) / 20 for k, v in FOLDS.items()}, "source": "measured"})
pd.DataFrame(tape).to_csv("data/girths.csv", index=False)
pd.DataFrame(folds).to_csv("data/thickness.csv", index=False)

d = pd.read_csv("data/renpho.csv")
d["bmi"] = (d["weight_kg"] / (HEIGHT / 100) ** 2).round(1)
d["body_fat_pct"] = (d["body_fat_pct"] + 14).round(1)
d["fat_free_kg"] = (d["weight_kg"] * (1 - d["body_fat_pct"] / 100)).round(2)
d["muscle_kg"] = (d["fat_free_kg"] - d["bone_kg"]).round(2)
d.to_csv("data/renpho.csv", index=False)
json.dump({"sex": "female", "height_cm": HEIGHT, "locked": True}, open("data/profile.json", "w"))
