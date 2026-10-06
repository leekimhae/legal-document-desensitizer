// T08.4 generator: mint `contracts/sensitive/release-signature-v1.json` from the
// Python engine's own `signature.contract()`, or check that the checked-in pin
// still matches it.
//
// The pin is what fails a test the moment either side moves alone, so it must be
// *produced* by the engine rather than transcribed - a hand-written pin would be a
// second implementation of the contract that happens to have been correct once.
//
// This board carries its own generator rather than joining a shared one, for the
// reason T08.1's, T08.2's and T08.3's do: `tools/ipc/export-schemas.mjs` and
// `package.json` are bound by T01.2-T01.4, and adding a key to a shared entry point
// would make five boards' evidence stale for a document that belongs to this layer
// alone.
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/sensitive/release-signature-v1.json');

const harness = spawnSync(python, ['-B', 'tools/sensitive/sensitive_harness.py', 'signature'],
  { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 120_000,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    input: JSON.stringify({ op: 'contract' }) });
if (harness.status !== 0) {
  console.error(`T08.4 contract export failed (${harness.status}): ${(harness.stderr ?? '').slice(0, 800)}`);
  process.exit(1);
}
const contract = JSON.parse(harness.stdout).contract;
if (contract === undefined || contract.signVersion === undefined) {
  console.error('T08.4 contract export returned no contract');
  process.exit(1);
}
const serialized = `${JSON.stringify(contract, null, 2)}\n`;

if (process.argv.includes('--check')) {
  let pinned = null;
  try { pinned = await readFile(pinPath, 'utf8'); } catch { pinned = null; }
  if (pinned === null) {
    console.error(`T08.4 pin is missing: ${pinPath}`);
    process.exit(1);
  }
  if (pinned.replaceAll('\r\n', '\n') !== serialized) {
    console.error('T08.4 pin is stale: run `node tools/sensitive/export-signature-contract.mjs`');
    process.exit(1);
  }
  console.log(`T08.4 signature pin matches (${contract.signVersion})`);
  process.exit(0);
}

await writeFile(pinPath, serialized, 'utf8');
console.log(`T08.4 signature pin written (${contract.signVersion})`);
