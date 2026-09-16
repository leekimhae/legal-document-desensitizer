// Generate the checked-in contract for the side-by-side preview from the
// TypeScript contract.  Kept separate from `tools/review/export-contracts.mjs`
// and from the shared generators on purpose: this board adds a contract nobody
// else owns, and re-pointing a generator another board's evidence binds would
// invalidate that evidence for no gain.
//
//   node tools/review/export-preview-contracts.mjs            # write
//   node tools/review/export-preview-contracts.mjs --check    # verify freshness
//
// `preview-v1.json` is a *value* pin: the printed vocabulary of this layer - the
// two audiences, which pane sits on which side of the boundary, which panes each
// layout offers, the Agent pane's identity, the refusal codes - that the Python
// engine, the renderer copy and the checked-in document are all measured against.
// `preview-document-v1.json` is a schema pin, so the renderer cannot accept a
// preview the engine could not produce.
//
// Note for a reader of the schema file: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its strongest identities there - the panes of one layout, the
// single Agent pane, and above all the four identities that make the two panes
// one document (same occurrences, same ids, each Agent span holding its token,
// and the untouched text byte-identical on both sides).  Those are
// JSON-Schema-inexpressible and are therefore enforced at parse time by the
// validator both the renderer and the acceptance use.  The acceptance states that
// explicitly rather than leaving it implicit.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { sensitivePreviewContract, sensitivePreviewSchema } from '../../desktop/shared/preview-contract.ts';

const output = new URL('../../contracts/review/', import.meta.url);
const documents = {
  'preview-v1': sensitivePreviewContract,
  'preview-document-v1': z.toJSONSchema(sensitivePreviewSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Preview contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
console.log(`Preview contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length} (${fileURLToPath(output)})`);
