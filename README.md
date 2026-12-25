# imdf-validator

Checks an IMDF 1.0.0 indoor map ([OGC 20-094](https://docs.ogc.org/cs/20-094/index.html)) and tells you what to fix. It runs in the browser, in Node and from the command line. It has no dependencies and never uploads your files.

Try it without installing anything: **https://hallar.fi/tools/imdf-validator**

## Command line

Node 20 or later.

```bash
npx github:gethallar/imdf-validator venue.zip
npx github:gethallar/imdf-validator ./folder --md > report.md
npx github:gethallar/imdf-validator unit.geojson level.geojson --json
```

| Option | What it does |
| --- | --- |
| `--json` | Whole report as JSON |
| `--md` | Report as Markdown |
| `--strict` | Warnings also make the command fail |
| `--sample <folder>` | Writes a small invented dataset to try the tool with |

Exit codes: `0` no violations, `1` violations found, `2` the files could not be read.

### As a check in GitHub Actions

```yaml
- uses: actions/setup-node@v7
  with: { node-version: 22 }
- run: npx --yes github:gethallar/imdf-validator venue.zip
```

## In code

```bash
npm install github:gethallar/imdf-validator
```

```js
import { load, validate, toMarkdown } from 'imdf-validator'

const input = await load([{ name: 'venue.zip', bytes: new Uint8Array(await file.arrayBuffer()) }])
const report = validate(input.files, input)

report.score        // 0 to 100
report.violations   // number of violations
report.issues       // [{ rule, severity, title, fix, count, items: [{ message, type, id, name }] }]
toMarkdown(report)
```

`validate()` is synchronous and deterministic: the same files always give the same report. A dataset with 2,000 units takes about a second, so in a browser run it in a Web Worker.

## What it checks

- **Archive:** files present, valid JSON and GeoJSON, manifest, exactly one venue.
- **Features:** ids (version 4 UUID, unique), `feature_type`, geometry type, longitude and latitude ranges.
- **Polygons:** closed rings, outlines that cross themselves, winding direction.
- **Properties:** categories against the standard's lists, names, ordinals, ISO 3166 country and province codes.
- **References:** every `level_id`, `unit_id`, `building_ids`, `anchor_id`, `address_id` and the rest must exist.
- **Position:** units and other shapes inside their level, everything inside the venue, anchors inside their unit, openings on a wall, units that overlap.

Rule names and severities follow the published [IMDF Validations](https://docs.ogc.org/cs/20-094/Validations/index.html). Checks that are not in that list are marked `own: true`.

Distances use a tolerance of 2 cm for "inside" and 10 cm for overlaps and openings, because seven decimals of a degree are about one centimetre. See `TOLERANCE`.

### Score

It starts at 100. Each rule with violations takes off 8 to 20 points and each rule with warnings 2 to 5, depending on how often it repeats. With any violation the score stays under 90. It is a way to see progress, not a certificate.

## What it does not check

It covers the checks that break maps most often, not the whole standard. For example, it does not validate geofence and relationship categories, opening hours, phone numbers or language tags, and it does not compare footprints with levels. Passing here does not mean a map platform will accept the file: each one runs its own review.

## Contributing

Bug reports are most useful with a small dataset that shows the problem. Run the tests with `npm test`.

## License

MIT, © 2026 [Hallar Oy](https://hallar.fi), which makes 3D indoor maps for buildings. IMDF is a standard by Apple and the Open Geospatial Consortium. This project is independent and not endorsed by either.
