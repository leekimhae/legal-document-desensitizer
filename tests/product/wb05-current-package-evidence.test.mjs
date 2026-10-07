import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyBindingTables} from '../../tools/wb05/current-package-evidence.mjs';
const a='a'.repeat(64),b='b'.repeat(64);
const fixture=()=>({sourceBindingsBefore:{'desktop/main.ts':a},sourceBindingsAfter:{'desktop/main.ts':a},
 packageBindings:{'out/main/index.js':{current:a,packaged:a}}});
const verify=(report,reader=async()=>a)=>verifyBindingTables(report,['desktop/main.ts'],['out/main/index.js'],reader);
test('WB05 package binding protocol accepts complete matching source and delivered bytes',async()=>assert.equal(await verify(fixture()),true));
test('WB05 package binding protocol refuses source removal and unregistered additions',async()=>{
 const removed=fixture();removed.sourceBindingsBefore={};removed.sourceBindingsAfter={};await assert.rejects(verify(removed),/source binding coverage/u);
 const extra=fixture();extra.sourceBindingsBefore.unknown=a;extra.sourceBindingsAfter.unknown=a;await assert.rejects(verify(extra),/source binding coverage/u);
});
test('WB05 package binding protocol refuses missing binaries and changed extracted payload',async()=>{
 const missing=fixture();missing.packageBindings={};await assert.rejects(verify(missing),/package binding coverage/u);
 const changed=fixture();changed.packageBindings['out/main/index.js'].packaged=b;await assert.rejects(verify(changed),/delivered payload/u);
});
test('WB05 package binding protocol rehashes current source and binaries rather than trusting the report',async()=>{
 await assert.rejects(verify(fixture(),async path=>path.startsWith('desktop')?b:a),/source drift/u);
 await assert.rejects(verify(fixture(),async path=>path.startsWith('out')?b:a),/package drift/u);
});
