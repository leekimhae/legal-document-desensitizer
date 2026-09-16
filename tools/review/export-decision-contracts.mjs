// Generate the checked-in contract for the decision trail from the TypeScript
// contract.  Kept separate from `tools/review/export-contracts.mjs` and
// `tools/review/export-preview-contracts.mjs` on purpose: this board adds a
// contract nobody else owns, and re-pointing either shared generator would
// invalidate the evidence of the boards that bind them.
//
//   node tools/review/export-decision-contracts.mjs            # write
//   node tools/review/export-decision-contracts.mjs --check    # verify freshness
//
// `decision-v1.json` is a *value* pin: the printed vocabulary of this layer - the
// four acts, which of them settle a row, the fact that "undecided" is not an act
// at all, the row states, the keys a record and a journal may carry, the shape of
// a token and of a timestamp, the refusal codes - that the Python engine, the
// renderer copy and the checked-in document are all measured against.
// `decision-journal-v1.json` is a schema pin, so the renderer cannot accept a
// trail the engine could not have produced.
//
// Note for a reader of the schema file: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its strongest identities there - the whole chain (sequence
// numbers with no gap, and every record's link to the one before it), the
// correspondence between a record's kind and its payload, and the derivation of
// "ready to publish" from the row states.  Those are JSON-Schema-inexpressible
// and are therefore enforced at parse time by the validator on each side.  The
// schema file also cannot say it, but the digests themselves are checked only
// where a hash exists: the shared contract compares them, the main process
// recomputes them, and the acceptance demonstrates the difference between the
// two.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sensitiveDecisionContract, sensitiveDecisionJournalSchema } from '../../desktop/shared/decision-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const documents = {
  'decision-v1': sensitiveDecisionContract,
  'decision-journal-v1': z.toJSONSchema(sensitiveDecisionJournalSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Decision contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`Decision contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length} (${fileURLToPath(output)})`);
