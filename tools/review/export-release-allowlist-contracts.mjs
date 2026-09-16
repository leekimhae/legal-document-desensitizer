// Generate the checked-in contracts for the release allowlist from the
// TypeScript contract.  Kept separate from the other `export-*-contracts.mjs`
// generators on purpose: this board adds contracts nobody else owns, and
// re-pointing a shared generator would invalidate the evidence of the boards
// that bind them.
//
//   node tools/review/export-release-allowlist-contracts.mjs            # write
//   node tools/review/export-release-allowlist-contracts.mjs --check    # verify
//
// `release-allowlist-v1.json` is a *value* pin: the printed vocabulary of this
// layer - the layout as (directory, extensions) pairs, the four families of
// private markers, the nine stops, the five exclusions and the two guards with
// the reason each states, the key tuples a plan, a copy, a refusal and a record
// are made of, and the rules a language could get wrong quietly (`nameRule`,
// `markerRule`, `extensionRule`, `pathOrder`) plus the two bounds this board
// states rather than discovers.  The engine, the renderer and the checked-in
// document are all measured against it, key by key.
//
// `release-plan-v1.json` and `release-record-v1.json` are schema pins, so a
// reader cannot be shown a plan this layer could not have produced or a record
// whose own two halves disagree.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`,
// and this layer puts its whole point there - that a plan carries only
// exclusions (a stop stops, so it never reaches a plan), that copies are
// ordered by the bytes of their paths and named once each, that the counts are
// the entries counted, that every copy would actually cross this layout, and
// that a record's target count is the copies it claims.  The acceptance feeds
// each one a lie rather than trusting a refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  releaseAllowlistContract, releasePlanSchema, releaseRecordSchema,
} from '../../desktop/shared/release-allowlist-contract.ts';

const output = new URL('../../contracts/publish/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'release-allowlist-v1': releaseAllowlistContract,
  'release-plan-v1': z.toJSONSchema(releasePlanSchema),
  'release-record-v1': z.toJSONSchema(releaseRecordSchema),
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
    if (existing !== json) throw new Error(`Release-allowlist contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// Printed relative to the repository: this line becomes the `detail` of an
// acceptance check, and the absolute path of the machine that ran it is exactly
// what the artifact's own "leaks no path" assertion is written to catch.
console.log(`release-allowlist contracts: ${Object.keys(documents).length} document(s) `
  + `${check ? 'verified' : 'written'} under ${relative(repo, fileURLToPath(output))}`);
