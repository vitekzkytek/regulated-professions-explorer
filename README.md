# Regulated professions explorer

Interactive explorer of entry regulation (occupational licensing, registration, certification) for
53 professions in 48 jurisdictions: OECD members, EU members outside the OECD, and six US states.

The data come from an LLM-based research pipeline (`regulovane-profese`): for every profession × jurisdiction
a research agent writes a sourced report, and a second agent extracts it into a structured record
(regimes, qualification tracks, reserved activities). The entry barrier is computed there too (`src/barriers/`:
an LLM labels each qualification track as open or closed to a newcomer, a fixed table turns open tracks into years);
`build.py` only reads its output.

## Layout

```
dataset.yml   which dataset to build from: data folder, barriers folder, run date, model, professions and countries in display order
build.py      dataset folder (or zip) -> docs/
web/          page source: index.html, app.js, style.css
docs/         built site, served by GitHub Pages (Settings -> Pages -> main, /docs)
```

## Rebuild and publish

```bash
pip install -r requirements.txt   # pyyaml, unidecode
python build.py                    # reads `data:` and `barriers:` from dataset.yml; or --data DIR_OR_ZIP --barriers DIR
git add -A && git commit -m "Rebuild" && git push
```

`build.py` deletes and rewrites `docs/` on every run. Edit the page in `web/`, never in `docs/`.
