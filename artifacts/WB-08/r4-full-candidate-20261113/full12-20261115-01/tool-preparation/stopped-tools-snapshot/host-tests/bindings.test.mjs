import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertBindings,assertNoOldExecutionScope} from './bindings.mjs';
const config=JSON.parse(readFileSync(new URL('./run-config.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
test('R12 owns new run/output/broker and keeps the same verified Paddle05 identity',()=>assertBindings(config));
test('R11 run/round/install-output bindings are refused rather than reused',()=>{
 for(const patch of [{run:'full11-20261115-01'},{round:11},{outputName:'WB08虚拟机输出-R4-20261113-第11次'},{guestRunDir:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full11-20261115-01`}])assert.throws(()=>assertBindings({...config,...patch}),/R12_BINDING_/);
});
test('new executable snapshots contain no old run, output, or broker route',()=>{
 for(const name of ['bridge.mjs','start.ps1','run-context.ps1'])assertNoOldExecutionScope(readFileSync(new URL('./'+name,import.meta.url),'utf8'));
 assert.throws(()=>assertNoOldExecutionScope('guest-connection-r4-11-20261115'),/OLD_EXECUTION_SCOPE/);
});
