import test from 'node:test';
import assert from 'node:assert/strict';
import {encodedCommand,fileBootstrap,assertActionAvailable} from './bridge-transport.mjs';
test('only a short SHA-pinned bootstrap enters run-guest EncodedCommand',()=>{
 const child='x'.repeat(50000);
 assert.throws(()=>encodedCommand(child),/ENCODED_COMMAND_TOO_LONG/);
 const bootstrap=fileBootstrap(String.raw`C:\Users\Public\Documents\WB08-Acceptance\results\full11-20261115-01\child-long.ps1`,'a'.repeat(64));
 assert.ok(encodedCommand(bootstrap).length<7000);
 assert.ok(bootstrap.includes('a'.repeat(64)));
 assert.ok(!bootstrap.includes(child));
});
test('recorded or claimed actions can only be fetched, never restaged or replayed',()=>{
 for(const state of [{receipt:true},{input:true},{claim:true}]){
  assert.throws(()=>assertActionAvailable('ui',state),/EXISTS_READ_RESULT_ONLY/);
  assert.throws(()=>assertActionAvailable('admin',state),/EXISTS_READ_RESULT_ONLY/);
  assert.doesNotThrow(()=>assertActionAvailable('fetch',state));
 }
 assert.doesNotThrow(()=>assertActionAvailable('ui',{}));
});
test('bootstrap paths and SHA must be concrete and cannot change the script',()=>{
 assert.throws(()=>fileBootstrap('relative.ps1','a'.repeat(64)),/ABSOLUTE_PS1/);
 assert.throws(()=>fileBootstrap('C:\\child.ps1','bad'),/SHA256/);
 assert.ok(fileBootstrap("C:\\User's\\child.ps1",'b'.repeat(64)).includes("User''s"));
});
