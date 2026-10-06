import test from 'node:test';
import assert from 'node:assert/strict';
import {validateRetained} from './resume-checkpoint.mjs';
const names=['packaged-sensitive-formal','sensitive-window-formal','discard-window-formal','adoption-matrix-formal'];
const make=()=>({status:'paused',formalPass:false,retainedPassedGates:names.map(name=>({name,status:'passed',exitCode:0,signal:null,log:`artifacts/WB-04b/post-lock-${name}.log`,logSha256:'a'.repeat(64)}))});
test('retain only the four completed gates from a user pause',async()=>{assert.equal((await validateRetained(make(),async()=> 'a'.repeat(64))).length,4);});
test('refuse interrupted or forged gates and changed original log bytes',async()=>{for(const corrupt of [r=>r.retainedPassedGates[0].exitCode=1,r=>r.retainedPassedGates[0].signal='SIGTERM',r=>r.retainedPassedGates[0].status='paused',r=>r.retainedPassedGates[0].name='cancel-matrix-formal',r=>r.retainedPassedGates.pop(),r=>r.formalPass=true,r=>r.retainedPassedGates[0].log='../foreign.log']){const r=make();corrupt(r);await assert.rejects(validateRetained(r,async()=> 'a'.repeat(64)));}await assert.rejects(validateRetained(make(),async()=> 'b'.repeat(64)));});
