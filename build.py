"""Build the static dataset explorer for the 53 professions x 48 jurisdictions dataset.

Reads occupation.json and report.md for every profession x country of dataset.yml from the dataset folder
(<profession>/<country>/reports/) or from a zip of it, and writes docs/ (served by GitHub Pages): the web files plus

    data/summary.json         one compact record per pair, loaded at startup
    data/prof/<slug>.json     full occupation.json per country, one file per profession (lazy)
    data/reports/<slug>.json  report.md per country, one file per profession (lazy)
    data/search.json          regime / track / activity texts for full-text search (lazy)

The entry barrier is not computed here: it is read from the barriers folder of dataset.yml (pairs.csv, tracks.csv,
meta.json), written by src/barriers/ in the regulovane-profese repository.

    python build.py [--data DIR_OR_ZIP] [--barriers DIR] [--config dataset.yml] [--out docs]
"""
import argparse
import collections
import csv
import json
import re
import shutil
import statistics
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent
CONFIG = HERE / "dataset.yml"

LIC = {"licensed_automatic", "licensed_discretionary"}
TYPE_CODE = {"licensed_automatic": "la", "licensed_discretionary": "ld", "certification": "ce",
             "registration": "re", "unregulated": "un", None: "na"}
ENTITY_CODE = {"individual": "i", "business": "b", None: ""}


EU = {"austria", "belgium", "bulgaria", "croatia", "cyprus", "czechia", "denmark", "estonia", "finland", "france",
      "germany", "greece", "hungary", "ireland", "italy", "latvia", "lithuania", "luxembourg", "malta", "netherlands",
      "poland", "portugal", "romania", "slovak_republic", "slovenia", "spain", "sweden"}
NON_OECD = {"croatia", "romania", "bulgaria", "cyprus", "malta"}
SHORT_PROF = {
    "medical_doctor_general_practitioner": "General practitioner",
    "pharmacists_and_pharmacy_assistants_incl_pharmacy_technicians": "Pharmacists & assistants",
    "eye_care_optician_optometrist_orthoptist": "Eye care (optician etc.)",
    "special_needs_teachers_special_educators": "Special needs teachers",
    "vocational_and_higher_education_teachers": "Vocational & higher-ed teachers",
    "legal_services_attorney_legal_advisor": "Legal services (attorney)",
    "hotels_restaurants_and_catering": "Hotels & catering",
    "architectural_services_architect_interior_and_landscape_architect": "Architects",
    "construction_engineering_and_site_supervision": "Construction engineering",
    "building_contractors_and_construction_trades_excl_utility_networks_and_building_services": "Building contractors & trades",
    "plumbing_heating_gas_and_refrigeration_installation": "Plumbing, heating & gas",
    "motor_vehicle_repair_and_roadworthiness_testing_incl_periodic_technical_inspection_stk_emissions_testing":
        "Vehicle repair & inspection",
    "professional_drivers_lorry_bus_tram_taxi": "Professional drivers",
    "insolvency_administration_enforcement_and_debt_collection": "Insolvency & enforcement",
    "mediation_arbitration_and_court_experts": "Mediation, arbitration, experts",
    "financial_intermediation_and_investment_advice": "Financial intermediation",
    "travel_agencies_and_tour_operators": "Travel agencies",
    "crane_forklift_and_construction_machinery_operators": "Crane & machinery operators",
    "energy_auditing_and_energy_performance_certification": "Energy auditors",
    "clothing_textile_and_leather_crafts": "Clothing & leather crafts",
    "food_crafts_and_food_processing": "Food crafts",
    "agronomy_farming_and_horticulture": "Agronomy & farming",
    "paramedics_and_ambulance_crews": "Paramedics",
    "social_work_and_social_care": "Social work & care",
}
ISO = {"australia": "AU", "austria": "AT", "belgium": "BE", "bulgaria": "BG", "canada": "CA", "chile": "CL",
       "colombia": "CO", "costa_rica": "CR", "croatia": "HR", "cyprus": "CY", "czechia": "CZ", "denmark": "DK",
       "estonia": "EE", "finland": "FI", "france": "FR", "germany": "DE", "greece": "GR", "hungary": "HU",
       "iceland": "IS", "ireland": "IE", "israel": "IL", "italy": "IT", "japan": "JP", "korea": "KR", "latvia": "LV",
       "lithuania": "LT", "luxembourg": "LU", "malta": "MT", "mexico": "MX", "netherlands": "NL",
       "new_zealand": "NZ", "norway": "NO", "poland": "PL", "portugal": "PT", "romania": "RO",
       "slovak_republic": "SK", "slovenia": "SI", "spain": "ES", "sweden": "SE", "switzerland": "CH",
       "turkey": "TR", "united_kingdom": "GB"}
