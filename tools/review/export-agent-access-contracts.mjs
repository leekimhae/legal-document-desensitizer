// Generate the checked-in contracts for the reader-access layer from the
// TypeScript contract.  Kept separate from the other `export-*-contracts.mjs`
// generators on purpose: this board adds contracts nobody else owns, and
// re-pointing a shared generator would invalidate the evidence of the boards that
// bind them.
//
//   node tools/review/export-agent-access-contracts.mjs            # write
//   node tools/review/export-agent-access-contracts.mjs --check    # verify freshness
//
// `agent-access-v1.json` is a *value* pin: the printed vocabulary of this layer -
// the three roles, the six names the release owns and the staging prefix, the
// seventeen codes with the stage each belongs to and the reason each states, the
// fifteen refusals and the two guards, the nine key tuples a material, an entry, a
// hit, a result, a finding and the reader's whole view are made of, and the nine
// rules a language could get wrong quietly (`nameRule`, `pathOrder`, `pathCase`,
// `searchCase`, `columnUnit`, `paragraphSplit`, `digestRule`, `boundaryRule`,
// `grantRule`) plus the four bounds this board states rather than discovers.
//
// `agent-access-document-v1.json` and `agent-access-answer-v1.json` are schema
// pins, so a reader cannot be shown a view the engine could not have produced or
// an answer to a request this layer could not have given.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there - that the entries are exactly the
// materials plus the two boundary documents in the order of their paths' bytes,
// that a material's id is its own file name, that the counts are the lists beside
// them counted, that the findings cover the battery once each with the code each
// was written against, that the two guards are in no stage, that a truncated
// search reports the ceiling it was cut at, and that no entry names the release's
// own bookkeeping.  The acceptance feeds each one a lie rather than trusting a
// refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  agentAccessAnswerSchema, agentAccessContract, agentAccessSchema,
} from '../../desktop/shared/agent-access-contract.ts';

const output = new URL('../../contracts/publish/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'agent-access-v1': agentAccessContract,
  'agent-access-document-v1': z.toJSONSchema(agentAccessSchema),
  'agent-access-answer-v1': z.toJSONSchema(agentAccessAnswerSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    // Normalised the way every other pin on this board is: the acceptance binds
    // sources by the digest of their line endings folded to LF, so a pin that was
    // written with CRLF would be a different file on another machine.
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Agent-access contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// The directory is printed relative to the repository: this message becomes the
// `detail` of an acceptance check, and the absolute path of the machine that ran
// it is what the artifact's own "leaks no path" assertion is written to catch.
console.log(`Agent-access contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length}`
  + ` (${relative(repo, fileURLToPath(output)).replaceAll('\\', '/')}/)`);
