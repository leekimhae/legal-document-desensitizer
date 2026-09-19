// Generate the checked-in sensitive-engine contracts from the TypeScript
// contract.  Kept separate from `tools/ipc/export-schemas.mjs` on purpose: this
// task adds a contract nobody else owns, and re-pointing the shared export tool
// would invalidate the three window acceptances that bind it.
//
//   node tools/sensitive/export-contracts.mjs            # write
//   node tools/sensitive/export-contracts.mjs --check     # verify freshness
//
// `category-catalog-v1.json` and `rule-variants-v1.json` are values, not
// schemas: they are the pinned records that the Python source of truth and the
// renderer copy are both tested against, so a category can never be offered by
// one side and ignored by the other, and a variant the engine emits can never be
// one the renderer does not know about.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { caseScanReceiptSchema, sensitiveCategoryCatalog, sensitivePolicySchema,
  sensitiveResolutionContract, sensitiveResolutionReceiptSchema, sensitiveRuleVariants,
  sensitiveScanReceiptSchema, sensitiveVaultContract,
  sensitiveVaultReceiptSchema } from '../../desktop/shared/sensitive-contract.ts';

const output = new URL('../../contracts/sensitive/', import.meta.url);
const documents = {
  'category-catalog-v1': sensitiveCategoryCatalog,
  'rule-variants-v1': sensitiveRuleVariants,
  'sensitive-policy-v1': z.toJSONSchema(sensitivePolicySchema),
  'sensitive-scan-receipt-v1': z.toJSONSchema(sensitiveScanReceiptSchema),
  // §5.3.2.  `sensitive-scan-receipt-v1` pins one scanned text; this pins what a
  // *case* scan reports, which is one entry per document.  The two are separate
  // documents on purpose: the case-level receipt has no ruleset/policy/folding
  // version fields (the container binds those through `requestDigest`), so a
  // reader cannot mistake one for the other, in either direction.
  'case-scan-receipt-v1': z.toJSONSchema(caseScanReceiptSchema),
  // T05.4.  The receipt is a schema pin like the scan receipt; `entity-resolution-v1`
  // is a *value* pin like the catalogue and the variant table - the printed
  // vocabulary that the Python engine and this package are both measured against.
  'entity-resolution-v1': sensitiveResolutionContract,
  'sensitive-resolution-receipt-v1': z.toJSONSchema(sensitiveResolutionReceiptSchema),
  // T05.5, the same split.  The receipt pins what an audit may quote - digests and
  // counts only, so a receipt that carried a salt would not even validate - and
  // `mapping-vault-v1` pins the parameters every build has to agree on before it
  // can read an envelope written by another one.
  'mapping-vault-v1': sensitiveVaultContract,
  'sensitive-vault-receipt-v1': z.toJSONSchema(sensitiveVaultReceiptSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Sensitive contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`Sensitive contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length} (${fileURLToPath(output)})`);
