# Renpho measurements

Weight and body composition from a Renpho scale since 2021, with Google Fit
weights from 2014 to 2021 before it. A weekly job downloads new weigh-ins,
calculates the measures and updates the website.

The first version (2022) used Stata, Excel and
[Tableau](https://public.tableau.com/views/Renphodata/Story). The Stata code is
still in this repository's history.

| Where | What |
|---|---|
| `data/renpho.csv` | One row per weigh-in |
| `data/google_fit.csv` | Lowest weight per day before the scale |
| `data/thickness.csv` | Skinfolds in cm, by date. `source` says if they were `measured` or `imputed`. Add a row for each new session |
| `data/inbox/` | Drop an app export here to add it by hand |
| `pipeline/measures.py` | The measures: monthly and weekly weights, bulk and cut periods |
| `pipeline/build.py` | Builds `site/data.json`, with the smooth line, the seasonal and adaptive models with their forecasts, and the skinfolds; and `site/past.json`, what both models would have forecast on past dates |
| `pipeline/fetch.py` | Download from Renpho (unofficial, may stop working) |
| `site/` | The website, published by Vercel |
| `tools/build_body.py` | Makes the 3D body (`site/body.bin`) from MakeHuman assets (CC0). Not part of the weekly update |
| `.github/workflows/update.yml` | The weekly job. Run it at any time from the Actions tab |

## Settings

The job needs two repository secrets, under Settings > Secrets and variables >
Actions: `RENPHO_EMAIL` and `RENPHO_PASSWORD`.

Renpho allows one session per account, so every download signs the phone app
out. That is why the job runs once a week.

In the Renpho app, "Custom" is the high hip. Skinfolds saved as Custom 1
(abdomen), Custom 2 (arm) and Custom 3 (thigh) are read from there too.

## Run it on a computer

```
pip install -r requirements.txt pytest
python -m pipeline.update                   # rebuild site/data.json and site/past.json
python -m pipeline.update --import file.csv # add an app export
python -m pytest
python -m http.server -d site               # open http://localhost:8000
```

## Differences from the Stata code

Tests compare the results with Stata's output of 28 May 2026. The month, week
and day values and the bulk and cut periods are the same. Two things changed:

- **8-week mean:** Stata sorted the rows inside each block in random order, so
  blocks could start on the wrong day. Blocks are now always eight weeks.
- **Ties:** when two days share a week's lowest weight, the later day is used.
  Stata picked one at random.
