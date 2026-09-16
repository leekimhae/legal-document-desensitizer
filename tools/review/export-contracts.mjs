// Generate the checked-in contract for the findings list from the TypeScript
// contract.  Kept separate from `tools/ipc/export-schemas.mjs` and from
// `tools/sensitive/export-contracts.mjs` on purpose: this board adds contracts
// nobody else owns, and re-pointing either shared generator would invalidate the
// acceptance evidence of boards that bind them.
//
//   node tools/review/export-contracts.mjs            # write
//   node tools/review/export-contracts.mjs --check    # verify freshness
//
// `findings-list-v1.json` is a *value* pin: the printed vocabulary (risk levels,
// the fact that the pending levels are the head of that list, the three axes, the
// refusal codes) that the Python engine, the renderer copy and the checked-in
// document are all measured against.  The other two are schema pins, so the
// renderer cannot accept a list or a view the engine could not produce.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`,
// and `review-view-v1` inherits that limitation - the identities it enforces
// ("pendingVisibleCount equals pendingCount", "visible is the union of matches
// and pinned rows") are JSON-Schema-inexpressible and are therefore enforced at
// parse time by the validator both the renderer and the acceptance use.  The
// acceptance states that explicitly rather than leaving it implicit.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sensitiveReviewContract, sensitiveReviewListSchema,
  sensitiveReviewViewSchema } from '../../desktop/shared/review-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const documents = {
  'findings-list-v1': sensitiveReviewContract,
  'review-list-v1': z.toJSONSchema(sensitiveReviewListSchema),
  'review-view-v1': z.toJSONSchema(sensitiveReviewViewSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Review contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`Review contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length} (${fileURLToPath(output)})`);
