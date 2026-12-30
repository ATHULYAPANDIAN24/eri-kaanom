# Eri Kaanom

**Type your street in Chennai. See if it was a lake.**

Live: **https://athulyapandian24.github.io/eri-kaanom/** (English, with Tamil one tap away. No login.)

In a hurry? [Watch it in 45 seconds](https://athulyapandian24.github.io/eri-kaanom/video.mp4).

![The opening, the answer for Kannagi Nagar, and one marsh in 2017 and in 2026](docs/screens.jpg)

*Eri kaanom* (ஏரி காணோம்) is Tamil for "the lake is missing". It nods to a film joke in which a man reports his missing well to the police.

## The problem

Homes in Chennai are rented and sold on old lake beds, and the family finds out in the first big rain. The land records are online, but you need a survey number and old land words to read them. A street name gets you nowhere.

Hyderabad's lake agency opened a [lake check for home buyers](https://www.siasat.com/hydraa-launches-portal-to-check-ftl-before-buying-homes-3540671/) in September 2026. In Chennai, paid property sites check one plot at a time, and some map today's water. Eri Kaanom is free, starts from the street name and shows how each of 931 lakes, ponds and marshes changed since 2017.

1. **Search** a street, area, school or lake, in English or Tamil. Spelling is forgiven: *velacheri*, *pallikarnai* and *வேளச்சேரி* all work.
2. **Go there.** The map flies to the spot, over the whole city in 3D. Press play to see the same ground every year from 2017 to this season.
3. **Get an answer.** Inside a lake, water seen here before, a lake close by, or nothing seen, with the evidence and the lakes within a kilometre. A street or an area is bigger than one spot, so there it also says how many lakes around it turned into hard ground.
4. **Act.** What to ask before paying, the way to the government's own land check, directions, and a "missing" poster to share. Where ground turned hard this season, there is also a ready letter that asks the government to come and check. You copy it into the Chief Minister's helpline (1100). It blames nobody, and it is not offered for older ground, where families may have lived for years.

## What it found

| | |
|---|---|
| Lakes, ponds and marshes watched | 931 |
| Missing (half or more is hard ground) | 44 |
| Shrinking since 2018 | 36 |
| Lake and marsh turned into hard ground since 2018 | 77.5 hectares, in 91 places |
| New spots this season | 40 |
| Buildings inside lake and marsh outlines | 2,496 in 2016, 4,029 in 2023 |

As of 30 December 2026. The site has today's numbers. "Hard ground" means buildings, roads, concrete or filled soil. It does not always mean houses.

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

## What moves on the map, and why

| You see | It is |
|---|---|
| Water rising and falling in a lake | The share of that lake under water, month by month, as the satellite measured it. The blue area is exactly that share. Where it retreats to comes from 38 years of water records (`engine/basins.py`, `web/water.js`). |
| Buildings growing out of the ground | 1,362,710 buildings, each in the first year Google's yearly map shows it (`engine/city.py`, `web/city.js`) |
| Red | Ground inside a lake or marsh that is hard today, from the year it turned hard (`engine/publish.py`) |
| The word "lake?" in the headline | A gauge. It is as full as all the city's lakes together in the month shown. |
| Lights on the roads, ripples under your finger | Decoration. The lights go out when you explore the map, so that every dot there means something. |

The city is one of our own file formats: 19 MB for all buildings, cut into 307 squares that load as you fly over them. A worker turns each square into walls and roofs, and our WebGL layers draw them on a [MapLibre](https://maplibre.org) map. A first visit loads about 3.4 MB.

A slow phone gets fewer pixels and calmer water. If even that crawls, or the phone has no WebGL, the page changes to photos by itself and search goes on working. If you switched motion off, nothing moves by itself.

## How sure are we?

- We replayed 2022, 2023 and 2024 with only the photos of that time. Of all 37 alarms, 26 are buildings on the 2025 land map, which others made (`python -m engine.replay`). So about 3 in 10 are not.
- Our detector learned from the 2017 and 2023 seasons, and that same map in older years was one of its teachers. So we also trained a copy on 2017 alone and replayed again: 27 of 40 (`python -m engine.replay --strict`).
- 87% of the land we call lost is also built on in that map.
- In lakes and a season it never trained on, the detector finds 80% of built ground and wrongly flags 1 to 2% of open lake. One look is never enough for us: ground counts as lost only if it was lake or marsh in 2017 and in 2018, and hard in both of the last two finished seasons.

What it cannot do:

- It does not catch everything. It shows only ground that looked hard to us in two seasons in a row, so new fill can take up to a year to appear. The yearly land map has 53 places in lakes that it calls built since 2021 and that were there by 2023; our site shows 15. On the other 38, Google's building map sees a house on only 2, so we wait for our own photos. Bare fill without houses can be among them.
- It shows what satellites saw. It is not a land record, and it never says who owns a plot or whether work was allowed.
- A photo square is 10 m wide. Places under half a hectare are listed but not judged.
- Lakes filled before 1984 do not show up. T. Nagar stands on one.
- Lake outlines come from OpenStreetMap and can be wrong.
- Heights and building years are Google's estimates. The page draws buildings 1.5 times as tall so that they can be seen. Buildings inside lakes are traced from the yearly map and simplified, so do not count the boxes: the counts above come straight from Google's data.

## Run it

```bash
pip install -r requirements.txt
python -m http.server -d web        # the site, with the data in this repository
python -m engine.update             # look for new satellite passes, about a minute
python -m engine.build places homes land part 2025-wet water 2025 publish     # rebuild parts from the sources
python -m engine.build city streets sea basins                                # and the 3D city
```

Tests:

```bash
pip install -r requirements-dev.txt && python -m pytest tests
node --test tests/search.test.js tests/check.test.js tests/words.test.js tests/letter.test.js tests/city.test.js
npm install --no-save playwright && node --test tests/page.test.js
```

The last line opens the real page in a browser: on five screen sizes, in both languages, with and without the 3D map.

`.github/workflows/site.yml` runs the nightly look and puts the site online. GitHub's timer is free, but it is often late or skips a turn: in the first night, one of six tries came. So the robot tries every hour, and `engine/night.py` lets only the first try after 9 pm do the work. In a fork, first choose **GitHub Actions** under Settings > Pages. `tests.yml` runs on every push.

## On AWS

`aws/template.yaml` is the same system as one SAM stack. Here the timer is EventBridge Scheduler: it starts within the minute, tries again after a failure, and tells the team if that does not help.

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
| `tests/` | Engine, AWS functions, search, the 3D city, and the whole page in a real browser |
| `tools/` | Takes the still pictures the page shows while the map loads |

## Sources

| What | From | Terms |
|---|---|---|
| Satellite photos | Copernicus Sentinel-2, through [AWS Open Data](https://registry.opendata.aws/sentinel-2-l2a-cogs/) | Free with credit |
| Lake outlines, buildings, streets, places | [Overture Maps](https://overturemaps.org), with © OpenStreetMap contributors | ODbL / CDLA |
| Water 1984 to 2021 | [Global Surface Water](https://global-surface-water.appspot.com), EC JRC / Google | Free with credit |
| Yearly land map | [Impact Observatory, Microsoft, Esri](https://registry.opendata.aws/io-lulc/) | CC BY 4.0 |
| Building years and heights | [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) | CC BY 4.0 |
| Map code | [MapLibre GL JS](https://maplibre.org), [earcut](https://github.com/mapbox/earcut) | BSD-3, ISC |
| Fonts | [Anek Latin and Anek Tamil](https://github.com/EkType/Anek) | OFL |

## Where it came from

Our DEXATHON 2026 project NEERKATTI watched one marsh, Pallikaranai. This is a new project with new code, started on 26 December 2026 for KAIROS.

| | NEERKATTI | Eri Kaanom |
|---|---|---|
| Covers | One wetland | The whole city: 931 lakes, ponds and marshes |
| Starts from | A list of 36 changed patches | Your street, typed in English or Tamil |
| Answers | Did this patch of marsh change? | Was my street a lake, and what do I ask before I pay? |
| Water | One photo after the 2021 floods | How full 477 lakes were, month by month since 2017 |
| Detector | Google's ready-made land labels, run once | Our own small model, run on every new satellite pass |
| New photos | When somebody runs the scripts | A robot looks every night |
| Tested on | Its 10 biggest patches, checked by eye | 37 alarms replayed over three past years |
| Letter to the government | Complaint and RTI letters, to three offices | One neutral letter for fresh changes, to the Chief Minister's helpline |
| Photos sent in by people | Yes, checked by an AI | No |
| Looks like | A flat map | A 3D city that grows year by year |

The code is under the MIT licence. The data keeps the terms above.
