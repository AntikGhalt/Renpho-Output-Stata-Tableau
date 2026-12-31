"""Only for the branch claude/simulated-woman: replace the tape, the skinfolds and the profile with invented ones.

The weights are the real ones of the repository. BMI, fat and muscle are recalculated for a woman 172 cm tall.
Nothing here is a real person's measurement.
"""
import base64
import json
import numpy as np
import pandas as pd

HEIGHT = 172
HEAVY = dict(neck=35.5, shoulders=111, chest=107, waist=89, abdomen=100, high_hip=108, hips=112.5, arm=34, thigh=65, calf=40.5)   # at 87.5 kg
# How the tape follows the weight at the same height: Heymsfield 2008 (PMC2569934), women; the sites it does not have are placed between.
POWER = dict(neck=.35, shoulders=.3, chest=.5, waist=.64, abdomen=.64, high_hip=.55, hips=.49, arm=.62, thigh=.54, calf=.33)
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

page = open("site/index.html").read()
if "SIMULATED" not in page:
    page = page.replace("<title>", "<title>SIMULATED: ", 1).replace("<body>", """<body>
<p style="margin:0;padding:8px 16px;text-align:center;background:#b45309;color:#fff;font:600 14px system-ui">Simulated woman, 172 cm: invented tape, skinfolds and body fat, with the real weights. Not a real person.</p>""", 1)
    # Vercel asks for a login at this address. The browser asks for the manifest without it unless told, and then cannot install the app.
    page = page.replace('<link rel="manifest"', '<link rel="manifest" crossorigin="use-credentials"', 1).replace("icon-180.png", "icon-simulated.png")
    open("site/index.html", "w").write(page)

# Its own name and icon as an app, orange like the notice on the page.
app = json.load(open("site/app.webmanifest"))
app |= {"name": "Simulated woman", "short_name": "Sim. woman", "icons": [{"src": "icon-simulated.png", "sizes": "512x512", "type": "image/png"}]}
json.dump(app, open("site/app.webmanifest", "w"), indent=1)
icon = open("site/icon.svg").read()
open("site/icon.svg", "w").write(icon.replace("#20262e", "#b45309").replace("#f47230", "#20262e"))
ICON = """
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
"""
open("site/icon-simulated.png", "wb").write(base64.b64decode(ICON))
