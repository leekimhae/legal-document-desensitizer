import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvidence } from './release-sign-recovery-window-report.mjs';
const repo=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const path=process.argv[2];assert.ok(path);
const report=JSON.parse(await readFile(path,'utf8'));
assert.equal(report.closing.exitCode,null,'closing already supplied');assert.equal(existsSync(report.cleanup.path),false);
// The closing process is not one of the measurements. Its own observed exit is
// attached by the parent only after this independently verified report succeeds.
const assessed=await verifyEvidence(report,dirname(path),repo,{pendingClosing:true});
assert.equal(assessed.ok,true,assessed.message);console.log(JSON.stringify({task:'WB-04b',phase:'closing',measurement:false,pid:process.pid,status:'passed',runId:report.runId,manifestSha256:report.manifestSha256}));
