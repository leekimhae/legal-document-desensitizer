import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildPortable} from '../../../tools/portable/build-portable.mjs';
import {archiveFileFor} from '../../../tools/portable/profile.mjs';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const profile=process.argv[2];assert.ok(['core','full'].includes(profile));
const fixed=process.argv[3]==='fix',prefix=fixed?'fix-':'';
const preflight=JSON.parse(await readFile(join(here,fixed?'fix-candidate.json':'preflight.json'),'utf8'));
const buildRecords=JSON.parse((await readFile(join(here,fixed?'fix-static.json':'build-native.json'),'utf8')).replace(/^\uFEFF/,''));
const build=fixed?buildRecords.find(s=>s.name==='build'):buildRecords;
assert.equal(build.exitCode,0,'production build required');
assert.deepEqual(await captureInventory(repo),preflight.sourceMap,'sources changed after production build');
const version=JSON.parse(await readFile(join(repo,'package.json'),'utf8')).version;
const archive=join(repo,preflight.packageDirectory,archiveFileFor(profile,version));
try{await stat(archive);throw new Error('Refusing to overwrite existing candidate archive');}catch(e){if(e.code!=='ENOENT')throw e;}
const report={schemaVersion:1,task:'WB-07',runId:preflight.runId,profile,status:'running',startedAt:new Date().toISOString(),
  command:['node','tools/portable/build-portable.mjs','--profile',profile,'--out',archive],
  actualInvocation:'buildPortable(profile,{out}) with the unchanged existing module',candidateHead:preflight.candidateHead,
  acceptedSourceHead:preflight.acceptedSourceHead,sourceCount:preflight.sourceCount,inventorySha256:preflight.inventorySha256,
  productionReady:false,powerLossTested:false,closed:false};
const save=()=>writeFile(join(here,`${prefix}build-${profile}.json`),JSON.stringify(report,null,2)+'\n');await mkdir(dirname(archive),{recursive:true});await save();
try{const result=await buildPortable(profile,{out:archive});assert.deepEqual(await captureInventory(repo),preflight.sourceMap);
  Object.assign(report,{status:'built',exitCode:0,endedAt:new Date().toISOString(),archive:preflight.packageDirectory+'/'+archiveFileFor(profile,version),
    archiveBytes:result.archiveBytes,archiveSha256:result.archiveSha256,app:result.app,runtime:result.runtimes,
    totals:result.totals,roles:result.roles,selectionSha256:sha(JSON.stringify(result.entries.map(e=>({name:e.name,bytes:e.bytes,sha256:e.sha256}))))});
  await save();console.log(JSON.stringify({profile,status:report.status,archiveBytes:report.archiveBytes,archiveSha256:report.archiveSha256,totals:report.totals}));
}catch(e){Object.assign(report,{status:'failed',exitCode:1,endedAt:new Date().toISOString(),error:e.stack});await save();throw e;}
