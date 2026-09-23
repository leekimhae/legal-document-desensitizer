// Generate the checked-in contracts for the image-region review from the
// TypeScript contract.  Kept separate from `export-contracts.mjs`,
// `export-preview-contracts.mjs`, `export-decision-contracts.mjs` and
// `export-batch-contracts.mjs` on purpose: this board adds a contract nobody else
// owns, and re-pointing a shared generator would invalidate the evidence of the
// boards that bind them.
//
//   node tools/review/export-region-contracts.mjs            # write
//   node tools/review/export-region-contracts.mjs --check    # verify freshness
//
// `regions-v1.json` is a *value* pin: the printed vocabulary of this layer - the
// eight refusal codes, the two of them that are guards, the one fill colour, the
// bounds this board shares with the OCR contract, and the block-id pattern - that
// the Python engine, the renderer and the checked-in document are all measured
// against.  The pattern is pinned exactly as the engine prints it, `\Z` included:
// normalising it here would be the drift the pin exists to catch.
// `region-preview-v1.json` and `region-plan-v1.json` are schema pins for
// rendered output and the coordinates-only planning response respectively.
//
// Note for a reader of the schema file: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there - that a page has boxes exactly when its
// pixels changed, that a page with no boxes is handed back byte-for-byte, that
// the offsets point at the values they describe, and that the statistics are the
// sums of the lists they summarise.  Those are JSON-Schema-inexpressible and are
// enforced at parse time by the validator on each side.  The schema file also
// cannot say it, but the digest comparison itself is not a rule of this layer: the
// pixel digests are what say whether the picture moved, and the file digest beside
// them is an audit record, because a re-encode changes the bytes and not one
// pixel.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sensitiveRegionContract, sensitiveRegionPlanSchema,
  sensitiveRegionPreviewSchema } from '../../desktop/shared/region-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'regions-v1': sensitiveRegionContract,
  'region-preview-v1': z.toJSONSchema(sensitiveRegionPreviewSchema),
  'region-plan-v1': z.toJSONSchema(sensitiveRegionPlanSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Region contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// The directory is printed relative to the repository.  This message is the
// `detail` of an acceptance check, and an acceptance artifact is measurements and
// fingerprints: the absolute path of the machine that ran it is neither, and it is
// what the artifact's own "leaks no path" assertion is written to catch.
console.log(`Region contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length}`
  + ` (${relative(repo, fileURLToPath(output)).replaceAll('\\', '/')}/)`);
