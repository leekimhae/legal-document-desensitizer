import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {assertBindings,assertNoOldExecutionScope} from './bindings.mjs';
const config=JSON.parse(readFileSync(new URL('./run-config.json',import.meta.url),'utf8').replace(/^\uFEFF/,''));
test('derived R11 configuration retains exact archive identity and execution roots',()=>assertBindings(config));
test('old run, round, install, output or result roots are rejected',()=>{
 for(const patch of [{run:'full10-20261115-01'},{round:10},{install:String.raw`C:\Users\小李\WB08-R4第10次-20261115\法律文书脱敏助手-便携版`},{outputName:'WB08虚拟机输出-R4-20261113-第10次'},{guestRunDir:String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full10-20261115-01`}])assert.throws(()=>assertBindings({...config,...patch}),/R11_BINDING_/);
});
test('actual bridge/start/context snapshots cannot execute old round-ten scope',()=>{
 for(const name of ['bridge.mjs','start.ps1','run-context.ps1'])assertNoOldExecutionScope(readFileSync(new URL('./'+name,import.meta.url),'utf8'));
 assert.throws(()=>assertNoOldExecutionScope('guest-connection-session-20261113'),/OLD_EXECUTION_SCOPE/);
});
