// Generate the checked-in contracts for the atomic release publisher from the
// TypeScript contract.  Kept separate from the other `export-*-contracts.mjs`
// generators on purpose: this board adds contracts nobody else owns, and
// re-pointing a shared generator would invalidate the evidence of the boards that
// bind them.
//
//   node tools/review/export-atomic-release-contracts.mjs            # write
//   node tools/review/export-atomic-release-contracts.mjs --check    # verify
//
// `atomic-release-v1.json` is a *value* pin: the names this layer writes, the
// points a publish can be interrupted at, the thirteen stops grouped by the stage
// they are answered at and the two guards that belong to no stage, the key tuples
// each document is made of, and the eight rules a language could get wrong quietly
// (`nameRule`, `stagingRule`, `ledgerRule`, `versionRule`, `pointerRule`,
// `recoveryRule`, `rollbackRule`, `contentDigestExcludes`) plus the bounds.  The
// engine, the renderer and the checked-in document are all measured against it,
// key by key.
//
// `release-pointer-v1.json`, `release-manifest-v1.json`,
// `release-journal-v1.json` and `release-ledger-v1.json` are schema pins, so a
// reader cannot be shown a pointer this layer could not have written.  They matter
// more here than on any board below, because these four documents are the *whole*
// of what a reader and a recovery can see: a manifest whose counts are not what
// they count, a pointer naming a version number this layer would not create, a
// journal claiming to be idle while naming a release, or a ledger entry saying a
// version is its own predecessor would each be believed by everything downstream.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there.  The acceptance feeds each one a lie
// rather than trusting a refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  atomicReleaseContract, releaseJournalSchema, releaseLedgerSchema, releaseManifestSchema,
  releasePointerSchema,
} from '../../desktop/shared/atomic-release-contract.ts';

const output = new URL('../../contracts/publish/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'atomic-release-v1': atomicReleaseContract,
  'release-pointer-v1': z.toJSONSchema(releasePointerSchema),
  'release-manifest-v1': z.toJSONSchema(releaseManifestSchema),
  'release-journal-v1': z.toJSONSchema(releaseJournalSchema),
  'release-ledger-v1': z.toJSONSchema(releaseLedgerSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    // Normalised the way every other pin on this board is: the acceptance binds
    // sources by the digest of their line endings folded to LF, so a pin written
    // with CRLF would be a different file on another machine.
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Atomic-release contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// Printed relative to the repository: this line becomes the `detail` of an
// acceptance check, and the absolute path of the machine that ran it is exactly
// what the artifact's own "leaks no path" assertion is written to catch.
console.log(`atomic-release contracts: ${Object.keys(documents).length} document(s) `
  + `${check ? 'verified' : 'written'} under ${relative(repo, fileURLToPath(output))}`);
