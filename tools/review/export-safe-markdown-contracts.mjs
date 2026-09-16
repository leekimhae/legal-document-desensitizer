// Generate the checked-in contracts for the safe-Markdown pass from the
// TypeScript contract.  Kept separate from the other `export-*-contracts.mjs`
// generators on purpose: this board adds contracts nobody else owns, and
// re-pointing a shared generator would invalidate the evidence of the boards that
// bind them.
//
//   node tools/review/export-safe-markdown-contracts.mjs            # write
//   node tools/review/export-safe-markdown-contracts.mjs --check    # verify freshness
//
// `safe-markdown-v1.json` is a *value* pin: the printed vocabulary of this layer -
// the four families and their labels, the eight kinds and the family each belongs
// to, the eleven key tuples a report, a document, a pass and a finding are made of,
// the scheme and extension lists, the seventeen invisible-character ranges (ranges
// rather than 488 numbers, because two languages agreeing on seventeen ranges is a
// claim a reader can check), and the bounds this board states rather than
// discovers.  The engine, the renderer and the checked-in document are all
// measured against it, key by key.
//
// `safe-markdown-report-v1.json` and `safe-markdown-document-v1.json` are schema
// pins, so a reader cannot be shown a report or a document the engine could not
// have produced.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there - that the families and the kinds are a
// partition, that a finding's removals are sorted, disjoint and inside it, that a
// finding's coordinates index its own pass's text, that a hidden character's
// codepoint is one from this layer's own table, and that the safe text is the
// source minus the removals.  Those are JSON-Schema-inexpressible and are enforced
// at parse time by the validator on each side.  The acceptance feeds each one a
// lie rather than trusting a refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  safeMarkdownContract, safeMarkdownDocumentSchema, safeMarkdownReportSchema,
} from '../../desktop/shared/safe-markdown-contract.ts';

const output = new URL('../../contracts/publish/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'safe-markdown-v1': safeMarkdownContract,
  'safe-markdown-report-v1': z.toJSONSchema(safeMarkdownReportSchema),
  'safe-markdown-document-v1': z.toJSONSchema(safeMarkdownDocumentSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Safe-markdown contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// The directory is printed relative to the repository: this message becomes the
// `detail` of an acceptance check, and the absolute path of the machine that ran
// it is what the artifact's own "leaks no path" assertion is written to catch.
console.log(`Safe-markdown contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length}`
  + ` (${relative(repo, fileURLToPath(output)).replaceAll('\\', '/')}/)`);
