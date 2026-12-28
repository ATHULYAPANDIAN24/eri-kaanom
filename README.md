# ஏரி காணோம்! Eri Kaanom

**Type your street in Chennai. See if it was a lake.**

Live: **https://athulyapandian24.github.io/eri-kaanom/** (Tamil and English, no login)

![The home page, one shrinking marsh, and the old-water layer near Karapakkam](docs/screens.jpg)

The name means "the lake is missing". It nods to a Tamil film joke in which a man reports his missing well to the police.

## The problem

Homes in Chennai are rented and sold on old lake beds, and the family finds out in the first big rain. The land records are online, but you need a survey number and old land words to read them. A street name gets you nowhere.

Eri Kaanom starts from the street name.

1. **Search** a street, area, school or lake, in Tamil or English. Spelling is forgiven: *velacheri*, *pallikarnai* and *வேளச்சேரி* all work.
2. **Go there.** The map flies to the spot. Press play to see the same ground every year from 2017 to this season.
3. **Get an answer.** Inside a lake, water seen here before, a lake close by, or nothing seen, with the evidence.
4. **Act.** What to ask before paying, the way to the government's own land check, directions, and a "missing" poster to share.

## What it found

| | |
|---|---|
| Lakes, ponds and marshes watched | 931 |
| Missing (half or more is hard ground) | 44 |
| Shrinking since 2018 | 36 |
| Lake and marsh turned into hard ground since 2018 | 77.5 hectares, in 91 places |
| New spots this season | 40 |
| Buildings inside lake and marsh outlines | 2,496 in 2016, 4,029 in 2023 |

As of 26 December 2026. The site has today's numbers. "Hard ground" means buildings, roads, concrete or filled soil. It does not always mean houses.

## It runs by itself

```mermaid
flowchart LR
  S[Sentinel-2 satellite<br>new pass every 2 to 5 days] --> A[AWS Open Data<br>free photos]
  A --> E[engine.update<br>once a day]
  E --> C{Clouds?}
  C -->|clear enough| W[Water in every lake]
  C -->|clear enough| D[Detector: lake or hard ground?]
  D --> R[Compare with earlier seasons]
  R --> G{Too strange<br>to be true?}
  W --> G
  G -->|no| P[Website, alarms, feed]
  G -->|yes| X[Stop. Yesterday's map stays]
```

- **The detector** (`engine/detector.py`) is our own small model: 77 colour and roughness numbers per 10 m square, plain NumPy, no GPU. It learned from places where two maps made by others agree. `python -m engine.train` trains and tests it again from nothing.
- **An alarm** needs lake or marsh in four earlier seasons and hard ground in two photo sets in a row. A lake that is only dry does not count (`engine/rules.py`).
- **"Lost"** needs hard ground in both of the last two finished seasons.
- **A safety stop** refuses to publish if the numbers jump in a way real lakes do not.

## How sure are we?

- We replayed 2022, 2023 and 2024 with only what was known then. Of 37 alarms, 26 are buildings on the independent 2025 land map (`python -m engine.replay`). So about 3 in 10 are not.
- 87% of the land we call lost is also built on in that map.
- In lakes and a season it never trained on, the detector finds 80% of built ground and wrongly flags 1 to 2% of open lake.

What it cannot do:

- It shows what satellites saw. It is not a land record, and it never says who owns a plot or whether work was allowed.
- A photo square is 10 m wide. Places under half a hectare are listed but not judged.
- Lakes filled before 1984 do not show up. T. Nagar stands on one.
- Lake outlines come from OpenStreetMap and can be wrong.

## Run it

```bash
pip install -r requirements.txt
python -m http.server -d web        # the site, with the data in this repository
python -m engine.update             # look for new satellite passes, about a minute
python -m engine.build places homes land part 2025-wet water 2025 publish     # rebuild parts from the sources
```

Tests:

```bash
pip install -r requirements-dev.txt && python -m pytest tests
node --test tests/search.test.js tests/check.test.js tests/words.test.js
npm install --no-save playwright && node --test tests/page.test.js
```

`.github/workflows/site.yml` runs the daily look and puts the site online. In a fork, first choose **GitHub Actions** under Settings > Pages. `tests.yml` runs on every push.

## On AWS

`aws/template.yaml` is the same system as one SAM stack.

```mermaid
flowchart LR
  T[EventBridge Scheduler<br>9:07 pm daily] --> L[Lambda container<br>engine.update]
  L <--> B[(S3)]
  B --> F[CloudFront] --> U((Phone))
  U --> H[API Gateway] --> K[Lambda<br>check, lake, follow]
  K --> N[SNS e-mail per lake]
  K <--> Q[(DynamoDB<br>limits, sent alarms)]
  L --> N
  L <--> Q
  L -. fails three times .-> Z[SQS dead letters] --> M[CloudWatch alarm] --> Y[Team e-mail]
```

```bash
sam build -t aws/template.yaml && sam deploy --guided
aws s3 sync web s3://BUCKET/site && aws s3 sync state s3://BUCKET/state      # first time only
```

Then put the API address in `web/config.json` and the "Tell me when it changes" form appears.

**Status:** not deployed yet. Both functions were run in Amazon's Lambda image, held to 3 GB of memory, against a local stand-in for S3, SNS and DynamoDB. The daily job took 50 seconds.

## Where things are

| Folder | What |
|---|---|
| `engine/` | Reads satellites and maps, decides, writes the site's data |
| `web/` | The site: plain HTML, CSS and JavaScript, no build step |
| `state/` | What the engine remembers between runs (3 MB) |
| `aws/` | The stack, its two functions and their image |
| `tests/` | Engine, AWS functions, search, and the whole page in a real browser |

## Sources

| What | From | Terms |
|---|---|---|
| Satellite photos | Copernicus Sentinel-2, through [AWS Open Data](https://registry.opendata.aws/sentinel-2-l2a-cogs/) | Free with credit |
| Lake outlines, streets, places | [Overture Maps](https://overturemaps.org), with © OpenStreetMap contributors | ODbL / CDLA |
| Water 1984 to 2021 | [Global Surface Water](https://global-surface-water.appspot.com), EC JRC / Google | Free with credit |
| Yearly land map | [Impact Observatory, Microsoft, Esri](https://registry.opendata.aws/io-lulc/) | CC BY 4.0 |
| Buildings by year | [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) | CC BY 4.0 |
| Map code, font | [Leaflet](https://leafletjs.com), [Anek Tamil](https://github.com/EkType/Anek) | BSD-2, OFL |

## Where it came from

Our DEXATHON 2026 project NEERKATTI watched one marsh, Pallikaranai. This is a new project with new code, started on 26 December 2026 for KAIROS: every lake in the city, a search box, and a robot that keeps it up to date.

The code is under the MIT licence. The data keeps the terms above.
