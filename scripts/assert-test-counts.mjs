// Fails when a vitest JSON report shows fewer tests than expected, any failure, or any skipped/todo test, so a suite cannot quietly shrink or be skipped.
//   node scripts/assert-test-counts.mjs <vitest-report.json> <minimum-tests> [allowed-failures]
import { readFileSync } from 'node:fs'
const [file, min, allowed = '0'] = process.argv.slice(2)
const r = JSON.parse(readFileSync(file, 'utf8'))
const bad = []
if (r.numTotalTests < Number(min)) bad.push(`only ${r.numTotalTests} tests ran; at least ${min} expected`)
if (r.numFailedTests > Number(allowed)) bad.push(`${r.numFailedTests} tests failed (allowed ${allowed})`)
if (r.numPendingTests > 0 || r.numTodoTests > 0) bad.push(`${r.numPendingTests} skipped and ${r.numTodoTests} todo tests: nothing may be skipped`)
console.log(`tests: ${r.numPassedTests} passed, ${r.numFailedTests} failed, ${r.numTotalTests} total, in ${r.numTotalTestSuites} suites`)
if (bad.length) { console.error('SUITE GUARD FAILED:\n- ' + bad.join('\n- ')); process.exit(1) }
