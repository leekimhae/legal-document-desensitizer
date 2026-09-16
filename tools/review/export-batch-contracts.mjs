// Generate the checked-in contracts for the batch ledger from the TypeScript
// contract.  Kept separate from `export-contracts.mjs`,
// `export-preview-contracts.mjs` and `export-decision-contracts.mjs` on purpose:
// this board adds a contract nobody else owns, and re-pointing a shared
// generator would invalidate the evidence of the boards that bind them.
//
//   node tools/review/export-batch-contracts.mjs            # write
//   node tools/review/export-batch-contracts.mjs --check    # verify freshness
//
// `batch-v1.json` is a *value* pin: the printed vocabulary of this layer - the
// two acts, the two methods, the five axes a case can be selected by, the keys a
// request, a record and a ledger may carry, the shape of a token and of a batch's
// name, the refusal codes - that the Python engine, the renderer copy and the
// checked-in document are all measured against.
// `batch-journal-v1.json` is a schema pin, so the renderer cannot accept a ledger
// the engine could not have produced.
//
// Note for a reader of the schema file: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its strongest identities there - the whole chain (sequence
// numbers with no gap, every record's link to the one before it), the
// correspondence between a record's method and its payload, the window of
// decision records a batch claims, and the arithmetic that makes an impact scope
// an enumeration rather than a summary.  Those are JSON-Schema-inexpressible and
// are therefore enforced at parse time by the validator on each side.  The schema
// file also cannot say it, but the digests themselves are checked only where a
// hash exists: the shared contract compares them, the main process recomputes
// them, and the acceptance demonstrates the difference between the two.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sensitiveBatchContract, sensitiveBatchJournalSchema } from '../../desktop/shared/batch-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const documents = {
  'batch-v1': sensitiveBatchContract,
  'batch-journal-v1': z.toJSONSchema(sensitiveBatchJournalSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Batch contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`Batch contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length} (${fileURLToPath(output)})`);
