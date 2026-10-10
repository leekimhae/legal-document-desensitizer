import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {cobbleBody,pdfiumText,sha} from './request-text.mjs';
import {captureInventory} from '../../WB-06/prepare-fix-20261009/source-inventory.mjs';

const here=dirname(fileURLToPath(import.meta.url)),repo=resolve(here,'../../..');
const preflightBytes=await readFile(join(here,'preflight.json'));
const preflight=JSON.parse(preflightBytes),protectedEvidence=[];
const six=['closed','formalAcceptance','distributionAllowed','productionReady','powerLossTested','advanceToWb08'];
assert.equal(preflight.authorization.answer,'授权发送两份草稿');
assert.equal(preflight.postedCount,0);
assert.equal(preflight.postingStatus,'awaiting-github-sign-in');
assert.equal(preflight.requests.length,2);
for(const key of six)assert.equal(preflight[key],false);
for(const row of [...preflight.requests.map(request=>request.approvedDraft),preflight.priorReceipt]){
  const bytes=await readFile(join(repo,row.path));
  assert.equal(bytes.length,row.bytes);assert.equal(sha(bytes),row.sha256);
  protectedEvidence.push(row);
}
for(const row of preflight.requests){
  const bytes=await readFile(join(here,row.bodyFile));
  assert.equal(bytes.length,row.bodyBytes);assert.equal(sha(bytes),row.bodySha256);
  const original=await readFile(join(repo,row.approvedDraft.path),'utf8');
  assert.equal(bytes.toString(),row.id==='cobble'?cobbleBody(original):pdfiumText(original).body);
  if(row.id==='pdfium')assert.equal(row.title,pdfiumText(original).title);
}
const inventory=await captureInventory(repo);
assert.equal(Object.keys(inventory).length,preflight.sourceCount);
assert.equal(sha(JSON.stringify(inventory)),preflight.inventorySha256);
const log=await readFile(join(here,'request-test-final.log'));
for(const pattern of [/tests 5/,/pass 5/,/fail 0/,/cancelled 0/,/skipped 0/,/todo 0/])assert.match(log.toString(),pattern);
const head=spawnSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8',windowsHide:true});assert.equal(head.status,0);
const receipt={task:'WB-07',phase:'authorized-request-handoff',at:new Date().toISOString(),head:head.stdout.trim(),
  status:'prepared-verified-awaiting-github-sign-in',postedCount:0,remoteUrls:[],
  authorization:preflight.authorization,preflight:{path:'preflight.json',bytes:preflightBytes.length,sha256:sha(preflightBytes)},
  requests:preflight.requests.map(({id,action,destination,title,bodyFile,bodyBytes,bodySha256})=>({id,action,destination,title,bodyFile,bodyBytes,bodySha256})),
  sourceCount:Object.keys(inventory).length,inventorySha256:sha(JSON.stringify(inventory)),protectedEvidence,
  validation:{command:'node --test artifacts/WB-07/upstream-requests-20261010/request-text.test.mjs',observedExitCode:0,pass:5,fail:0,cancelled:0,skipped:0,todo:0,log:'request-test-final.log',logSha256:sha(log),
    scope:'approved body fidelity, public-only extraction, draft/credential/path negative guards, authorization and unposted handoff; no product or runtime acceptance'},
  prerequisite:'User completes GitHub sign-in in the handed-off browser; existing send authorization remains valid. No new send approval required.',
  ...Object.fromEntries(six.map(key=>[key,false]))};
await writeFile(join(here,'status-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({status:receipt.status,postedCount:receipt.postedCount,sourceCount:receipt.sourceCount,protectedEvidence:protectedEvidence.length,pass:5}));