US_CODE = {"California": "US-CA", "Texas": "US-TX", "New York": "US-NY", "Florida": "US-FL", "Illinois": "US-IL",
           "Pennsylvania": "US-PA"}


def slug(text):
    from unidecode import unidecode
    return re.sub(r"[^a-z0-9]+", "_", unidecode(text).lower()).strip("_")


def fnum(x):
    return float(x) if x not in ("", None) else None


def load_barriers(folder):
    """Pair rows {(prof, ctry): row} and track rows {(prof, ctry, regime_slug, track_index): row} of the barriers folder."""
    with open(folder / "pairs.csv", encoding="utf-8") as f:
        pairs = {(r["profession"], r["country"]): r for r in csv.DictReader(f)}
    with open(folder / "tracks.csv", encoding="utf-8") as f:
        tracks = {(r["profession"], r["country"], r["regime_slug"], int(r["track_index"])): r for r in csv.DictReader(f)}
    return pairs, tracks, json.loads((folder / "meta.json").read_text())


def pair_record(o, bar, trk):
    """bar: the pair's row of pairs.csv; trk: {(regime_slug, track_index): row of tracks.csv}.

    Each track of a licensed regime gets the barrier labels for the detail view: _y years (with the prerequisite
    licence for a chained track; null when closed or not costable), _o open/chained/closed, _why the LLM's
    rationale, _pre the required regime of a chained track, _m 1 if the track sets its regime's cost."""
    regs = o["regimes"]
    for r in regs:
        for i, t in enumerate(r.get("qualification_tracks", [])):
            x = trk.get((r.get("slug"), i))
            if x is None:
                continue
            t["_y"] = fnum(x["years_with_prerequisite"])
            t["_o"] = x["status"]
            t["_why"] = x["rationale"] + (f" ({x['closed_reason'].replace('_', ' ')})" if x["closed_reason"] else "")
            if x["prerequisite_regime_slug"]:
                t["_pre"] = x["prerequisite_regime_slug"]
            t["_m"] = int(x["regime_min"] == "True")
    types = {r.get("regulation_type") for r in regs}
    # Regulation status by the mix of regimes in the pair:
    #   3 licensed regimes only (registration may sit beside them; no lawful unregulated way to practise)
    #   2 licensed + unregulated regimes (part of the work needs a licence, part is open; voluntary certification counts as open)
    #   1 registration or certification, no licence
    #   0 unregulated regimes only
    open_types = {"unregulated", "certification", None}
    if types & LIC:
        status = 2 if types & open_types else 3
    else:
        status = 1 if types & {"registration", "certification"} else 0

    open_tracks = [t for r in regs if r.get("regulation_type") in LIC for t in r.get("qualification_tracks", [])]
    b = fnum(bar["barrier"])
    rec = {
        "s": status,
        # barrier: median over licensed regimes of the cheapest open track (bmin/bmax: range over those regimes,
        # bn: regimes costed, bc: licensed regimes with tracks, none open to a newcomer)
        "b": round(b, 3) if b is not None else None,
        "bmin": fnum(bar["barrier_min"]), "bmax": fnum(bar["barrier_max"]),
        "bn": int(bar["n_regimes_used"]), "bc": int(bar["n_regimes_closed"]),
        # 1 if any track of a licensed regime requires a professional exam; None if no track is recorded
        "ex": int(any(t.get("professional_exam_required") for t in open_tracks)) if open_tracks else None,
        "ch": int(any(r.get("chamber_membership_required") for r in regs if r.get("regulation_type") in LIC))
        if types & LIC else None,
        "t": int(any(r.get("title_protection") for r in regs)),
        "r": [[r.get("name", "")[:90], TYPE_CODE.get(r.get("regulation_type"), "na"),
               ENTITY_CODE.get(r.get("regulated_entity"), ""), int(bool(r.get("title_protection"))),
               len(r.get("qualification_tracks", [])), int(bool(r.get("reserved_activities")))] for r in regs],
    }
    return rec


