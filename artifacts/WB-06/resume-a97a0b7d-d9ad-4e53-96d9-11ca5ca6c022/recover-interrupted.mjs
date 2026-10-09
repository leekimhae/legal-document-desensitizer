import assert from 'node:assert/strict';
import { readdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../..');
const owned = 'C:/Users/29628/AppData/Local/Temp/wb05-final-temp-1U6qwr/wb02-controller-A4wNZV';
const { recoverCaseEngineTestJobs } = await import(pathToFileURL(join(repo, 'tests/product/fixtures/case-engine-recovery.mjs')).href);
const { WorkspaceStore } = await import(pathToFileURL(join(repo, 'desktop/electron/workspace/workspace-store.ts')).href);
const startedAt = new Date().toISOString();
const recoveredJobs = recoverCaseEngineTestJobs(repo, join(owned, 'recovery'));
assert.equal(recoveredJobs, 2);
const workspaceRecovered = await new WorkspaceStore(join(owned, 'internal'), '1.0.0').recover();
const journalsRemaining = (await readdir(join(owned, 'recovery'))).filter(name => name.endsWith('.sidecar.json')).length;
assert.equal(journalsRemaining, 0);
const receipt = {startedAt,endedAt:new Date().toISOString(),owned,recoveredJobs,workspaceRecovered,journalsRemaining};
await writeFile(join(here, 'controlled-recovery.json'), JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt));
