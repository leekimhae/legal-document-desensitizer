import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {dirname} from 'node:path';
import {readFrozenV1File,readFrozenV1Receipt,readPinnedV1Artifact} from '../../../tools/wb05/historical-v1-evidence.mjs';
export {verifyCurrentV2Package} from '../../../tools/wb05/current-package-evidence.mjs';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const frozen=path=>readFrozenV1File(path);
export const pinnedArtifact=(path,digest)=>readPinnedV1Artifact(path,digest);
export function historical(path){
 const {value,record}=readFrozenV1Receipt(path);assert.equal(record.currentSource,false);
 const closeout=readFrozenV1Receipt('artifacts/WB-04b/task-closeout-20261006.json').value;
 assert.equal(closeout.taskCloseoutComplete,true);assert.equal(closeout.productionReady,false);assert.equal(closeout.wb05Started,false);return value;
}
// The frozen report predates the formal runner's private TEMP. Validate its
// original environment in a read-only child, leaving live validators and the
// current run's environment unchanged. This is historical evidence only.
export function historicalPackagedOutcome(report,kind){
 assert.ok(['ui','sensitive'].includes(kind),'unknown historical validator');
 const pinned=historical('artifacts/WB-04/packaged-release-ui.json');
 assert.equal(report.runId,pinned.runId,'report must name the frozen historical run');
 const parent=dirname(pinned.cleanup.path);
 const code=`
  import {readFileSync} from 'node:fs';
  import {packagedReleaseUiOutcome} from ${JSON.stringify(new URL('../../../tools/portable/packaged-release-ui-report.mjs',import.meta.url).href)};
  import {packagedSensitiveOutcome} from ${JSON.stringify(new URL('../../../tools/portable/packaged-sensitive-report.mjs',import.meta.url).href)};
  const report=JSON.parse(readFileSync(0,'utf8'));
  const outcome=process.argv[1]==='ui'?packagedReleaseUiOutcome(report):packagedSensitiveOutcome(report);
  process.stdout.write(JSON.stringify({...outcome,currentSource:false}));
 `;
 const child=spawnSync(process.execPath,['--input-type=module','-e',code,kind],{
  input:JSON.stringify(report),encoding:'utf8',windowsHide:true,timeout:10000,maxBuffer:1024*1024,
  env:{...process.env,TEMP:parent,TMP:parent,TMPDIR:parent},
 });
 assert.equal(child.status,0,`historical validation child failed: ${child.error?.message??child.stderr}`);
 assert.equal(child.stderr,'');return JSON.parse(child.stdout);
}
export function recordedHistoricalBindings(bindings){
 assert.ok(Object.keys(bindings).length>0);
 // Historical executable/runtime digests never substitute for current delivery.
 // The separate v2 witness rehashes the complete source and delivered payload.
 for(const [name,digest] of Object.entries(bindings)){assert.ok(name);assert.match(digest,/^[a-f0-9]{64}$/u);}
}
