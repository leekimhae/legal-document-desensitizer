import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {readFile,writeFile,stat,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {captureInventory,sha} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';
const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const read=async p=>JSON.parse(await readFile(join(repo,p),'utf8'));
const hashFile=p=>new Promise((done,fail)=>{const h=createHash('sha256');createReadStream(p).on('data',b=>h.update(b)).on('error',fail).on('end',()=>done(h.digest('hex')));});
const git=args=>{const r=spawnSync('git',args,{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const freezePath='artifacts/WB-06/final-prepare-32fb1e91-3f63-481e-8ad4-5913077ce8f1/freeze.json';
const receiptPath='artifacts/WB-06/closeout-32fb1e91-3f63-481e-8ad4-5913077ce8f1/final-acceptance.json';
const currentPath='artifacts/WB-06/closeout-32fb1e91-3f63-481e-8ad4-5913077ce8f1/current-verification.json';
const freeze=await read(freezePath),receipt=await read(receiptPath),current=await read(currentPath);
assert.equal(receipt.current,true);assert.equal(receipt.closed,true);assert.equal(receipt.formalAcceptance,true);
assert.equal(receipt.productionReady,false);assert.equal(current.current,true);
const sources=await captureInventory(repo);assert.deepEqual(sources,freeze.sourceMap);
assert.equal(Object.keys(sources).length,1319);assert.equal(sha(JSON.stringify(sources)),receipt.sourceIdentity.inventorySha256);
assert.equal(sha(JSON.stringify(sources)),current.inventorySha256);
assert.equal(git(['merge-base','--is-ancestor',receipt.sourceIdentity.acceptedCandidateHead,'HEAD']),'');
const previousArchives=[];
for(const path of ['releases/portable/legal-redactor-portable-core-0.1.0.zip','releases/portable/legal-redactor-portable-full-0.1.0.zip',receipt.actualPackage.archive.path]){
  const absolute=join(repo,path),s=await stat(absolute);previousArchives.push({path,bytes:s.size,sha256:await hashFile(absolute)});
}
assert.equal(previousArchives[2].sha256,receipt.actualPackage.archive.after);
const preserved=[];
for(const path of [freezePath,receiptPath,currentPath,'artifacts/T09.3/portable-acceptance.json','artifacts/T09.5/release-acceptance.json','contracts/release/portable-delivery-v1.json']){
  const bytes=await readFile(join(repo,path));preserved.push({path,bytes:bytes.length,sha256:sha(bytes)});
}
const command=program=>{const r=spawnSync(program,[],{cwd:repo,encoding:'utf8',windowsHide:true,shell:true});assert.equal(r.status,0,r.stderr);return r.stdout.trim();};
const result={schemaVersion:1,task:'WB-07',runId:'85314f90-19d4-473c-a70c-a9b5b8e6c0d8',status:'preflight-passed',at:new Date().toISOString(),
  candidateHead:git(['rev-parse','HEAD']),acceptedSourceHead:receipt.sourceIdentity.acceptedCandidateHead,productFixHead:receipt.sourceIdentity.productFixHead,
  sourceCount:Object.keys(sources).length,inventorySha256:sha(JSON.stringify(sources)),sourceMap:sources,previousArchives,preserved,
  environment:{platform:process.platform,node:process.version,pnpm:command('pnpm --version'),pnpmDeclared:JSON.parse(await readFile(join(repo,'package.json'),'utf8')).packageManager},
  packageDirectory:'releases/portable/wb07-85314f90-19d4-473c-a70c-a9b5b8e6c0d8',productionReady:false,powerLossTested:false,closed:false,
  existingChanges:{modified:23,untrackedTopLevelEntries:2425,productDirty:'python-core/desensitizer_core/publish/agent_index.py',productRawBytesEqualAccepted:true}};
await mkdir(here,{recursive:true});await writeFile(join(here,'preflight.json'),JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({status:result.status,candidateHead:result.candidateHead,sourceCount:result.sourceCount,inventorySha256:result.inventorySha256,previousArchiveCount:previousArchives.length}));
