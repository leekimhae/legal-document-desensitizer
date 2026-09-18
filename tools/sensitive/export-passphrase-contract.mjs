// WB-02 generator: mint `contracts/sensitive/passphrase-kdf-v1.json` from the
// Python engine's own `passphrase.contract()`, or check that the checked-in pin
// still matches it.
//
// The pin is what fails a test the moment either side moves alone, so it must be
// *produced* by the engine rather than transcribed - a hand-written pin would be
// a second implementation of the contract that happens to have been correct once.
//
// This board carries its own generator rather than joining a shared one:
// `tools/ipc/export-schemas.mjs` and `package.json` are bound by T01.2-T01.4, and
// adding a key to a shared entry point would make five boards' evidence stale for
// a document that belongs to this layer alone.  Same reasoning as
// `export-integrity-contract.mjs`, which is the shape this file follows.
import { spawnSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const python = join(root, '.runtime/python/python.exe');
const pinPath = join(root, 'contracts/sensitive/passphrase-kdf-v1.json');

const engine = spawnSync(python, ['-B', '-c', [
  'import json, sys',
  "sys.path.insert(0, 'python-core')",
  'from desensitizer_core.sensitive import passphrase',
  'print(json.dumps(passphrase.contract(), ensure_ascii=False))',
].join('\n')], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 60_000 });
if (engine.status !== 0) {
  console.error(`WB-02 contract export failed (${engine.status}): ${(engine.stderr ?? '').slice(0, 800)}`);
  process.exit(1);
}
const contract = JSON.parse(engine.stdout);
if (contract.version !== 'vault-passphrase-kdf-v1' || contract.recordFields === undefined) {
  console.error('WB-02 contract export returned something that is not the passphrase contract');
  process.exit(1);
}
const serialized = `${JSON.stringify(contract, null, 2)}\n`;

if (process.argv.includes('--check')) {
  let pinned = null;
  try { pinned = await readFile(pinPath, 'utf8'); } catch { pinned = null; }
  if (pinned === null) {
    console.error(`WB-02 pin is missing: ${pinPath}`);
    process.exit(1);
  }
  if (pinned.replaceAll('\r\n', '\n') !== serialized) {
    console.error('WB-02 pin is stale: run `node tools/sensitive/export-passphrase-contract.mjs`');
    process.exit(1);
  }
  console.log(`WB-02 passphrase pin matches (${contract.version})`);
  process.exit(0);
}

await writeFile(pinPath, serialized, 'utf8');
console.log(`WB-02 passphrase pin written (${contract.version})`);
