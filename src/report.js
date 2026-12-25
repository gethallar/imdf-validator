const line = s => String(s).replace(/[\r\n]+/g, ' ').replace(/[|\\`*_<>[\]]/g, c => '\\' + c)

/** The report as Markdown, ready to paste in an issue or a ticket. */
export function toMarkdown(report, { name = 'IMDF dataset', max = 50 } = {}) {
  const out = [`# IMDF report: ${line(name)}`, '', `**Score: ${report.score} / 100** · ${report.violations} violation${report.violations === 1 ? '' : 's'} · ${report.warnings} warning${report.warnings === 1 ? '' : 's'}`, '',
    `Checked against ${report.spec} (${report.scope === 'archive' ? 'whole archive' : 'loose files'}). Features: ${Object.entries(report.features).map(([t, n]) => `${n} ${t}`).join(', ') || 'none'}.`, '']
  if (report.notChecked.length) out.push(`Not checked, because the file was not given: ${report.notChecked.join(', ')}.`, '')
  if (!report.issues.length) out.push('No problems found.', '')
  for (const i of report.issues) {
    out.push(`## ${i.severity === 'violation' ? 'Violation' : 'Warning'}: ${i.title} (${i.count})`, '', `Rule: \`${i.rule}\`${i.own ? ' (check of this tool)' : ''}. How to fix: ${i.fix}`, '')
    for (const x of i.items.slice(0, max)) out.push(`- ${line(x.message)}${x.name ? `, ${line(x.name)}` : ''}${x.id ? ` (${x.type} \`${x.id.replace(/`/g, '')}\`)` : ''}`)
    if (i.items.length > max) out.push(`- and ${i.items.length - max} more in the JSON report`)
    out.push('')
  }
  out.push('---', 'An automatic check covers part of the standard. Each map platform runs its own review.', '')
  return out.join('\n')
}
