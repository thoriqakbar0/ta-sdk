// Keep the evaluator's minimum coverage independent of the submitted Worker.
// Playwright exits successfully when a project matches no tests in a larger run.
const minimum = { crm: 3, booking: 3, organizations: 4, billing: 4, ai: 6, jobs: 4 }

export function score(report, selected, repeats) {
  const checks = []
  const problems = []
  const found = new Map(selected.map((app) => [app, new Set()]))
  function collect(suite) {
    for (const child of suite.suites ?? []) collect(child)
    for (const spec of suite.specs ?? []) {
      for (const [index, test] of spec.tests.entries()) {
        const app = test.projectName
        const result = test.results[0]
        const passed =
          test.status === 'expected' &&
          test.expectedStatus === 'passed' &&
          test.results.length === 1 &&
          result.status === 'passed'
        checks.push({
          app,
          scenario: spec.title,
          repetition: index + 1,
          status: passed
            ? 'passed'
            : result?.status === 'passed'
              ? 'unexpected'
              : (result?.status ?? 'missing'),
          durationMs: result?.duration,
        })
        if (!found.has(app)) problems.push('Unexpected project ' + app)
        else found.get(app).add(spec.id)
      }
      if (spec.tests.length !== repeats) problems.push('Incomplete repetitions for ' + spec.title)
    }
  }
  collect(report)
  for (const [app, specs] of found) {
    if (!minimum[app] || specs.size < minimum[app]) problems.push('Incomplete scenario coverage for ' + app)
  }
  if (report.errors.length) problems.push('Playwright reported a suite error')
  if (
    report.stats.expected !== checks.length ||
    report.stats.skipped ||
    report.stats.unexpected ||
    report.stats.flaky ||
    checks.some((check) => check.status !== 'passed')
  ) {
    problems.push('One or more required checks did not pass on the first attempt')
  }
  return { checks, problems, testDurationMs: report.stats.duration }
}
