import fs from 'node:fs';import vm from 'node:vm';import {createHash,randomUUID} from 'node:crypto';import ts from 'typescript';import test from 'node:test';import assert from 'node:assert/strict';
const source=fs.readFileSync('.task-work/r17-preparation/r4-full17-handoff/external-tools/工具/授权负例/probe-client.js','utf8');
function extract(text,name){const ast=ts.createSourceFile('probe.js',text,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);const found=[];function visit(n){if((ts.isFunctionExpression(n)||ts.isFunctionDeclaration(n))&&n.name?.text===name)found.push(n.getText(ast));ts.forEachChild(n,visit)}visit(ast);assert.equal(found.length,1);return found[0];}
const fixtureSource=extract(fs.readFileSync('tests/product/wb08-final-access-probe.test.mjs','utf8'),'fixture');
const context={createHash,randomUUID,TextEncoder,structuredClone,WORK:'11111111-1111-4111-8111-111111111111',MATERIAL:'22222222-2222-4222-8222-222222222222',V1:'33333333-3333-4333-8333-333333333333',V2:'44444444-4444-4444-8444-444444444444',SECRET:'SYNTHETIC-BODY-MUST-NEVER-BE-REPORTED'};
const create=vm.runInNewContext('('+extract(source,'createAccessProbe')+')',context);
function fixture(){return vm.runInNewContext('('+fixtureSource+')()',context);}
test('R17 A2 reads the same real grant positively, waits normal 300000+2000 TTL, then verifies refusal without body',async()=>{
 const f=fixture(),p=create(f),r=await p.expire();assert.equal(r.verdict,'PASS');assert.equal(f.calls.find(c=>c.action==='access.grant').ttlMs,300000);assert.equal(f.calls.find(c=>c.action==='sleep').ms,302000);const reads=f.calls.filter(c=>c.action==='access.read');assert.equal(reads.length,2);assert.equal(reads[0].grantId,reads[1].grantId);assert.equal(reads[0].path,reads[1].path);assert.equal(r.preExpiryMaterialRead,true);assert.equal(r.ttlMs,300000);assert.equal(r.code,'PATH_EXPIRED');assert.ok(!JSON.stringify(p.report()).includes(context.SECRET));
});
test('R17 A2 frozen-clock or poisoned refusal never passes and reclaims its remaining grant',async()=>{
 const f=fixture();f.freezeClock();const p=create(f);assert.equal((await p.expire()).verdict,'FAIL');assert.equal(f.calls.filter(c=>c.action==='access.read').length,1);assert.equal(f.active.size,0);const poisoned=fixture();poisoned.poisonNegative();assert.equal((await create(poisoned).expire()).verdict,'FAIL');assert.equal(poisoned.active.size,0);
});
test('R17 A2 self-report describes the normal TTL used by the real probe',async()=>{const p=create(fixture()),r=await p.expire();assert.equal(r.ttlMs,300000);assert.match(p.report().note,/TTL=300000ms/u);});
