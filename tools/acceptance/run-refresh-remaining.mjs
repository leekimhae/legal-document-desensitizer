// Re-take the acceptance evidence that is still bound to sources that moved.
//
// Why this exists as a script rather than as a list of commands: the refresh is a
// fixed ordered sequence whose items share resources (one Electron app at a time,
// one native helper at a time), and the residual failures have all been in the
// *launch* or the *cleanup* rather than in an assertion - so what the run needs is
// a per-item log, an exit code and a bound on each step, not a person deciding.
//
// It is meant to be run in an ordinary terminal.  Inside the agent's tool channel
// a host shim refuses a deletion whose target is large; that refusal is a property
// of the channel, not of these boards, and nothing in this script works around it.
//
// Usage:  node tools/acceptance/run-refresh-remaining.mjs
//         node tools/acceptance/run-refresh-remaining.mjs --only run-path-grants
//
// Behaviour: prints one line per item as it starts and finishes, writes each
// item's whole output to `.runtime/refresh-remaining/<name>.log`, stops at the
// first non-zero exit (keeping everything already taken on disk), and prints a
// summary.  No administrator rights, no environment changes outside each child.

import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
const LOGS = join(ROOT, '.runtime', 'refresh-remaining');

// Ordered so that the expensive OCR boards are never re-run: they already bind the
// current sources (T04.3/ocr-acceptance, T04.5/ocr-quality-acceptance).  Each entry
// names the artifacts it is expected to re-take, so a completed item can be told
// from one that died before writing.
const ITEMS = [
  { name: 'run-path-grants', cmd: 'tools/acceptance/run-path-grants.mjs', takes: 'artifacts/T02.3/path-grants-acceptance.json' },
  { name: 'run-agent-policy', cmd: 'tools/acceptance/run-agent-policy.mjs', takes: 'artifacts/T02.4/policy-acceptance.json' },
  { name: 'run-environment', cmd: 'tools/environment/run-environment-acceptance.mjs', takes: 'artifacts/T09.2/offline-permission-acceptance.json' },
  { name: 'run-security-window', cmd: 'tools/acceptance/run-security-window.mjs', takes: 'artifacts/T01.2/security-acceptance.json' },
  { name: 'run-shell-window', cmd: 'tools/acceptance/run-shell-window.mjs', takes: 'artifacts/T01.4/shell-acceptance.json' },
  { name: 'run-ipc-window', cmd: 'tools/acceptance/run-ipc-window.mjs', takes: 'artifacts/T01.3/ipc-acceptance.json' },
  { name: 'verify-recovery', cmd: 'tools/acceptance/verify-recovery.mjs', takes: 'artifacts/T01.2, T01.3, T01.4' },
  { name: 'verify-t042', cmd: 'tools/acceptance/verify-t042.mjs', takes: 'artifacts/T04.2/verification.json' },
  { name: 'verify-t043', cmd: 'tools/acceptance/verify-t043.mjs', takes: 'artifacts/T04.3/verification.json' },
  { name: 'run-document-routing', cmd: 'tools/acceptance/run-document-routing.mjs', takes: 'artifacts/T04.4/routing-acceptance.json' },
  { name: 'run-sidecar-native-tree', cmd: 'tools/acceptance/run-sidecar-native-tree.mjs', takes: 'artifacts/T03.2/native-tree-acceptance.json' },
];

const onlyAt = process.argv.indexOf('--only');
const only = onlyAt >= 0 ? process.argv[onlyAt + 1] : null;
const selected = only ? ITEMS.filter((item) => item.name === only) : ITEMS;
if (only && selected.length === 0) { console.error(`no such item: ${only}`); process.exit(1); }

mkdirSync(LOGS, { recursive: true });
console.log(`repository: ${ROOT}`);
console.log(`running ${selected.length} item(s); logs in ${LOGS}\n`);

const results = [];
for (const item of selected) {
  const started = Date.now();
  process.stdout.write(`${item.name} … `);
  const run = spawnSync(process.execPath, [item.cmd],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 45 * 60 * 1000 });
  const output = `${run.stdout ?? ''}${run.stderr ?? ''}`;
  writeFileSync(join(LOGS, `${item.name}.log`), output);
  const seconds = Math.round((Date.now() - started) / 1000);
  // A silent exit is a shape this project has met before (`run-sidecar-native-tree`
  // has exited 127 with no output at all), so it is called out rather than read as
  // "nothing to say".
  const silent = output.trim() === '';
  results.push({ ...item, status: run.status, seconds, silent });
  console.log(`${run.status === 0 ? 'ok' : `exit=${run.status ?? 'null'}`} (${seconds}s)${silent ? ' [no output]' : ''}`);
  if (run.status !== 0) {
    console.log(`\nstopped at ${item.name}; everything before it has been taken.`);
    console.log(`its output is in ${join(LOGS, `${item.name}.log`)}`);
    break;
  }
}

console.log('\nsummary');
for (const result of results) {
  console.log(`  ${result.name.padEnd(26)} ${result.status === 0 ? 'ok' : `exit=${result.status ?? 'null'}`}  ${result.seconds}s  -> ${result.takes}`);
}
console.log('\nNext: node tools/acceptance/audit-source-bindings.mjs  (stale count should drop)');
