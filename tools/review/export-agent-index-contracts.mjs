// Generate the checked-in contracts for the release index from the TypeScript
// contract.  Kept separate from the other `export-*-contracts.mjs` generators on
// purpose: this board adds contracts nobody else owns, and re-pointing a shared
// generator would invalidate the evidence of the boards that bind them.
//
//   node tools/review/export-agent-index-contracts.mjs            # write
//   node tools/review/export-agent-index-contracts.mjs --check    # verify freshness
//
// `agent-index-v1.json` is a *value* pin: the printed vocabulary of this layer -
// the two entry kinds and the three reasons a path is excluded, the two boundary
// documents, the twelve refusals and the two guards with the reason each one
// states, the eleven key tuples an index, an entry, an exclusion, an alias group
// and its instructions are made of, the fact keys a reader may check, and the two
// rules a language could get wrong quietly (`pathOrder`, `pathCase`) plus the two
// bounds this board states rather than discovers.  The engine, the renderer and
// the checked-in document are all measured against it, key by key.
//
// `agent-index-document-v1.json` and `agent-index-answer-v1.json` are schema pins,
// so a reader cannot be shown an index the engine could not have walked or an
// answer to a request that this layer could not have given.
//
// Note for a reader of the schema files: `z.toJSONSchema` drops `superRefine`, and
// this layer puts its whole point there - that the entries are ordered by the
// bytes of their paths and named once each, that the counts are the entries
// counted, that an alias group is exactly a digest with more than one name, that
// the boundary documents are the two fixed names and never materials, that a path
// is release-relative with no empty, dotted or padded segment, and that a refusal
// carries no path while an acceptance must.  The acceptance feeds each one a lie
// rather than trusting a refinement that is never asked anything.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  agentIndexAnswerSchema, agentIndexContract, agentIndexSchema,
} from '../../desktop/shared/agent-index-contract.ts';

const output = new URL('../../contracts/publish/', import.meta.url);
const repo = fileURLToPath(new URL('../../', import.meta.url));
const documents = {
  'agent-index-v1': agentIndexContract,
  'agent-index-document-v1': z.toJSONSchema(agentIndexSchema),
  'agent-index-answer-v1': z.toJSONSchema(agentIndexAnswerSchema),
};
const check = process.argv.includes('--check');
if (!check) await mkdir(output, { recursive: true });
for (const [name, document] of Object.entries(documents)) {
  const json = `${JSON.stringify(document, null, 2)}\n`;
  const target = new URL(`${name}.json`, output);
  if (check) {
    // Normalised the way every other pin on this board is: the acceptance binds
    // sources by the digest of their line endings folded to LF, so a pin that
    // was written with CRLF would be a different file on another machine.
    const existing = (await readFile(target, 'utf8')).replace(/\r\n/g, '\n');
    if (existing !== json) throw new Error(`Agent-index contract is stale: ${name}`);
  } else await writeFile(target, json, 'utf8');
}
// The directory is printed relative to the repository: this message becomes the
// `detail` of an acceptance check, and the absolute path of the machine that ran
// it is what the artifact's own "leaks no path" assertion is written to catch.
console.log(`Agent-index contracts ${check ? 'verified' : 'exported'}: ${Object.keys(documents).length}`
  + ` (${relative(repo, fileURLToPath(output)).replaceAll('\\', '/')}/)`);
