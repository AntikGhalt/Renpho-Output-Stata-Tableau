"""Bring the data up to date and rebuild the website's data file.

    python -m pipeline.update                 rebuild only
    python -m pipeline.update --fetch         download from Renpho, then rebuild
    python -m pipeline.update --import X.csv  add an app export, then rebuild
"""
import argparse
import sys

from . import build, load


def check(old, new, added):
    """Stop before saving if the new rows cannot be this person's weight."""
    rows = new[~new["datetime"].isin(old["datetime"])]
    usual = old["weight_kg"].tail(60).median()
    odd = rows[(rows["weight_kg"] - usual).abs() > 25]
    if len(odd):
        raise SystemExit("Stopped: some new weights are more than 25 kg from the usual one.")
    # Matching rows are skipped, so a first run that adds hundreds means that
    # the server's clock or units differ from the app export.
    if added > 200:
        raise SystemExit("Stopped: too many new rows, the duplicate check probably failed.")


def main(argv=None):
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--fetch", action="store_true")
    args.add_argument("--save-girths", action="store_true",
                      help="also save the tape measurements (they become public)")
    args.add_argument("--import", dest="files", nargs="*", default=[])
    args = args.parse_args(argv)

    data = load.read_renpho()
    sources = [load.read_app_export(f) for f in args.files]
    if args.fetch:
        from .fetch import fetch
        try:
            scale, girths, profile = fetch()
        except Exception as error:
            # The library's message can hold account details; print the type only.
            code = getattr(error, "code", None)
            sys.exit(f"Could not read from Renpho: {type(error).__name__} (code {code}). "
                     "Nothing was changed.")
        sources.append(scale)
        load.write_profile(profile)
        if args.save_girths and len(girths):
            load.write_girths(girths)
    for new in sources:
        merged, added = load.merge_new(data, new)
        check(data, merged, added)
        data = merged
        print(f"New weigh-ins: {added}")
    if sources:
        load.write_renpho(data)
    build.build(data, load.read_fit(), load.read_girths(), load.read_thickness())


if __name__ == "__main__":
    main()
