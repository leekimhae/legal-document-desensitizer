import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
const json=name=>JSON.parse(readFileSync(new URL(name,import.meta.url),'utf8').replace(/^\uFEFF/u,''));
test('attempt12 binds the deployed portable archive and actual fresh desktop output',()=>{
 const guest=json('preflight-binding.json'),archive=json('archive-critical-pins.json'),approval=json('user-authorization.json');
 assert.equal(guest.status,'PREFLIGHT_PASS_NO_PRODUCT_START');assert.equal(guest.productStarted,false);assert.equal(guest.businessCalls,0);
 assert.equal(guest.run,'full12-20261115-01');assert.equal(guest.round,12);assert.equal(approval.round,12);
 assert.equal(guest.install,approval.install);assert.equal(guest.output,approval.output);assert.equal(guest.outputWasAbsent,true);
 assert.equal(guest.packageSha256,archive.packageSha256);assert.equal(guest.packageSha256,approval.packageSha256);
 assert.equal(guest.criticalPins.length,5);
 for(const pin of guest.criticalPins){const expected=archive.pins.find(row=>row.path===pin.path);assert.ok(expected);assert.equal(pin.sha256,expected.sha256);assert.equal(pin.bytes,expected.bytes);}
 assert.equal(archive.identity.productName,'法律文书脱敏助手');assert.equal(archive.identity.main,'./out/main/index.js');
});
test('prestart capture has real directory IDs and disconnected media without starting a product',()=>{
 const guest=json('preflight-binding.json'),host=json('protected-host-evidence-before.json');
 assert.equal(guest.frozenDirectories.length,49);assert.equal(new Set(guest.frozenDirectories.map(row=>row.path)).size,49);
 for(const directory of guest.frozenDirectories){assert.match(directory.id,/0x[a-f0-9]{16,}/iu);assert.ok(directory.sddl);assert.notEqual(directory.path,guest.output);}
 assert.equal(guest.network.filter(row=>row.Status==='Up').length,0);assert.equal(guest.network.find(row=>row.Name==='Ethernet0').Status,'Disconnected');
 assert.equal(guest.candidateProcesses.length,0);assert.equal(guest.windows.length,0);
 assert.equal(host.pass,true);assert.equal(host.files.length,376);
});