def read_pairs(data, profs, ctrys):
    """Yield (prof_slug, ctry_slug, file name, text) for occupation.json and report.md of every pair.

    data is the dataset folder or a zip of it. The folder is on a slow network mount, so the known paths are read
    in parallel instead of walking the tree."""
    want = {(p["slug"], c["slug"]) for p in profs for c in ctrys}
    if data.suffix == ".zip":
        with zipfile.ZipFile(data) as z:
            for name in z.namelist():
                parts = name.split("/")
                if "_interrupted" in parts or len(parts) < 4 or parts[-2] != "reports":
                    continue
                if (parts[-4], parts[-3]) in want and parts[-1] in ("occupation.json", "report.md"):
                    yield parts[-4], parts[-3], parts[-1], z.read(name).decode("utf-8", "replace")
        return

    def read(job):
        prof, ctry, fname = job
        f = data / prof / ctry / "reports" / fname
        return prof, ctry, fname, f.read_text(encoding="utf-8", errors="replace") if f.exists() else None

    jobs = [(p, c, f) for p, c in sorted(want) for f in ("occupation.json", "report.md")]
    with ThreadPoolExecutor(32) as ex:
        for prof, ctry, fname, text in ex.map(read, jobs):
            if text is not None:
                yield prof, ctry, fname, text


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--config", default=str(CONFIG))
    ap.add_argument("--data", help="dataset folder or zip (default: data in the config)")
    ap.add_argument("--barriers", help="barriers folder (default: barriers in the config)")
    ap.add_argument("--out", default=str(HERE / "docs"))
    args = ap.parse_args()
    out = Path(args.out)

    cfg = yaml.safe_load(Path(args.config).read_text())
    data = Path(args.data or cfg["data"])
    bar_pairs, bar_tracks, bar_meta = load_barriers(Path(args.barriers or cfg["barriers"]))
    trk_by_pair = collections.defaultdict(dict)
    for (bp, bc, rs, ti), x in bar_tracks.items():
        trk_by_pair[(bp, bc)][(rs, ti)] = x
    prof_names = cfg["professions"]
    ctry_names = cfg["countries"]
    tier2_start = prof_names.index("Physiotherapy and massage")
    profs = []
    for i, n in enumerate(prof_names):
        s = slug(n)
        profs.append({"slug": s, "name": n, "short": SHORT_PROF.get(s, re.sub(r"\s*\(.*\)", "", n)),
                      "tier": 1 if i < tier2_start else 2})
    ctrys = []
    for n in ctry_names:
        s = slug(n)
        us = n.startswith("United States")
        name = "US – " + re.sub(r".*state\s+(.*)\)", r"\1", n) if us else n
        code = US_CODE[name[5:]] if us else ISO[s]
        ctrys.append({"slug": s, "name": name, "code": code,
                      "eu": s in EU, "oecd": s not in NON_OECD, "us": us})
    P = {p["slug"]: i for i, p in enumerate(profs)}
    C = {c["slug"]: i for i, c in enumerate(ctrys)}

    occ = collections.defaultdict(dict)
    reports = collections.defaultdict(dict)
    pairs = [None] * (len(profs) * len(ctrys))
    search = []
    n_regimes = 0
    for prof, ctry, fname, text in read_pairs(data, profs, ctrys):
        if fname == "occupation.json":
            o = json.loads(text)
            assert (prof, ctry) in bar_pairs, f"no barrier row for {prof} / {ctry}"
            rec = pair_record(o, bar_pairs[(prof, ctry)], trk_by_pair[(prof, ctry)])
            pi, ci = P[prof], C[ctry]
            idx = pi * len(ctrys) + ci
            pairs[idx] = rec
            occ[prof][ctry] = o
            n_regimes += len(o["regimes"])
            for ri, r in enumerate(o["regimes"]):
                search.append([idx, ri, "r", r.get("name", "")])
                for sp in r.get("regulated_specializations", []):
                    search.append([idx, ri, "s", sp])
                for t in r.get("qualification_tracks", []):
                    search.append([idx, ri, "t", t.get("track_name", "")])
                for a in r.get("reserved_activities", []):
                    txt = a.get("activity", "")
                    if a.get("threshold"):
                        txt += " — " + a["threshold"]
                    search.append([idx, ri, "a", txt])
        elif fname == "report.md":
            reports[prof][ctry] = text

    missing = [(profs[i // len(ctrys)]["slug"], ctrys[i % len(ctrys)]["slug"]) for i, r in enumerate(pairs) if r is None]
    assert not missing, f"missing pairs: {missing[:5]} ... ({len(missing)})"
    print(f"pairs {len(pairs)}, regimes {n_regimes}, status {collections.Counter(p['s'] for p in pairs)}, "
          f"barrier computable {sum(p['b'] is not None for p in pairs)}, reports {sum(map(len, reports.values()))}")

    if out.exists():
        shutil.rmtree(out)
    (out / "data" / "prof").mkdir(parents=True)
    (out / "data" / "reports").mkdir(parents=True)
    for f in (HERE / "web").glob("*"):
        shutil.copy(f, out / f.name)
    (out / ".nojekyll").touch()  # GitHub Pages: serve the files as they are

    def dump(path, obj):
        path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    meta = {"model": cfg.get("model"), "run": cfg.get("run"), "built": date.today().isoformat(),
            "barrier_model": ", ".join(bar_meta["label_models"]), "barrier_labelled": bar_meta["labelled"]["last"][:10],
            "n_pairs": len(pairs), "n_regimes": n_regimes,
            "n_tracks": sum(len(r.get("qualification_tracks", [])) for d in occ.values() for o in d.values()
                            for r in o["regimes"]),
            "n_activities": sum(len(r.get("reserved_activities", [])) for d in occ.values() for o in d.values()
                                for r in o["regimes"])}
    dump(out / "data" / "summary.json", {"meta": meta, "profs": profs, "ctrys": ctrys, "pairs": pairs})
    for p in profs:
        dump(out / "data" / "prof" / f"{p['slug']}.json", occ[p["slug"]])
        dump(out / "data" / "reports" / f"{p['slug']}.json", reports[p["slug"]])
    dump(out / "data" / "search.json", search)

    sizes = {k: sum(f.stat().st_size for f in (out / "data" / k).glob("*.json")) / 1e6 for k in ("prof", "reports")}
    print(f"summary {(out / 'data' / 'summary.json').stat().st_size / 1e3:.0f} KB, "
          f"search {(out / 'data' / 'search.json').stat().st_size / 1e6:.1f} MB, "
          f"prof {sizes['prof']:.1f} MB, reports {sizes['reports']:.1f} MB")
    med = statistics.median(p["b"] for p in pairs if p["b"] is not None)
    print(f"median barrier {med:.2f} y")


if __name__ == "__main__":
    main()
