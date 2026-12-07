"""Build the static dataset explorer for the 53 professions x 48 jurisdictions dataset.

Reads occupation.json and report.md for every profession x country of dataset.yml from the dataset folder
(<profession>/<country>/reports/) or from a zip of it, and writes docs/ (served by GitHub Pages): the web files plus

    data/summary.json         one compact record per pair, loaded at startup
    data/prof/<slug>.json     full occupation.json per country, one file per profession (lazy)
    data/reports/<slug>.json  report.md per country, one file per profession (lazy)
    data/search.json          regime / track / activity texts for full-text search (lazy)

    python build.py [--data DIR_OR_ZIP] [--config dataset.yml] [--out docs]
"""
import argparse
import collections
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

# Entry-barrier rubric (same as tmp/kapitola_dataset_obrazky/bariera.py in regulovane-profese). Model candidate: an adult with general
# upper-secondary education and no field-specific education or practice. Every track of every regime is costed
# as education years + practice years + 0.25 for an exam; no track is excluded. The pair's barrier is the
# median cost over all tracks of the pair's licensed regimes (automatic or discretionary).
EDU_YEARS = {"post_secondary_non_tertiary": 2, "short_cycle_tertiary": 2, "bachelor": 3, "master": 5, "doctorate": 8}
SECONDARY = {"primary", "lower_secondary", "upper_secondary_general", "upper_secondary_vocational"}
COURSE = re.compile(r"(?i)rekvalifik|requalif|retrain|\bNSK\b|course|kurz|lehrgang|training programme|short training")
W_PRACTICE, EXAM_Y, COURSE_Y = 1.0, 0.25, 0.25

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


def track_years(t):
    """Years for one track for the model candidate; None if the practice years are not recorded."""
    if t.get("practice_years") is None:
        return None
    lvl, field = t.get("education_level"), t.get("education_field_prescribed")
    if COURSE.search(t.get("track_name", "")) and lvl not in EDU_YEARS:
        edu = COURSE_Y
    elif lvl in EDU_YEARS:
        edu = EDU_YEARS[lvl]
    elif lvl in SECONDARY:
        edu = 1.5 if field else 0.0
    else:
        edu = COURSE_Y if (field or t.get("course_cost_eur")) else 0.0
    return edu + W_PRACTICE * t["practice_years"] + (EXAM_Y if t.get("professional_exam_required") else 0.0)


def pair_record(o):
    regs = o["regimes"]
    for r in regs:
        for t in r.get("qualification_tracks", []):
            t["_y"] = track_years(t)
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

    # all tracks of licensed regimes; the pair's barrier is the median cost over them
    open_tracks = [t for r in regs if r.get("regulation_type") in LIC for t in r.get("qualification_tracks", [])]
    costs = [t["_y"] for t in open_tracks if t["_y"] is not None]
    rec = {
        "s": status,
        "b": round(statistics.median(costs), 3) if costs else None,
        "bk": len(costs),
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
    ap.add_argument("--out", default=str(HERE / "docs"))
    args = ap.parse_args()
    out = Path(args.out)

    cfg = yaml.safe_load(Path(args.config).read_text())
    data = Path(args.data or cfg["data"])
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
            rec = pair_record(o)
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
