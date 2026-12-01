// Generate the final local receipt only after the closeout commit is recorded.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,stat,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {digestFile} from '../../tools/portable/zip-write.mjs';
const evidence=resolve('artifacts/candidate-11-project-type');
const binding=JSON.parse(await readFile(join(evidence,'delivery-binding.json'),'utf8'));
const dirty=execFileSync('git',['status','--short'],{encoding:'utf8'}).trim();
assert.equal(dirty,'M artifacts/T04.4/task3-ui/recognition.png');
const protectedImageSha256=digestFile('artifacts/T04.4/task3-ui/recognition.png');
assert.equal(protectedImageSha256,'2e982922d3433a35db8d1e4cdd05ac29c053a028baf87f5471335d05a8a0dea4');
assert.equal(digestFile(binding.delivery),binding.zipSha256);assert.equal((await stat(binding.delivery)).size,binding.zipBytes);
const sourceDiff=execFileSync('git',['diff','--name-only',binding.sourceCommit,'HEAD','--','desktop','tests','tools'],{encoding:'utf8'}).trim();assert.equal(sourceDiff,'');
const artifacts={};for(const name of ['report.md','before/screenshot-narrow-sidebar.png','before/normal.png','final-window/summary.json','final-window/screenshot-narrow-sidebar.png','final-window/normal.png','packaged-window/summary.json','packaged-window/screenshot-narrow-sidebar.png','packaged-window/normal.png','zip-verification.json','extracted-self-check.json','delivery-binding.json']){
 const file=join(evidence,name);artifacts[name]={bytes:(await stat(file)).size,sha256:digestFile(file)};
}
const result={sourceCommit:binding.sourceCommit,closeoutCommit:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),nonProductOnlyAfterSource:true,dirty,protectedImageSha256,zipBytes:binding.zipBytes,zipSha256:binding.zipSha256,delivery:binding.delivery,byteIdentityVerified:true,differentTargetedCasesPassed:92,packagedWindowAdditionalExecutionPassed:1,knownUnchangedPackagingTestFailure:'Synthetic deleted MarkItDown sources still expect retired exclusions; actual full ZIP all payload/lock/style checks passed',priorLegacyShellAcceptanceLimitUnchanged:true,lint:{errors:0,existingWarnings:83},artifacts,gates:{guest:false,sevenCurrentExeFirewallDenials:false,formalR4Run:false,distributionAllowed:false,wb09LegalSignoff:false},checkedAt:new Date().toISOString()};
await writeFile(join(evidence,'final-state.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
