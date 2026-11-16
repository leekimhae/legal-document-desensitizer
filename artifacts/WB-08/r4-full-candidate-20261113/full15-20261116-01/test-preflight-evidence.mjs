import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
const read=name=>JSON.parse(fs.readFileSync(new URL(name,import.meta.url),'utf8').replace(/^\uFEFF/u,''));
test('actual R15 freeze and ordinary-token originals satisfy the full admission facts',()=>{
 const r=read('preflight-binding.json'),p=read('../full14-20261116-01/preflight-binding.json'),o=read('preflight-connection/ordinary-context.json'),pins=read('archive-critical-pins.json');
 assert.equal(r.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(r.run,'full15-20261116-01');assert.equal(r.round,15);
 assert.equal(r.freezeBaseline.run,p.run);assert.equal(r.freezeBaseline.sha256,createHash('sha256').update(fs.readFileSync(new URL('../full14-20261116-01/preflight-binding.json',import.meta.url))).digest('hex'));
 assert.equal(r.output,'C:\\Users\\小李\\Desktop\\WB08虚拟机输出-R4-20261113-第15次');assert.equal(r.outputWasAbsent,true);
 assert.equal(r.productStarted,false);assert.equal(r.businessCalls,0);assert.equal(r.priorDirectoryIdentityPreserved,true);
 assert.equal(r.frozenDirectoryCount,r.frozenDirectories.length);assert.equal(new Set(r.frozenDirectories.map(d=>d.path.toLowerCase())).size,r.frozenDirectoryCount);
 for(const old of p.frozenDirectories){const actual=r.frozenDirectories.find(d=>d.path.toLowerCase()===old.path.toLowerCase());assert.deepEqual(actual,old);}
 for(const required of r.requiredAdditionalDirectories)assert.ok(r.frozenDirectories.some(d=>d.path.toLowerCase()===required.toLowerCase()),required);
 for(const pin of pins.pins)assert.deepEqual(r.criticalPins.find(d=>d.path===pin.path),pin);
 assert.equal(r.packageSha256,pins.packageSha256);assert.ok(r.network.length>0);assert.ok(r.network.every(n=>n.Status==='Disconnected'));assert.equal(r.windows.length,0);assert.equal(r.candidateProcesses.length,0);
 assert.equal(o.success,true);assert.equal(o.context.identity,'DESKTOP-NTBK127\\小李');assert.equal(o.context.session,1);assert.equal(o.context.elevated,false);assert.equal(o.context.apartment,'STA');assert.match(o.context.psVersion,/^5\.1\./u);assert.match(o.context.executablePath,/\\System32\\WindowsPowerShell\\v1\.0\\powershell\.exe$/iu);
 for(const flag of ['-NoProfile','-NonInteractive','-STA','-WindowStyle Hidden','-EncodedCommand'])assert.ok(o.context.commandLine.includes(flag));assert.doesNotMatch(o.context.commandLine,/-ExecutionPolicy|Bypass/iu);
 assert.equal(o.context.effectivePolicy,'Restricted');assert.equal(o.context.processPolicy,null);assert.equal(o.context.policyList.length,5);assert.ok(o.context.policyList.every(x=>x.policy==='Undefined'));
 assert.equal(o.newOutput.exists,false);assert.ok(o.criticalPins.every(x=>x.matches));for(const e of [o.environmentBefore,o.environmentAfter]){assert.equal(e.processes.length,0);assert.ok(e.adapters.length>0);assert.ok(e.adapters.every(n=>n.status==='Disconnected'));}
});
