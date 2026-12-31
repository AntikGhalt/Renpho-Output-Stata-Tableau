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
| `data/girths.csv` | Tape measurements in cm, one row per session. Every download replaces the file with what Renpho has |
| `data/girth_corrections.csv` | Tape values typed wrongly in the app, with the right one. They are applied when the data is read, so a download does not undo them |
| `data/thickness.csv` | Skinfolds in cm, by date. `source` says if they were `measured` or `imputed`; `note` is free text. Add a row for each new session |
| `data/profile.json` | Sex and height, for the 3D body: see [below](#sex-and-height) |
| `data/reading.json` | Bulk, cut and stable periods read by Claude, up to the date in `through`. Later weigh-ins have no period until a new reading: see [below](#the-ai-reading) |
| `data/inbox/` | Drop an app export here to add it by hand. A file that cannot be read stays there and is reported in the Actions tab |
| `pipeline/measures.py` | The measures: monthly and weekly weights, bulk and cut periods |
| `pipeline/build.py` | Builds `site/data.json`, with the smooth line, the seasonal and adaptive models with their forecasts, and the skinfolds; and `site/past.json`, what both models would have forecast on past dates |
| `pipeline/fetch.py` | Download from Renpho (unofficial, may stop working) |
| `site/` | The website, published by Vercel |
| `tools/build_body.py` | Makes the 3D bodies (`site/body.bin`, and `site/body-female.bin` with `female`) from MakeHuman assets (CC0). Not part of the weekly update |
| `docs/whole-body-methodology.md` | How the 3D body is made |
| `.github/workflows/update.yml` | The weekly job. Run it at any time from the Actions tab |
| `.github/workflows/reading.yml` | Publishes a new AI reading: see [below](#the-ai-reading) |
| `.github/workflows/simulation.yml` | Keeps the branch `claude/simulated-woman` up to date with `main`. That branch shows the site with invented measurements of a woman, and is never merged |
| `.github/workflows/tests.yml` | Runs the tests on every pull request and every change of `main` |

## Settings

The job needs two repository secrets, under Settings > Secrets and variables >
Actions: `RENPHO_EMAIL` and `RENPHO_PASSWORD`.

Renpho allows one session per account, so every download signs the phone app
out. That is why the job runs once a week.

In the Renpho app, Custom 1 is the high hip. Skinfolds saved as Custom 2
(thigh), Custom 3 (abdomen) and Custom 4 (arm) are read from there too.

## Sex and height

The 3D body is a man's or a woman's, and the tape is read against the height.
Both come from the Renpho profile at every download, and are saved in
`data/profile.json`. In a public repository they are public, like the tape
values.

Renpho does not document its code for sex. We use 0 for women and 1 for men, as
the scale itself does. To choose by hand, or without a download, write the file
yourself; `"locked": true` stops the download from changing it:

```
{"sex": "female", "height_cm": 165, "locked": true}
```

To use this repository for somebody else, also replace the files in `data/`.
The body appears once every tape site was measured at least once, high hip
(Custom 1) included.

## The AI reading

The dashboard shows two versions of the bulk and cut periods. "Derivative" is
calculated at every update. "AI reading" is a judgement, saved in
`data/reading.json`. The weekly download never changes that file: it only counts
the weigh-ins that wait for the next reading. A scheduled task in the Claude
project makes the new reading every Monday, some hours after the download.

For a new reading:

1. Run `python -m pipeline.reading`, which prints the weekly minimums and the
   present periods. Read the whole history, not only the new weeks. Earlier
   periods and notes can change when later weeks show them in another light.
2. Edit `data/reading.json`. Each period starts on the day the one before ends.
   A bulk or a cut moves weight by at least 2 kg, and a stable period lasts at
   least two months. Only the last period may be smaller, with certainty `low`.
   Notes are about weight only, never about the tape measurements. Set `through`
   to the last weigh-in and `read_on` to the day of the reading.
3. Run `python -m pipeline.reading` again to see the figures, and
   `python -m pytest -k reading`.
4. Push the file to any branch, then run the "Place AI reading" action with the
   name of that branch. It takes only `data/reading.json` from the branch, tests
   it, rebuilds the data of `main` and publishes. It waits for the weekly
   download if that is running, so the two never overwrite each other.

## Run it on a computer

```
pip install -r requirements.txt pytest
python -m pipeline.update                   # rebuild site/data.json and site/past.json
python -m pipeline.update --import file.csv # add an app export
python -m pytest
python -m http.server -d site               # open http://localhost:8000
```

## Differences from the Stata code

Tests compare the results with Stata's output of 28 May 2026. With Stata's own
weeks, the month values are the same. These rules were changed on purpose:

- **Weeks** run from Monday to Sunday. Stata's began on the weekday of
  1 January and moved only the Sunday back, so a week could span 21 days.
- **Bulk and cut:** direction and size of a period both start from the last
  month of the period before. Stata took the direction from inside the period.
- **Last year:** the last 12 calendar months against the 12 before. Stata's
  52 weeks often gave 13 months against 12.
- **8-week and season means** are dated in the middle of their interval. The
  blocks are always eight weeks; Stata's could start on the wrong day.
- **Ties:** when two days share a week's lowest weight, the later day is used.
  Stata picked one at random.
