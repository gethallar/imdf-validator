#!/usr/bin/env node
import { readFileSync, readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { load, sample, toMarkdown, validate } from '../src/index.js'

const HELP = `Checks an IMDF 1.0.0 indoor map.

  imdf-validator <archive.zip | folder | files...> [options]

  --json            print the whole report as JSON
  --md              print the report as Markdown
  --strict          warnings also make the command fail
  --sample <folder> write a small sample dataset there and stop

Exit code: 0 no violations, 1 violations found, 2 the files could not be read.`

let opts, paths
try { ({ values: opts, positionals: paths } = parseArgs({ allowPositionals: true, options: { json: { type: 'boolean' }, md: { type: 'boolean' }, strict: { type: 'boolean' }, sample: { type: 'string' }, help: { type: 'boolean', short: 'h' } } })) } catch (e) { console.error(`${e.message}\n\n${HELP}`); process.exit(2) }

if (opts.sample) {
  mkdirSync(opts.sample, { recursive: true })
  for (const [name, data] of Object.entries(sample())) writeFileSync(join(opts.sample, name), JSON.stringify(data, null, 2) + '\n')
  console.log(`Sample written to ${opts.sample}`)
  process.exit(0)
}
if (opts.help || !paths.length) { console.log(HELP); process.exit(opts.help ? 0 : 2) }

let report
try {
  const folder = paths.length === 1 && statSync(paths[0]).isDirectory()
  const names = folder ? readdirSync(paths[0]).filter(n => /\.(geo)?json$/i.test(n)).map(n => join(paths[0], n)) : paths
  const input = await load(names.map(p => ({ name: basename(p), bytes: new Uint8Array(readFileSync(p)) })))
  report = validate(input.files, { archive: folder || input.archive, folder: input.folder })
} catch (e) { console.error(`Could not read the files: ${e.message}`); process.exit(2) }

if (opts.json) console.log(JSON.stringify(report, null, 2))
else if (opts.md) console.log(toMarkdown(report, { name: basename(paths[0]) }))
else {
  console.log(`Score ${report.score}/100, ${report.violations} violations, ${report.warnings} warnings`)
  for (const i of report.issues) {
    console.log(`\n${i.severity === 'violation' ? 'VIOLATION' : 'WARNING  '} ${i.title} (${i.count})  [${i.rule}]\n          ${i.fix}`)
    for (const x of i.items.slice(0, 3)) console.log(`          - ${x.message}${x.id ? `  ${x.type} ${x.id}` : ''}`)
    if (i.count > 3) console.log(`          - and ${i.count - 3} more (use --json)`)
  }
}
process.exitCode = report.violations || (opts.strict && report.warnings) ? 1 : 0
