// Generate the final receipt after the evidence/log closeout commit.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,stat,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {digestFile} from '../../tools/portable/zip-write.mjs';
const evidence=resolve('artifacts/candidate-11-project-compact-search');
const binding=JSON.parse(await readFile(join(evidence,'delivery-binding.json'),'utf8'));
const dirty=execFileSync('git',['status','--short'],{encoding:'utf8'}).trim();assert.equal(dirty,'M artifacts/T04.4/task3-ui/recognition.png');
const protectedImageSha256=digestFile('artifacts/T04.4/task3-ui/recognition.png');assert.equal(protectedImageSha256,'2e982922d3433a35db8d1e4cdd05ac29c053a028baf87f5471335d05a8a0dea4');
assert.equal(digestFile(binding.delivery),binding.zipSha256);assert.equal((await stat(binding.delivery)).size,binding.zipBytes);
const sourceDiff=execFileSync('git',['diff','--name-only',binding.sourceCommit,'HEAD','--','desktop','tests','tools'],{encoding:'utf8'}).trim();assert.equal(sourceDiff,'');
const artifacts={};
for(const name of ['report.md','before/screenshot-narrow-sidebar-card.png','before/normal-card.png','final-window-v3/summary.json','final-window-v3/screenshot-narrow-sidebar-card.png','final-window-v3/normal-card.png','packaged-window-final/summary.json','packaged-window-final/screenshot-narrow-sidebar-card.png','packaged-window-final/search-collapsed.png','packaged-window-final/search-expanded-narrow-local.png','packaged-window-final/search-proof.json','zip-verification-final.json','extracted-self-check-final.json','delivery-binding.json','unchanged-inputs.json']){
 const file=join(evidence,name);artifacts[name]={bytes:(await stat(file)).size,sha256:digestFile(file)};
}
const reportText=await readFile(join(evidence,'report.md'),'utf8');
const evidenceLinks=[];
for(const [,target] of reportText.matchAll(/\]\(([^)]+)\)/g)){
 if(target==='final-state.json')continue; // This receipt is created below.
 const file=resolve(evidence,decodeURIComponent(target.split('#')[0]));assert.equal((await stat(file)).isFile(),true,`Broken report link ${target}`);evidenceLinks.push(target);
}
const result={evidenceLinksChecked:evidenceLinks.length,sourceCommit:binding.sourceCommit,closeoutCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),nonProductOnlyAfterSource:true,dirty,protectedImageSha256,zipBytes:binding.zipBytes,zipSha256:binding.zipSha256,delivery:binding.delivery,byteIdentityVerified:true,differentTargetedCasesPassed:83,packagedWindowAdditionalExecutionPassed:1,extraUnchangedLegacyDocumentSnapshotFailures:4,priorLegacyShellAndSyntheticMarkItDownExclusionLimitNotUpgraded:true,lint:{errors:0,existingWarnings:83},artifacts,gates:{guest:false,sevenCurrentExeFirewallDenials:false,formalR4Run:false,distributionAllowed:false,wb09LegalSignoff:false},checkedAt:new Date().toISOString()};
await writeFile(join(evidence,'final-state.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
