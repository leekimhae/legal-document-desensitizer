// Generate the checked-in contracts for the hand-written word rules from the
// TypeScript contract.  Kept separate from `export-contracts.mjs`,
// `export-preview-contracts.mjs`, `export-decision-contracts.mjs`,
// `export-batch-contracts.mjs` and `export-region-contracts.mjs` on purpose: this
// board adds contracts nobody else owns, and re-pointing a shared generator would
// invalidate the evidence of the boards that bind them.
//
//   node tools/review/export-manual-contracts.mjs            # write
//   node tools/review/export-manual-contracts.mjs --check    # verify freshness
//
// `manual-v1.json` is a *value* pin: the printed vocabulary of this layer - the
// three scopes and their labels, the two kinds of record, the sixteen refusal
// codes and which two of them are guards, the twenty key tuples a plan, a trail
// and a draft are made of, and the bounds this board states rather than discovers.
// The engine, the renderer and the checked-in document are all measured against
// it, key by key, and the patterns are pinned exactly as the engine prints them:
// normalising `\n` or `\u2028` here would be the drift the pin exists to catch.
//
// `manual-plan-v1.json` and `manual-draft-v1.json` are schema pins, so the
// renderer cannot display a plan or a draft the engine could not have produced.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there - that the paragraphs tile the text, that a
// hit's segments rejoin to it through the newlines between them, that a hit is the
// material's words at its own coordinates, that the counts are the lengths of the
// lists they summarise, and that the token pieces of a draft are the hits of that
// material in order.  Those are JSON-Schema-inexpressible and are enforced at parse
// time by the validator on each side.  The acceptance feeds each one a lie rather
// than trusting a refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  sensitiveManualContract, sensitiveManualDraftSchema, sensitiveManualPlanSchema,
} from '../../desktop/shared/manual-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'manual-v1': sensitiveManualContract,
  'manual-plan-v1': z.toJSONSchema(sensitiveManualPlanSchema),
  'manual-draft-v1': z.toJSONSchema(sensitiveManualDraftSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Manual contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// The directory is printed relative to the repository.  This message is the
// `detail` of an acceptance check, and an acceptance artifact is measurements and
// fingerprints: the absolute path of the machine that ran it is neither, and it is
// what the artifact's own "leaks no path" assertion is written to catch.
console.log(`Manual contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length}`
  + ` (${relative(repo, fileURLToPath(output)).replaceAll('\\', '/')}/)`);
